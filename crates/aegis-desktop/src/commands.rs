//! Comandi che la barra invia al programma, come `["nome", scheda, "valore"]`.
use crate::{
    Msg, allowed, app::App, engine, extensions, external, imports, native_panel, page, qa::Qa,
    reader, runtime, session_mode, session_mode::Mode, store, translation, utilities,
};
use serde::Deserialize;
use tao::{event_loop::ControlFlow, window::ResizeDirection};

#[derive(Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "camelCase")]
pub enum Op {
    Autofill,
    BookmarkImport,
    BookmarkSources,
    LayoutChange,
    PageColor,
    Side,
    Speak,
    Stats,
    SyncNow,
    SyncSetup,
    Thumb,
    Back,
    ChromeStore,
    ClosePopup,
    Compact,
    DownloadCancel,
    DownloadReveal,
    Drag,
    Drop,
    Extract,
    FixturePage,
    Forward,
    Go,
    HidePanel,
    Idle,
    Max,
    Memory,
    Min,
    NewWindow,
    PermissionList,
    PermissionReset,
    PrivateWindow,
    Original,
    Panel,
    PanelSync,
    Print,
    ProbeStyles,
    Quit,
    Reading,
    Ready,
    Refresh,
    Reload,
    Report,
    Resize,
    Select,
    SessionList,
    SessionPreview,
    Shield,
    SiteProbe,
    Stop,
    Styles,
    Translated,
    UpdateCheck,
    Utility,
    VerifyTranslation,
    Wake,
    Zoom,
}

impl Op {
    pub fn parse(name: &str) -> Option<Self> {
        serde_json::from_value(serde_json::Value::String(name.to_owned())).ok()
    }
}

impl App {
    pub fn command(&mut self, raw: &str, flow: &mut ControlFlow) {
        let Ok((name, id, value)) = serde_json::from_str::<(String, u64, String)>(raw) else {
            return;
        };
        if let Some(transfer) = &mut self.transfer {
            if name == "profile" && transfer.message(&value, &self.ui) {
                self.finish_transfer();
            }
            return;
        }
        if name.starts_with("addons") {
            self.addons_command(&name, &value);
            return;
        }
        let Some(op) = Op::parse(&name) else {
            return;
        };
        if op == Op::Ready || op == Op::Compact {
            let failed = op == Op::Compact
                && (!matches!(value.as_str(), "on" | "off")
                    || engine::save(&self.standard, value == "on").is_err());
            self.script(&engine::status(&self.standard, failed));
            if op == Op::Compact {
                return;
            }
        }
        if Qa::command(self, op, id, &value) {
            return;
        }
        if matches!(
            op,
            Op::Go | Op::Select | Op::Panel | Op::Drop | Op::Min | Op::Max
        ) {
            self.manager.close()
        }
        match op {
            Op::Ready => {
                self.ui_ready = true;
                for url in std::mem::take(&mut self.waiting) {
                    self.open_tab(&url);
                }
            }
            Op::Autofill => self.autofill(value == "on"),
            Op::BookmarkImport => self.import_bookmarks(&value),
            Op::BookmarkSources => self.bookmark_sources(),
            Op::LayoutChange => self.set_layout(&value),
            Op::PageColor => self.page_color(id),
            Op::Side => self.side(&value),
            Op::Speak => self.speak(id, &value),
            Op::Stats => self.privacy_stats(id),
            Op::SyncNow => self.sync_now(&value),
            Op::SyncSetup => self.sync_setup(&value),
            Op::Thumb => self.thumbnail(id),
            Op::Shield => self.blocker.configure(&value),
            Op::UpdateCheck => self.check_update(true),
            Op::NewWindow => self.new_window(Mode::Window, &value),
            Op::PrivateWindow => self.new_window(Mode::Private, &value),
            Op::DownloadCancel => {
                if let Ok(key) = value.parse() {
                    runtime::cancel_download(key);
                }
            }
            Op::DownloadReveal => reveal(&value),
            Op::PermissionList => self.permissions(),
            Op::PermissionReset => {
                if let Ok((kind, origin)) = serde_json::from_str::<(i32, String)>(&value)
                    && let Some(view) = self.permission_view()
                {
                    let reply = self.proxy.clone();
                    let _ = runtime::reset_permission(view, kind, &origin, move || {
                        let _ =
                            reply.send_event(Msg::Command(r#"["permissionList",0,""]"#.to_owned()));
                    });
                }
            }
            Op::Go => self.go(id, &value),
            Op::Select => {
                if self.current != id {
                    self.mode.exit_video(&self.views);
                }
                self.current = id;
                self.applied();
            }
            Op::Memory => {
                self.saver = value == "on";
                if !self.saver {
                    for tab in self.sleeping.drain() {
                        if let Some(view) = self.views.get(&tab) {
                            let _ = runtime::resume(view);
                        }
                    }
                }
                self.applied();
            }
            Op::ClosePopup => {
                if let Ok(token) = value.parse::<u64>() {
                    self.manager.close_if(token)
                }
            }
            Op::ChromeStore if self.current == id => {
                if !self
                    .views
                    .get(&id)
                    .is_some_and(|view| store::open(view, &value))
                {
                    self.script("inform('Chrome Web Store','Impossibile aprire Chrome. Verifica che sia installato o copia il link della pagina.')");
                }
            }
            Op::Reading => {
                if let Some(view) = self.views.get(&id) {
                    reader::apply(view, self.proxy.clone(), id, &value);
                }
            }
            Op::Utility if self.current == id => {
                if let Some(view) = self.views.get(&id) {
                    utilities::run(view, id, self.proxy.clone(), &value);
                }
            }
            Op::SessionList if self.current == id => {
                self.sources = self.qa.sources().unwrap_or_else(imports::discover);
                self.script(&format!(
                    "sessionSources({})",
                    serde_json::json!(&self.sources)
                ));
            }
            Op::SessionPreview if self.current == id => self.preview(&value),
            Op::Extract => {
                if let (Some(view), Ok(job)) = (self.views.get(&id), value.parse::<u64>()) {
                    translation::extract(view, self.proxy.clone(), id, job);
                }
            }
            Op::Translated => {
                if let Some(view) = self.views.get(&id) {
                    translation::write(view, &value);
                }
            }
            Op::Original => {
                if let (Some(view), Ok(job)) = (self.views.get(&id), value.parse::<u64>()) {
                    let _ = view.evaluate_script(&format!("window.__aegisPage?.({job},-1,[])"));
                }
            }
            Op::PanelSync => {
                if let Some(active) = self
                    .panel
                    .as_ref()
                    .filter(|p| p.addons && self.current == id)
                {
                    active.sync(&value);
                }
            }
            Op::Styles => self.styles(&value),
            Op::Panel => self.open_panel(id, &value),
            Op::HidePanel => {
                if self.panel.as_ref().map(|p| p.token) == value.parse().ok() {
                    self.panel = None;
                }
            }
            Op::Idle => self.idle(id),
            Op::Wake => {
                if let Some(view) = self.views.get(&id) {
                    let _ = runtime::resume(view);
                }
                self.sleeping.remove(&id);
            }
            Op::Min => self.win.set_minimized(true),
            Op::Max => self.win.set_maximized(!self.win.is_maximized()),
            Op::Quit => *flow = ControlFlow::Exit,
            Op::Drag => {
                let _ = self.win.drag_window();
            }
            Op::Resize if !self.win.is_maximized() => self.resize(&value),
            Op::Drop => self.drop_view(id, &value),
            Op::Back | Op::Forward | Op::Refresh | Op::Reload | Op::Stop | Op::Print | Op::Zoom => {
                self.page_action(op, id, &value)
            }
            _ => {}
        }
    }

    /// Chiude il menu e ridisegna dopo un comando che cambia ciò che si vede.
    fn applied(&mut self) {
        self.panel = None;
        if !self.views.contains_key(&self.current) {
            let _ = self.ui.focus();
        }
        self.layout();
    }

    fn addons_command(&mut self, name: &str, value: &str) {
        if name == "addonsOpen" {
            self.panel = None;
            self.manager.current_page = self
                .views
                .get(&self.current)
                .and_then(|v| v.url().ok())
                .filter(|url| allowed(url))
                .map(|_| self.current);
        }
        self.manager
            .command(&self.win, &self.ui, name, value, self.qa.active);
        if name == "addonsOpen"
            && let Some(token) = self.manager.active_token()
        {
            self.script(&format!("localExtensions.watchOutside({token})"));
            if let Some(view) = self.views.get(&self.current) {
                // Solo una chiusura, una volta: i siti non hanno il canale della barra.
                let _ = view.evaluate_script(&format!("(()=>{{const key=Symbol.for('aegis.closePopup'); if(window[key])window.removeEventListener('pointerdown',window[key],true); window[key]=()=>window.ipc?.postMessage('closePopup:{token}'); window.addEventListener('pointerdown',window[key],{{capture:true,once:true}})}})()"));
            }
        }
    }

    fn go(&mut self, id: u64, value: &str) {
        if !allowed(value) {
            self.script(&format!("update({id},'error',true)"));
            self.applied();
            return;
        }
        self.mode.exit_video(&self.views);
        let loaded = if let Some(view) = self.views.get(&id) {
            view.load_url(value)
        } else {
            let context = self.manager.profile(id).unwrap_or(&mut self.ctx);
            page::new_page(
                context,
                &self.win,
                id,
                value,
                self.proxy.clone(),
                &self.blocker,
            )
            .map(|view| {
                let _ = runtime::set_autofill(&view, self.autofill);
                self.views.insert(id, view);
                self.manager.page_created();
                let _ = self.ui.evaluate_script(&format!(
                    "localExtensions.route({id},{})",
                    self.manager.routed.contains(&id)
                ));
            })
        };
        if loaded.is_err() {
            self.script(&format!("update({id},'error',true)"));
        }
        self.current = id;
        self.applied();
    }

    fn new_window(&mut self, mode: Mode, value: &str) {
        let url = external(value);
        if !self.qa.active && session_mode::spawn(mode, url.as_deref()).is_err() {
            self.script("inform('Nuova finestra','Impossibile aprire un’altra finestra.')");
        }
    }

    /// Permessi del profilo delle pagine. Con le estensioni la barra ne usa un altro.
    fn permission_view(&self) -> Option<&wry::WebView> {
        self.views
            .values()
            .next()
            .or_else(|| (!self.shared).then_some(&self.ui))
    }

    fn permissions(&mut self) {
        let reply = self.proxy.clone();
        let asked = self.permission_view().is_some_and(|view| {
            runtime::permissions(view, move |list| {
                let _ = reply.send_event(Msg::Permissions(Some(list)));
            })
            .is_ok()
        });
        if !asked {
            self.script("showPermissions(null)");
        }
    }

    fn preview(&mut self, value: &str) {
        let Ok((request, index)) = serde_json::from_str::<(u64, usize)>(value) else {
            return;
        };
        if let Some(source) = self
            .sources
            .get(index)
            .filter(|_| !self.pending_preview)
            .cloned()
        {
            let reply = self.proxy.clone();
            self.pending_preview = true;
            std::thread::spawn(move || {
                let _ = reply.send_event(Msg::Preview(request, source.preview()));
            });
        } else {
            self.script(&format!(
                r#"sessionPreview({request},{{error:"Riprova tra un momento."}})"#
            ));
        }
    }

    fn styles(&mut self, value: &str) {
        if !self.shared && self.style_root.is_none() {
            self.script("stylesUnavailable()");
            return;
        }
        if let Ok(mask) = value.parse::<u16>() {
            self.style_mask = mask;
            let change = extensions::apply(mask);
            for view in self.views.values() {
                let _ = view.evaluate_script(&change);
            }
        }
    }

    fn open_panel(&mut self, id: u64, value: &str) {
        if self.current != id || !self.views.contains_key(&id) {
            self.script("dismiss()");
            return;
        }
        self.panel = native_panel::open(
            &self.win,
            &mut self.ui_ctx,
            self.shared,
            self.proxy.clone(),
            value,
            self.qa.checks_panel(),
        );
        if self.panel.is_none() {
            self.qa.panel_failed();
            self.script("dismiss()");
        }
    }

    fn idle(&mut self, id: u64) {
        if self.saver
            && id != self.current
            && !self.sleeping.contains(&id)
            && let Some(view) = self.views.get(&id)
        {
            let sender = self.proxy.clone();
            let _ = view.evaluate_script_with_callback(
                // 0: non sospendere. 1: si può anche scaricare. 2: ha testo non
                // inviato, quindi solo pausa.
                r#"(()=>{
                  if (document.readyState!=='complete' ||
                      document.fullscreenElement || document.pictureInPictureElement ||
                      [...document.querySelectorAll('audio,video')].some(m=>
                        (!m.paused && !m.ended) || m.srcObject?.active) ||
                      document.querySelector('iframe[allow*="microphone"],iframe[allow*="camera"]'))
                    return 0;
                  const changed = e => e.type==='hidden' ? false
                    : e.type==='checkbox' || e.type==='radio' ? e.checked!==e.defaultChecked
                    : e.value!==e.defaultValue;
                  return [...document.querySelectorAll('input,textarea')].some(changed) ||
                    document.querySelector('[contenteditable]:not([contenteditable="false"])') ? 2 : 1;
                })()"#,
                move |s| {
                    let _ = sender.send_event(Msg::SuspendReady(id, s.parse().unwrap_or(0)));
                },
            );
        }
    }

    fn resize(&mut self, edge: &str) {
        use ResizeDirection::*;
        let direction = match edge {
            "n" => North,
            "s" => South,
            "w" => West,
            "e" => East,
            "nw" => NorthWest,
            "ne" => NorthEast,
            "sw" => SouthWest,
            "se" => SouthEast,
            _ => return,
        };
        let _ = self.win.drag_resize_window(direction);
    }

    fn drop_view(&mut self, _id: u64, value: &str) {
        if self
            .mode
            .cinema
            .is_some_and(|tab| value.parse::<u64>() == Ok(tab))
        {
            self.mode.exit_video(&self.views);
        }
        if let Ok(key) = value.parse::<u64>() {
            self.sleeping.remove(&key);
            self.views.remove(&key);
            self.manager.routed.remove(&key);
        }
    }

    fn page_action(&mut self, op: Op, id: u64, value: &str) {
        let Some(view) = self.views.get(&id) else {
            return;
        };
        if self.sleeping.remove(&id) {
            let _ = runtime::resume(view);
            let _ = self.ui.evaluate_script(&format!("idleResult({id},false)"));
        }
        let _ = match op {
            Op::Back => view.evaluate_script("history.back()"),
            Op::Forward => view.evaluate_script("history.forward()"),
            Op::Refresh | Op::Reload => view.reload(),
            Op::Stop => view.evaluate_script("window.stop()"),
            Op::Print => view.print(),
            Op::Zoom => match value.parse::<f64>() {
                Ok(zoom) if (0.5..=3.0).contains(&zoom) => view.zoom(zoom),
                _ => return,
            },
            _ => return,
        };
    }
}

/// Seleziona il file in Esplora risorse, senza aprirlo.
fn reveal(path: &str) {
    use std::os::windows::process::CommandExt;
    let file = std::path::Path::new(path);
    if file.is_absolute() && file.is_file() && !path.contains('"') {
        let _ = std::process::Command::new("explorer")
            .raw_arg(format!("/select,\"{path}\""))
            .spawn();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn command_names_are_typed() {
        assert_eq!(Op::parse("go"), Some(Op::Go));
        assert_eq!(Op::parse("sessionList"), Some(Op::SessionList));
        assert_eq!(Op::parse("chromeStore"), Some(Op::ChromeStore));
        assert_eq!(Op::parse("unknown"), None);
    }
}
