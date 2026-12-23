//! Thin WebView2 adapter. Keep all apartment-bound COM objects on the Wry thread.
//! Only owned values are sent back to the application.
use std::path::Path;
use webview2_com::{Microsoft::Web::WebView2::Win32::*, *};
use windows::Win32::UI::Input::KeyboardAndMouse::{GetKeyState, VK_CONTROL, VK_MENU, VK_SHIFT};
use windows::core::{BOOL, Error, HSTRING, Interface, PWSTR, Result};
use wry::{WebView, WebViewExtWindows};

mod protect;
mod web;
pub use protect::*;
pub use web::*;

#[derive(Debug, Clone)]
pub struct Extension {
    pub id: String,
    pub name: String,
    pub enabled: bool,
}

fn profile(v: &WebView) -> Result<ICoreWebView2Profile7> {
    // SAFETY: Wry owns this initialized WebView and the caller is its UI thread.
    unsafe { v.webview().cast::<ICoreWebView2_13>()?.Profile()?.cast() }
}
pub fn profile_name(v: &WebView) -> Result<String> {
    let mut name = PWSTR::null();
    // SAFETY: the profile is apartment-bound, and the getter transfers
    // ownership of the allocated string to take_pwstr on success.
    unsafe {
        profile(v)?.ProfileName(&mut name)?;
        Ok(take_pwstr(name))
    }
}

fn info(ext: &ICoreWebView2BrowserExtension) -> Result<Extension> {
    let mut ptr = PWSTR::null();
    let mut enabled = BOOL::default();
    // SAFETY: each successful getter transfers a CoTaskMem string to take_pwstr.
    unsafe {
        ext.Id(&mut ptr)?;
        let id = take_pwstr(ptr);
        let mut name = PWSTR::null();
        ext.Name(&mut name)?;
        let name = take_pwstr(name);
        ext.IsEnabled(&mut enabled)?;
        Ok(Extension {
            id,
            name,
            enabled: enabled.as_bool(),
        })
    }
}

fn enumerate(
    list: Option<ICoreWebView2BrowserExtensionList>,
) -> Result<Vec<ICoreWebView2BrowserExtension>> {
    let list = list.ok_or_else(Error::empty)?;
    let mut count = 0;
    // SAFETY: use indexes from the immutable snapshot within the callback.
    unsafe {
        list.Count(&mut count)?;
        (0..count).map(|i| list.GetValueAtIndex(i)).collect()
    }
}

pub fn list(view: &WebView, done: impl FnOnce(Result<Vec<Extension>>) + 'static) -> Result<()> {
    let handler =
        ProfileGetBrowserExtensionsCompletedHandler::create(Box::new(move |result, items| {
            done(
                result
                    .and_then(|_| enumerate(items))
                    .and_then(|v| v.iter().map(info).collect()),
            );
            Ok(())
        }));
    // SAFETY: WebView2 retains the handler. No handles leave this apartment.
    unsafe { profile(view)?.GetBrowserExtensions(&handler) }
}

pub fn install(
    view: &WebView,
    path: &Path,
    done: impl FnOnce(Result<Extension>) + 'static,
) -> Result<()> {
    let path = HSTRING::from(path.as_os_str());
    let handler =
        ProfileAddBrowserExtensionCompletedHandler::create(Box::new(move |status, ext| {
            done(status.and_then(|_| info(&ext.ok_or_else(Error::empty)?)));
            Ok(())
        }));
    // SAFETY: path is a NUL-terminated string valid for this call. COM retains the handler.
    unsafe { profile(view)?.AddBrowserExtension(&path, &handler) }
}

pub enum Change {
    Enable(bool),
    Remove,
}
pub fn change(
    view: &WebView,
    id: String,
    action: Change,
    done: impl FnOnce(bool) + 'static,
) -> Result<()> {
    let handler =
        ProfileGetBrowserExtensionsCompletedHandler::create(Box::new(move |result, items| {
            let target = result
                .and_then(|_| enumerate(items))
                .ok()
                .and_then(|v| v.into_iter().find(|e| info(e).is_ok_and(|x| x.id == id)));
            let Some(ext) = target else {
                done(false);
                return Ok(());
            };
            let done = std::rc::Rc::new(std::cell::RefCell::new(Some(done)));
            let complete = done.clone();
            let cb = move |result: Result<()>| {
                if let Some(callback) = complete.take() {
                    callback(result.is_ok())
                }
                Ok(())
            };
            // SAFETY: ext belongs to this snapshot. Only owned callback data is captured.
            let result = unsafe {
                match action {
                    Change::Enable(active) => ext.Enable(
                        active,
                        &BrowserExtensionEnableCompletedHandler::create(Box::new(cb)),
                    ),
                    Change::Remove => ext.Remove(&BrowserExtensionRemoveCompletedHandler::create(
                        Box::new(cb),
                    )),
                }
            };
            if result.is_err()
                && let Some(callback) = done.take()
            {
                callback(false)
            }
            Ok(())
        }));
    // SAFETY: as for list().
    unsafe { profile(view)?.GetBrowserExtensions(&handler) }
}

pub fn on_blur(view: &WebView, blur: impl Fn() + 'static) -> Result<()> {
    let handler = FocusChangedEventHandler::create(Box::new(move |_, _| {
        blur();
        Ok(())
    }));
    let mut token = 0;
    // SAFETY: controller owns this callback for its lifetime. No cycle back to the controller.
    unsafe { view.controller().add_LostFocus(&handler, &mut token) }
}

/// Listen on the actual browser control. A site cannot send a command to
/// toggle the native window by faking a message to the page's IPC channel.
pub fn on_fullscreen(view: &WebView, changed: impl Fn(bool) + 'static) -> Result<()> {
    let handler =
        ContainsFullScreenElementChangedEventHandler::create(Box::new(move |source, _| {
            if let Some(web) = source {
                let mut active = BOOL::default();
                // SAFETY: the source belongs to this UI thread, the output is local.
                unsafe { web.ContainsFullScreenElement(&mut active)? }
                changed(active.as_bool());
            }
            Ok(())
        }));
    let mut token = 0;
    // SAFETY: WebView2 owns the callback. It only posts a message to Tao.
    unsafe {
        view.webview()
            .add_ContainsFullScreenElementChanged(&handler, &mut token)
    }
}

/// Tasto premuto mentre il focus è su una pagina.
#[derive(Debug, PartialEq, Eq)]
pub enum Key {
    F11,
    Escape,
    /// Scorciatoia della barra: nome come `KeyboardEvent.key` in minuscolo, e Maiusc.
    Shortcut(&'static str, bool),
}

/// Ctrl+R, Ctrl+F e Ctrl+P restano a WebView2. Alt è escluso per non rubare AltGr.
fn shortcut(key: u32, ctrl: bool, shift: bool, alt: bool) -> Option<&'static str> {
    if !ctrl || alt {
        return None;
    }
    let name = match key {
        0x09 => "tab",
        0x54 => "t",
        0x41 if shift => "a",
        0x4e => "n",
        _ if shift => return None,
        0x57 => "w",
        0x4c => "l",
        0x44 => "d",
        0x48 => "h",
        0x4a => "j",
        0x31..=0x39 => ["1", "2", "3", "4", "5", "6", "7", "8", "9"][(key - 0x31) as usize],
        _ => return None,
    };
    Some(name)
}

/// Con `shortcuts` falso intercetta solo F11 ed Esc.
pub fn accelerator_keys(
    view: &WebView,
    shortcuts: bool,
    pressed: impl Fn(Key) + 'static,
) -> Result<()> {
    let handler = AcceleratorKeyPressedEventHandler::create(Box::new(move |_, args| {
        let Some(args) = args else { return Ok(()) };
        let mut key = 0;
        let mut kind = COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN;
        let mut flags = 0;
        // SAFETY: only read this callback's key event and the keyboard state of
        // this thread. Chromium still handles Escape for video and dialogs.
        unsafe {
            args.KeyEventKind(&mut kind)?;
            args.VirtualKey(&mut key)?;
            if kind != COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN
                && kind != COREWEBVIEW2_KEY_EVENT_KIND_SYSTEM_KEY_DOWN
            {
                return Ok(());
            }
            args.KeyEventLParam(&mut flags)?;
            let repeated = flags & (1 << 30) != 0;
            let down = |code: u16| GetKeyState(i32::from(code)) < 0;
            let found = match key {
                0x7a => Some(Key::F11),
                0x1b => Some(Key::Escape),
                _ if !shortcuts => None,
                _ => shortcut(key, down(VK_CONTROL.0), down(VK_SHIFT.0), down(VK_MENU.0))
                    .map(|name| Key::Shortcut(name, down(VK_SHIFT.0))),
            };
            let Some(found) = found else { return Ok(()) };
            if found != Key::Escape {
                args.SetHandled(true)?;
            }
            if !repeated {
                pressed(found)
            }
        }
        Ok(())
    }));
    let mut token = 0;
    // SAFETY: the controller owns the callback and remains on its UI thread.
    unsafe {
        view.controller()
            .add_AcceleratorKeyPressed(&handler, &mut token)
    }
}

/// Hint only. Older runtimes can continue without ICoreWebView2_19.
pub fn memory_target(view: &WebView, low: bool) -> Result<()> {
    let level = if low {
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
    } else {
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
    };
    // SAFETY: Wry owns this control on the current thread. Cast queries the
    // supported WebView2 interface before use.
    unsafe {
        view.webview()
            .cast::<ICoreWebView2_19>()?
            .SetMemoryUsageTargetLevel(level)
    }
}

pub fn suspend_idle(view: &WebView, done: impl FnOnce(bool) + 'static) -> Result<()> {
    let mut audio = BOOL::default();
    // SAFETY: all controls are accessed from the UI thread. On an unsupported
    // runtime, missing audio information is grounds to skip suspension.
    unsafe {
        let mut visible = BOOL::default();
        view.controller().IsVisible(&mut visible)?;
        if visible.as_bool() {
            done(false);
            return Ok(());
        }
        let web = view.webview();
        web.cast::<ICoreWebView2_8>()?
            .IsDocumentPlayingAudio(&mut audio)?;
        if audio.as_bool() {
            done(false);
            return Ok(());
        }
        let handler = TrySuspendCompletedHandler::create(Box::new(move |status, ok| {
            done(status.is_ok() && ok);
            Ok(())
        }));
        web.cast::<ICoreWebView2_3>()?.TrySuspend(&handler)
    }
}
pub fn resume(view: &WebView) -> Result<()> {
    // SAFETY: Resume is idempotent and is called on the owning Wry thread.
    unsafe { view.webview().cast::<ICoreWebView2_3>()?.Resume() }
}

#[cfg(test)]
mod tests {
    use super::shortcut;

    #[test]
    fn shortcuts_need_ctrl_without_alt() {
        assert_eq!(shortcut(0x54, true, false, false), Some("t"));
        assert_eq!(shortcut(0x09, true, true, false), Some("tab"));
        assert_eq!(shortcut(0x39, true, false, false), Some("9"));
        assert_eq!(shortcut(0x54, false, false, false), None);
        assert_eq!(shortcut(0x54, true, false, true), None);
        assert_eq!(shortcut(0x57, true, true, false), None);
        assert_eq!(shortcut(0x52, true, false, false), None);
    }
}
