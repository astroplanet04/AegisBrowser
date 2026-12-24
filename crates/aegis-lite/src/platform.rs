//! Ciò che cambia tra un sistema e l'altro: contenitore delle viste e blocco
//! delle richieste dentro il motore.
use std::sync::atomic::{AtomicBool, Ordering};
use tao::window::Window;
use wry::{WebView, WebViewBuilder};

/// Vero da quando il motore ha accettato le regole.
static ACTIVE: AtomicBool = AtomicBool::new(false);

/// Letto solo dalla diagnostica della CI.
#[cfg_attr(not(feature = "qa"), allow(dead_code))]
pub fn blocking() -> bool {
    ACTIVE.load(Ordering::Relaxed)
}

#[cfg(target_os = "linux")]
mod system {
    use super::*;
    use gtk::prelude::*;
    use std::{cell::RefCell, ffi::CString, path::Path, ptr};
    use webkit2gtk::{
        WebViewExt as _,
        glib::{self, translate::ToGlibPtr},
    };
    use webkit2gtk_sys as ffi;
    use wry::{WebViewBuilderExtUnix, WebViewExtUnix};

    thread_local! {
        static FIXED: RefCell<Option<gtk::Fixed>> = const { RefCell::new(None) };
        static VIEWS: RefCell<Vec<webkit2gtk::UserContentManager>> = const { RefCell::new(Vec::new()) };
        static FILTER: RefCell<*mut ffi::WebKitUserContentFilter> = const { RefCell::new(ptr::null_mut()) };
    }

    /// Le viste stanno in un `Fixed` dentro una finestra di scorrimento, che non
    /// gli permette di imporre una dimensione minima alla finestra.
    pub fn prepare(window: &Window) {
        use tao::platform::unix::WindowExtUnix;
        let fixed = gtk::Fixed::new();
        let hold = gtk::ScrolledWindow::new(None::<&gtk::Adjustment>, None::<&gtk::Adjustment>);
        hold.set_policy(gtk::PolicyType::External, gtk::PolicyType::External);
        hold.add(&fixed);
        if let Some(vbox) = window.default_vbox() {
            vbox.pack_start(&hold, true, true, 0);
            hold.show_all();
        }
        FIXED.with(|slot| *slot.borrow_mut() = Some(fixed));
    }

    pub fn attach(builder: WebViewBuilder<'_>, _window: &Window) -> wry::Result<WebView> {
        let fixed = FIXED
            .with(|slot| slot.borrow().clone())
            .ok_or(wry::Error::UnsupportedWindowHandle)?;
        builder.build_gtk(&fixed)
    }

    /// Applica alla vista le regole già compilate, e quelle che arriveranno.
    pub fn filter_view(view: &WebView) {
        let Some(manager) = view.webview().user_content_manager() else {
            return;
        };
        FILTER.with(|filter| {
            let filter = *filter.borrow();
            if !filter.is_null() {
                // SAFETY: puntatori validi, usati solo sul thread di GTK.
                unsafe {
                    ffi::webkit_user_content_manager_add_filter(manager.to_glib_none().0, filter)
                }
            }
        });
        VIEWS.with(|views| views.borrow_mut().push(manager));
    }

    unsafe extern "C" fn saved(
        store: *mut webkit2gtk::glib::gobject_ffi::GObject,
        result: *mut webkit2gtk::gio::ffi::GAsyncResult,
        _: glib::ffi::gpointer,
    ) {
        let mut error = ptr::null_mut();
        // SAFETY: richiamata da WebKit con lo store della richiesta.
        let filter = unsafe {
            ffi::webkit_user_content_filter_store_save_finish(store.cast(), result, &mut error)
        };
        // SAFETY: lo store è stato creato per questa sola richiesta.
        unsafe { glib::gobject_ffi::g_object_unref(store) };
        if filter.is_null() {
            eprintln!("Aegis: regole di blocco rifiutate da WebKit");
            if !error.is_null() {
                // SAFETY: errore restituito da GLib e non ancora liberato.
                unsafe { glib::ffi::g_error_free(error) };
            }
            return;
        }
        install(filter);
    }

    fn install(filter: *mut ffi::WebKitUserContentFilter) {
        ACTIVE.store(!filter.is_null(), Ordering::Relaxed);
        let old = FILTER.with(|slot| slot.replace(filter));
        VIEWS.with(|views| {
            for manager in views.borrow().iter() {
                // SAFETY: gestori e filtro validi sul thread di GTK.
                unsafe {
                    let manager = manager.to_glib_none().0;
                    ffi::webkit_user_content_manager_remove_all_filters(manager);
                    if !filter.is_null() {
                        ffi::webkit_user_content_manager_add_filter(manager, filter);
                    }
                }
            }
        });
        if !old.is_null() {
            // SAFETY: nessun gestore usa più il filtro precedente.
            unsafe { ffi::webkit_user_content_filter_unref(old) };
        }
    }

    /// Compila le regole (in secondo piano, dentro WebKit). `None` le toglie.
    pub fn set_rules(cache: &Path, rules: Option<String>) {
        let Some(rules) = rules else {
            install(ptr::null_mut());
            return;
        };
        let Ok(path) = CString::new(cache.to_string_lossy().as_bytes()) else {
            return;
        };
        let bytes = glib::Bytes::from_owned(rules.into_bytes());
        // SAFETY: stringhe terminate da zero; WebKit prende i propri riferimenti.
        unsafe {
            let store = ffi::webkit_user_content_filter_store_new(path.as_ptr());
            ffi::webkit_user_content_filter_store_save(
                store,
                c"aegis".as_ptr(),
                bytes.to_glib_none().0,
                ptr::null_mut(),
                Some(saved),
                ptr::null_mut(),
            );
        }
    }
}

#[cfg(target_os = "macos")]
mod system {
    use super::*;
    use block2::RcBlock;
    use objc2::{MainThreadMarker, rc::Retained};
    use objc2_foundation::{NSError, NSString, NSURL};
    use objc2_web_kit::{WKContentRuleList, WKContentRuleListStore, WKUserContentController};
    use std::{cell::RefCell, path::Path};
    use wry::WebViewExtMacOS;

    thread_local! {
        static VIEWS: RefCell<Vec<Retained<WKUserContentController>>> = const { RefCell::new(Vec::new()) };
        static FILTER: RefCell<Option<Retained<WKContentRuleList>>> = const { RefCell::new(None) };
    }

    pub fn prepare(_window: &Window) {}

    pub fn attach(builder: WebViewBuilder<'_>, window: &Window) -> wry::Result<WebView> {
        builder.build_as_child(window)
    }

    pub fn filter_view(view: &WebView) {
        let controller = view.manager();
        FILTER.with(|filter| {
            if let Some(filter) = filter.borrow().as_ref() {
                // SAFETY: oggetti WebKit usati sul thread principale.
                unsafe { controller.addContentRuleList(filter) }
            }
        });
        VIEWS.with(|views| views.borrow_mut().push(controller));
    }

    fn install(filter: Option<Retained<WKContentRuleList>>) {
        ACTIVE.store(filter.is_some(), Ordering::Relaxed);
        VIEWS.with(|views| {
            for controller in views.borrow().iter() {
                // SAFETY: oggetti WebKit usati sul thread principale.
                unsafe {
                    controller.removeAllContentRuleLists();
                    if let Some(filter) = &filter {
                        controller.addContentRuleList(filter);
                    }
                }
            }
        });
        FILTER.with(|slot| *slot.borrow_mut() = filter);
    }

    pub fn set_rules(cache: &Path, rules: Option<String>) {
        let Some(rules) = rules else {
            install(None);
            return;
        };
        let Some(main) = MainThreadMarker::new() else {
            eprintln!("Aegis: blocco non attivato, thread sbagliato");
            return;
        };
        if std::fs::create_dir_all(cache).is_err() {
            eprintln!("Aegis: blocco non attivato, cartella non scrivibile");
            return;
        }
        let size = rules.len();
        // SAFETY: chiamata sul thread principale; il blocco vive finché serve a WebKit.
        unsafe {
            // Un archivio esplicito: quello predefinito dipende dal pacchetto `.app`.
            let folder = NSURL::fileURLWithPath(&NSString::from_str(&cache.to_string_lossy()));
            let Some(store) = WKContentRuleListStore::storeWithURL(Some(&folder), main) else {
                eprintln!("Aegis: blocco non attivato, archivio delle regole assente");
                return;
            };
            let done = RcBlock::new(move |list: *mut WKContentRuleList, error: *mut NSError| {
                match Retained::retain(list) {
                    Some(list) => {
                        install(Some(list));
                        eprintln!("Aegis: blocco attivo ({size} byte di regole)");
                    }
                    None => eprintln!(
                        "Aegis: regole di blocco rifiutate da WebKit: {}",
                        error
                            .as_ref()
                            .map(|e| e.localizedDescription().to_string())
                            .unwrap_or_default()
                    ),
                }
            });
            store.compileContentRuleListForIdentifier_encodedContentRuleList_completionHandler(
                Some(&NSString::from_str("aegis")),
                Some(&NSString::from_str(&rules)),
                Some(&done),
            );
        }
    }
}

/// Su Windows questo programma serve solo per provare il guscio comune.
#[cfg(windows)]
mod system {
    use super::*;
    use std::path::Path;

    pub fn prepare(_window: &Window) {}
    pub fn attach(builder: WebViewBuilder<'_>, window: &Window) -> wry::Result<WebView> {
        builder.build_as_child(window)
    }
    pub fn filter_view(_view: &WebView) {}
    pub fn set_rules(_cache: &Path, _rules: Option<String>) {}
}

pub use system::*;
