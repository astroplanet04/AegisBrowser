//! Costruzione delle viste: barra locale e pagine web.
use crate::{Msg, allowed, blocker::Blocker, engine, popup, reader, runtime, store};
use std::time::{Duration, Instant};
use tao::{
    dpi::{LogicalPosition, LogicalSize},
    event_loop::EventLoopProxy,
    window::Window,
};
use wry::{NewWindowResponse, Rect, WebContext, WebView};

pub const BAR: f64 = 88.;

/// Margini che la barra riserva attorno alle pagine (schede verticali, barra dei
/// preferiti, pannello laterale) e coppia affiancata nello schermo diviso.
#[derive(Default, Clone, Copy, serde::Deserialize)]
pub struct Layout {
    #[serde(default)]
    pub left: f64,
    #[serde(default)]
    pub right: f64,
    #[serde(default)]
    pub top: f64,
    #[serde(default)]
    pub split: Option<[u64; 2]>,
    /// Un dialogo della barra è aperto: le pagine vanno tolte da sopra.
    #[serde(default)]
    pub cover: bool,
}
impl Layout {
    pub fn checked(mut self) -> Self {
        let limit = |v: f64, max: f64| if v.is_finite() { v.clamp(0., max) } else { 0. };
        self.left = limit(self.left, 320.);
        self.right = limit(self.right, 480.);
        self.top = limit(self.top, 48.);
        self
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Slot {
    Whole,
    Left,
    Right,
}

fn rect(x: f64, y: f64, width: f64, height: f64) -> Rect {
    Rect {
        position: LogicalPosition::new(x, y).into(),
        size: LogicalSize::new(width.max(1.), height.max(1.)).into(),
    }
}
fn area(win: &Window) -> LogicalSize<f64> {
    win.inner_size().to_logical(win.scale_factor())
}
/// La barra occupa tutta la finestra: le pagine le stanno sopra.
pub fn full(win: &Window) -> Rect {
    let size = area(win);
    rect(0., 0., size.width, size.height)
}
pub fn page_rect(win: &Window, layout: &Layout, slot: Slot) -> Rect {
    let size = area(win);
    let top = BAR + layout.top;
    let width = size.width - layout.left - layout.right;
    let half = ((width - 4.) / 2.).floor();
    let (x, width) = match slot {
        Slot::Whole => (layout.left, width),
        Slot::Left => (layout.left, half),
        Slot::Right => (layout.left + half + 4., width - half - 4.),
    };
    rect(x, top, width, size.height - top)
}
/// Riquadro del pannello laterale, sotto la sua intestazione.
pub fn side_rect(win: &Window, layout: &Layout) -> Rect {
    let size = area(win);
    let top = BAR + layout.top + 40.;
    rect(
        size.width - layout.right + 1.,
        top,
        layout.right - 1.,
        size.height - top,
    )
}

pub fn shell(mode: &str) -> String {
    include_str!("shell.html")
        .replace(
            "__STYLE__",
            concat!(
                include_str!("browser.css"),
                include_str!("panel.css"),
                include_str!("studio.css")
            ),
        )
        .replace("__ICONS__", include_str!("icons.js"))
        .replace("__PANEL__", include_str!("panel.js"))
        .replace("__SCENE__", include_str!("scene.js"))
        .replace(
            "__LIBRARY__",
            &include_str!("library.js").replace("__MODE__", mode),
        )
        .replace("__TABS__", include_str!("tabs.js"))
        .replace("__MENU__", include_str!("menu.js"))
        .replace("__SESSION__", include_str!("session.js"))
        .replace("__TRANSFER__", include_str!("transfer.js"))
        .replace("__ADDONS__", include_str!("addons.js"))
        .replace("__ACTIONS__", include_str!("actions.js"))
        .replace("__EXTRAS__", include_str!("extras.js"))
        .replace("__STUDIO__", include_str!("studio.js"))
        .replace("__READER_STYLE__", &reader::engine(true))
        .replace("__READER__", include_str!("reader.js"))
        .replace("__ENGINE__", include_str!("local_engine.js"))
        .replace("__TOOLS__", include_str!("tools.js"))
        .replace("__APP__", include_str!("app.js"))
}
/// Blocco delle richieste e registro dei download, per schede e popup.
pub fn protect(view: &WebView, proxy: &EventLoopProxy<Msg>, blocker: &Blocker) {
    let rules = blocker.clone();
    let _ = runtime::filter_requests(view, move |request, page| rules.blocks(request, page));
    let report = proxy.clone();
    let _ = runtime::on_download(view, move |download| {
        let _ = report.send_event(Msg::Download(download));
    });
}

pub fn new_page(
    ctx: &mut WebContext,
    win: &Window,
    id: u64,
    url: &str,
    proxy: EventLoopProxy<Msg>,
    blocker: &Blocker,
) -> wry::Result<WebView> {
    let p = proxy.clone();
    let q = proxy.clone();
    let menu_proxy = proxy.clone();
    let last_context = std::cell::Cell::new(None::<Instant>);
    let last_offer = std::cell::Cell::new(None::<Instant>);
    let fullscreen = proxy.clone();
    let counter = blocker.clone();
    let handlers = proxy.clone();
    let keys = proxy.clone();
    let view = engine::builder(ctx)
        .with_bounds(page_rect(win, &Layout::default(), Slot::Whole))
        .with_navigation_handler(|s| allowed(&s))
        .with_initialization_script(include_str!("page_context.js"))
        .with_ipc_handler(move |req| {
            if let Some(token) = req
                .body()
                .strip_prefix("closePopup:")
                .and_then(|s| s.parse::<u64>().ok())
            {
                let _ = menu_proxy.send_event(Msg::ClosePopup(id, token));
                return;
            }
            if req.body() == "storeOffer" {
                if let Some(ext) = store::detail(&req.uri().to_string())
                    && last_offer
                        .get()
                        .is_none_or(|t| t.elapsed() > Duration::from_millis(650))
                {
                    last_offer.set(Some(Instant::now()));
                    let _ = menu_proxy.send_event(Msg::StoreOffer(id, ext));
                }
                return;
            }
            if req.body() == "storeChanged" && req.uri().host() == Some("chromewebstore.google.com")
            {
                let _ = menu_proxy.send_event(Msg::StoreChanged(id));
                return;
            }
            if req.body() == "context"
                && allowed(&req.uri().to_string())
                && last_context
                    .get()
                    .is_none_or(|t| t.elapsed() > Duration::from_millis(150))
            {
                last_context.set(Some(Instant::now()));
                let _ = menu_proxy.send_event(Msg::RequestContext(id));
            }
        })
        .with_document_title_changed_handler(move |title| {
            let title: String = title.chars().take(512).collect();
            let _ = p.send_event(Msg::PageUpdate(
                id,
                format!("update({id},'title',{})", serde_json::json!(title)),
            ));
        })
        .with_on_page_load_handler(move |event, url| {
            if !allowed(&url) {
                return;
            }
            if matches!(event, wry::PageLoadEvent::Started) {
                counter.reset_page(&url);
            }
            let mut script = format!("update({id},'url',{});", serde_json::json!(url));
            if matches!(event, wry::PageLoadEvent::Finished) {
                let _ = q.send_event(Msg::Loaded(id));
                script.push_str(&format!("update({id},'visited',true);"))
            }
            let _ = q.send_event(Msg::PageUpdate(id, script));
        })
        .with_new_window_req_handler(move |url, features| {
            if let Some(response) = popup::answer(&url, features, &proxy) {
                return response;
            }
            if allowed(&url) {
                let _ = proxy.send_event(Msg::OpenTab(id, url));
            }
            NewWindowResponse::Deny
        })
        .build_as_child(win)?;
    // I filtri vanno attivati prima di caricare il sito.
    protect(&view, &handlers, blocker);
    view.load_url(url)?;
    let _ = runtime::on_fullscreen(&view, move |active| {
        let _ = fullscreen.send_event(Msg::Fullscreen(id, active));
    });
    let _ = runtime::accelerator_keys(&view, true, move |key| {
        let _ = keys.send_event(Msg::Key(id, key));
    });
    Ok(view)
}
