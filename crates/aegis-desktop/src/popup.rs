//! Finestre popup (accessi, pagamenti) gestite da Aegis: stesse regole delle
//! schede, `window.opener` conservato, indirizzo visibile nel titolo.
use crate::{Msg, allowed, app::App, blocker::Blocker, page, real_popup, runtime};
use std::sync::mpsc;
use tao::{
    dpi::LogicalSize,
    event_loop::{EventLoopProxy, EventLoopWindowTarget},
    window::{Window, WindowBuilder, WindowId},
};
use wry::{
    NewWindowFeatures, NewWindowOpener, NewWindowResponse, WebContext, WebView, WebViewBuilder,
    WebViewBuilderExtWindows,
};

pub struct Popup {
    // La vista va rilasciata prima della sua finestra.
    view: WebView,
    window: Window,
}

pub struct Request {
    opener: NewWindowOpener,
    size: Option<(f64, f64)>,
    reply: mpsc::Sender<runtime::Handle>,
}

/// Chiamata da Wry su un thread a parte: chiede la finestra all'interfaccia.
pub fn answer(
    url: &str,
    features: NewWindowFeatures,
    proxy: &EventLoopProxy<Msg>,
) -> Option<NewWindowResponse> {
    if !real_popup(url, features.size.is_some()) {
        return None;
    }
    let (reply, ready) = mpsc::channel();
    let request = Request {
        opener: features.opener,
        size: features.size.map(|s| (s.width, s.height)),
        reply,
    };
    let _ = proxy.send_event(Msg::Popup(Box::new(request)));
    Some(match ready.recv() {
        Ok(handle) => NewWindowResponse::Create {
            webview: handle.into_inner(),
        },
        Err(_) => NewWindowResponse::Deny,
    })
}

fn title(url: &str, document: &str) -> String {
    let host = url::Url::parse(url)
        .ok()
        .and_then(|u| u.host_str().map(str::to_owned))
        .unwrap_or_else(|| "pagina vuota".into());
    let document: String = document.chars().take(120).collect();
    format!("{host} — {document}")
}

fn build(
    window: &Window,
    opener: NewWindowOpener,
    proxy: &EventLoopProxy<Msg>,
    blocker: &Blocker,
) -> wry::Result<WebView> {
    let id = window.id();
    let nested = proxy.clone();
    let renamed = proxy.clone();
    let loaded = proxy.clone();
    let mut context = WebContext::new(None);
    let view = WebViewBuilder::new_with_web_context(&mut context)
        .with_environment(opener.environment)
        .with_navigation_handler(|s| s == "about:blank" || allowed(&s))
        .with_new_window_req_handler(move |url, features| {
            if let Some(response) = answer(&url, features, &nested) {
                return response;
            }
            if allowed(&url) {
                let _ = nested.send_event(Msg::External(url));
            }
            NewWindowResponse::Deny
        })
        .with_document_title_changed_handler(move |_| {
            let _ = renamed.send_event(Msg::PopupChanged(id));
        })
        .with_on_page_load_handler(move |_, _| {
            let _ = loaded.send_event(Msg::PopupChanged(id));
        })
        .build(window)?;
    let closer = proxy.clone();
    let _ = runtime::on_close_requested(&view, move || {
        let _ = closer.send_event(Msg::PopupClose(id));
    });
    let keys = proxy.clone();
    let _ = runtime::accelerator_keys(&view, true, move |key| {
        if key == runtime::Key::Shortcut("w", false) {
            let _ = keys.send_event(Msg::PopupClose(id));
        }
    });
    page::protect(&view, proxy, blocker);
    Ok(view)
}

impl App {
    pub fn open_popup(&mut self, target: &EventLoopWindowTarget<Msg>, request: Request) {
        let (width, height) = request.size.unwrap_or((520., 640.));
        let Ok(window) = WindowBuilder::new()
            .with_title("AegisBrowser")
            .with_inner_size(LogicalSize::new(
                width.clamp(320., 1600.),
                height.clamp(240., 1200.),
            ))
            .with_visible(!self.qa.active)
            .build(target)
        else {
            return;
        };
        // Se la creazione fallisce il canale si chiude e il popup viene negato.
        if let Ok(view) = build(&window, request.opener, &self.proxy, &self.blocker) {
            let _ = request.reply.send(runtime::Handle::new(&view));
            self.popups.insert(window.id(), Popup { view, window });
        }
    }

    pub fn popup_changed(&mut self, id: WindowId) {
        if let Some(popup) = self.popups.get(&id) {
            let url = popup.view.url().unwrap_or_default();
            let mut document = String::new();
            let _ = runtime::title(&popup.view, &mut document);
            popup.window.set_title(&title(&url, &document));
        }
    }
}
