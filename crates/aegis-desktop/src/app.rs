//! Stato dell'applicazione e gestione degli eventi della finestra.
use crate::{
    Msg, addons, blocker::Blocker, engine, extensions, external, imports, native_panel, page,
    popup, qa::Qa, runtime, session_mode::Mode, shell_origin, shell_profile, store, translation,
    update,
};
use std::{
    collections::{HashMap, HashSet},
    path::PathBuf,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
};
use tao::{
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoop, EventLoopProxy, EventLoopWindowTarget},
    window::{Window, WindowId},
};
use wry::{NewWindowResponse, WebContext, WebView};

/// F11 e lo schermo intero di un sito restano indipendenti. Esc esce prima da
/// quello più interno. Una scheda in secondo piano non occupa mai il monitor.
#[derive(Default)]
pub struct DisplayMode {
    pub cinema: Option<u64>,
    pub browser: bool,
}
impl DisplayMode {
    fn full(&self) -> bool {
        self.browser || self.cinema.is_some()
    }
    fn sync(&self, window: &Window) {
        if self.full() != window.fullscreen().is_some() {
            window.set_fullscreen(
                self.full()
                    .then(|| tao::window::Fullscreen::Borderless(window.current_monitor())),
            );
        }
    }
    pub fn exit_video(&mut self, views: &HashMap<u64, WebView>) {
        if let Some(id) = self.cinema.take()
            && let Some(view) = views.get(&id)
        {
            let _ = view.evaluate_script(
                "if(document.fullscreenElement)document.exitFullscreen().catch(()=>{})",
            );
        }
    }
}

// L'ordine conta: le viste vanno rilasciate prima della finestra e dei contesti.
pub struct App {
    pub bookmark_sources: Vec<crate::bookmarks::Source>,
    pub side: Option<(String, WebView)>,
    pub insets: page::Layout,
    pub autofill: bool,
    /// Cartella del profilo.
    pub dir: PathBuf,
    pub popups: HashMap<WindowId, popup::Popup>,
    pub views: HashMap<u64, WebView>,
    pub panel: Option<native_panel::Panel>,
    pub transfer: Option<shell_profile::Transfer>,
    pub ui: WebView,
    pub manager: addons::Manager,
    pub ctx: WebContext,
    pub ui_ctx: WebContext,
    pub win: Window,
    pub proxy: EventLoopProxy<Msg>,
    pub qa: Qa,
    pub shared: bool,
    pub standard: PathBuf,
    pub style_root: Option<PathBuf>,
    pub style_mask: u16,
    pub starting: Arc<AtomicBool>,
    pub mode: DisplayMode,
    pub sleeping: HashSet<u64>,
    /// Schede con testo non inviato: in pausa sì, scaricate no.
    unsaved: HashSet<u64>,
    pub saver: bool,
    shell_low: bool,
    pub current: u64,
    pub ui_ready: bool,
    pub waiting: Vec<String>,
    pub sources: Vec<imports::Source>,
    pub pending_preview: bool,
    pub blocker: Blocker,
    /// Distingue i numeri dei download di avvii diversi.
    run: u64,
}

impl App {
    pub fn new(
        events: &EventLoop<Msg>,
        win: Window,
        dir: PathBuf,
        qa: Qa,
        start_url: Option<String>,
        session: Mode,
    ) -> Result<Self, Box<dyn std::error::Error>> {
        let standard = dir.join("engine-standard");
        engine::start(&standard);
        let shared =
            dir.join("PagesWithExtensions").is_dir() && dir.join("addons-active").is_file();
        let style_root = if shared {
            None
        } else {
            extensions::prepare(&dir).ok()
        };
        let mut manager = addons::Manager::new(dir.clone(), events.create_proxy(), qa.extensions());
        qa.configure(&mut manager);
        let blocker = Blocker::load(&dir);
        let transfer =
            shell_profile::Transfer::start(&dir, shared, &win, events.create_proxy(), qa.active)?;
        let starting = Arc::new(AtomicBool::new(transfer.is_some()));
        let mut ui_ctx = shell_profile::context(&dir, shared);
        let profile = dir.clone();
        if !qa.active {
            let (lists, folder) = (blocker.clone(), profile.clone());
            std::thread::spawn(move || lists.update_lists(&folder));
        }
        let ctx = WebContext::new(Some(dir));
        let ui = toolbar(
            events,
            &win,
            &mut ui_ctx,
            shared,
            style_root.as_ref(),
            starting.clone(),
            session,
        )?;
        Ok(Self {
            bookmark_sources: Vec::new(),
            side: None,
            insets: page::Layout::default(),
            autofill: false,
            dir: profile,
            popups: HashMap::new(),
            blocker,
            run: std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map_or(0, |d| d.as_secs()),
            views: HashMap::new(),
            panel: None,
            transfer,
            ui,
            manager,
            ctx,
            ui_ctx,
            win,
            proxy: events.create_proxy(),
            qa,
            shared,
            standard,
            style_root,
            style_mask: 0,
            starting,
            mode: DisplayMode::default(),
            sleeping: HashSet::new(),
            unsaved: HashSet::new(),
            saver: true,
            shell_low: false,
            current: 0,
            ui_ready: false,
            waiting: start_url.into_iter().collect(),
            sources: Vec::new(),
            pending_preview: false,
        })
    }

    pub fn script(&self, code: &str) {
        let _ = self.ui.evaluate_script(code);
    }

    pub fn open_tab(&self, url: &str) {
        self.script(&format!("add({})", serde_json::json!(url)));
    }

    pub fn handle(
        &mut self,
        event: Event<'_, Msg>,
        target: &EventLoopWindowTarget<Msg>,
        flow: &mut ControlFlow,
    ) {
        match event {
            Event::WindowEvent {
                window_id,
                event: WindowEvent::CloseRequested,
                ..
            } => {
                if window_id == self.win.id() {
                    *flow = ControlFlow::Exit;
                } else {
                    self.popups.remove(&window_id);
                }
            }
            Event::WindowEvent {
                window_id,
                event: WindowEvent::Resized(_) | WindowEvent::ScaleFactorChanged { .. },
                ..
            } if window_id == self.win.id() => {
                self.manager.close();
                if self.panel.take().is_some() {
                    self.script("dismiss()");
                }
                self.layout();
            }
            Event::UserEvent(Msg::Popup(request)) => self.open_popup(target, *request),
            Event::UserEvent(message) => self.message(message, flow),
            _ => {}
        }
    }

    pub fn check_update(&self, asked: bool) {
        let reply = self.proxy.clone();
        std::thread::spawn(move || {
            let _ = reply.send_event(Msg::Update(update::check(), asked));
        });
    }

    fn message(&mut self, message: Msg, flow: &mut ControlFlow) {
        match message {
            // Serve il bersaglio del ciclo eventi: gestito in `handle`.
            Msg::Popup(_) => {}
            Msg::PopupChanged(id) => self.popup_changed(id),
            Msg::PopupClose(id) => {
                self.popups.remove(&id);
            }
            Msg::Download(item) => {
                let name = item
                    .path
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_default();
                let state = match item.state {
                    runtime::DownloadState::Running => "running",
                    runtime::DownloadState::Done => "done",
                    runtime::DownloadState::Failed => "failed",
                };
                self.script(&format!(
                    "downloadEvent({})",
                    serde_json::json!({
                        "run": self.run, "key": item.key, "name": name,
                        "path": item.path.to_string_lossy(), "state": state,
                        "received": item.received, "total": item.total,
                    })
                ));
            }
            Msg::Permissions(list) => {
                let rows = list.map(|list| {
                    list.into_iter()
                        .map(|p| serde_json::json!({"kind": p.kind, "origin": p.origin, "allowed": p.allowed}))
                        .collect::<Vec<_>>()
                });
                self.script(&format!("showPermissions({})", serde_json::json!(rows)));
            }
            Msg::Update(result, asked) => {
                self.script(&format!("updateResult({result},{asked})"));
            }
            Msg::Studio(code) => self.script(&code),
            Msg::Preferences(data) => {
                if let Some(transfer) = &mut self.transfer {
                    transfer.read(data, &self.ui);
                }
            }
            Msg::Command(raw) => self.command(&raw, flow),
            Msg::SuspendReady(source, state) => self.suspend(source, state),
            Msg::Paused(source, paused) => {
                if let Some(view) = self.views.get(&source) {
                    if paused && (!self.saver || source == self.current) {
                        let _ = runtime::resume(view);
                    } else {
                        if paused {
                            self.sleeping.insert(source);
                        }
                        let keep = self.unsaved.contains(&source);
                        self.script(&format!("idleResult({source},{paused},{keep})"));
                    }
                }
            }
            Msg::Fullscreen(source, active) => {
                if self.current != source || !self.views.contains_key(&source) {
                    return;
                }
                if active {
                    self.mode.cinema = Some(source);
                    self.panel = None;
                    self.manager.close();
                    self.script("dismiss()");
                } else if self.mode.cinema == Some(source) {
                    self.mode.cinema = None;
                } else {
                    return;
                }
                self.layout();
            }
            Msg::External(url) => {
                self.win.set_minimized(false);
                self.win.set_focus();
                if let Some(url) = external(&url) {
                    if self.ui_ready {
                        self.open_tab(&url);
                    } else {
                        self.waiting.push(url);
                    }
                }
            }
            Msg::Key(source, key) => self.key(source, key),
            Msg::Addons(event) => self.manager.event(&self.win, &self.ui, *event),
            Msg::Memo(token, text) => {
                if self.panel.as_ref().is_some_and(|p| p.token == token) {
                    self.panel = None;
                    self.script(&format!(
                        "panelResult({token},0,{})",
                        serde_json::json!(text)
                    ));
                }
            }
            Msg::Panel(token, index) => self.panel_choice(token, index),
            Msg::ClosePopup(source, token) => {
                if self.current == source {
                    self.manager.close_if(token)
                }
            }
            Msg::StoreOffer(source, ext) => {
                if self.current == source
                    && let Some(raw) = self.views.get(&source).and_then(|v| v.url().ok())
                    && crate::allowed(&raw)
                    && store::detail(&raw).as_ref() == Some(&ext)
                {
                    self.script(&format!("storeOffer({source},{})", serde_json::json!(raw)));
                }
            }
            Msg::StoreChanged(source) => {
                if let Some(raw) = self
                    .views
                    .get(&source)
                    .and_then(|v| v.url().ok())
                    .filter(|s| {
                        s.starts_with("https://chromewebstore.google.com/") && crate::allowed(s)
                    })
                {
                    self.script(&format!("syncStore({source},{})", serde_json::json!(raw)));
                }
            }
            Msg::RequestContext(source) => {
                if let Some(view) = self
                    .views
                    .get(&source)
                    .filter(|_| self.current == source && self.panel.is_none())
                {
                    let reply = self.proxy.clone();
                    let _ = view.evaluate_script_with_callback(
                        "window.__aegisReadPoint?.()",
                        move |raw| {
                            if let Some((x, y)) = serde_json::from_str::<(u16, u16)>(&raw)
                                .ok()
                                .filter(|&(x, y)| x <= 10000 && y <= 10000)
                            {
                                let _ = reply.send_event(Msg::ContextPoint(source, x, y));
                            }
                        },
                    );
                }
            }
            Msg::ContextPoint(source, x, y) => {
                if self.current == source
                    && self.views.contains_key(&source)
                    && self.panel.is_none()
                {
                    let size = self
                        .win
                        .inner_size()
                        .to_logical::<f64>(self.win.scale_factor());
                    let left = (size.width * f64::from(x) / 10000.).round();
                    let top = ((size.height - page::BAR - self.insets.top) * f64::from(y) / 10000.)
                        .round();
                    self.script(&format!("webMenu({left},{top})"));
                }
            }
            Msg::Segments(source, job, text) => {
                if self.views.contains_key(&source) {
                    self.script(&format!(
                        "translateSegments({source},{job},{})",
                        serde_json::json!(text)
                    ));
                }
            }
            // La richiesta può arrivare dopo la chiusura o il cambio di scheda.
            Msg::OpenTab(source, url) => {
                if (self.current == source && self.views.contains_key(&source))
                    || source == crate::studio::SIDE
                {
                    self.open_tab(&url);
                }
            }
            Msg::StyleCheck(source, observed) => {
                if self.qa.online() && self.views.contains_key(&source) {
                    self.script(&format!(
                        "window.styleProbeDone({})",
                        serde_json::json!(observed)
                    ));
                }
            }
            Msg::Loaded(source) => {
                if let Some(view) = self.views.get(&source) {
                    if self.shared || self.manager.routed.contains(&source) {
                        let _ = view.evaluate_script(&extensions::page_styles());
                    }
                    translation::detect(view, self.proxy.clone(), source);
                    if self.style_mask != 0 {
                        let _ = view.evaluate_script(&extensions::apply(self.style_mask));
                    }
                }
            }
            Msg::PageUpdate(source, code) => {
                if self.views.contains_key(&source) {
                    self.script(&code);
                    self.qa.after_update(&self.ui);
                }
            }
            Msg::Preview(request, response) => {
                self.pending_preview = false;
                self.script(&format!("sessionPreview({request},{response})"));
            }
        }
    }

    fn suspend(&mut self, source: u64, state: u8) {
        if state == 2 {
            self.unsaved.insert(source);
        } else {
            self.unsaved.remove(&source);
        }
        if self.saver
            && source != self.current
            && let Some(view) = self.views.get(&source)
        {
            let sender = self.proxy.clone();
            if state == 0
                || runtime::suspend_idle(view, move |paused| {
                    let _ = sender.send_event(Msg::Paused(source, paused));
                })
                .is_err()
            {
                self.script(&format!("idleResult({source},false)"));
            }
        }
    }

    fn key(&mut self, source: u64, key: runtime::Key) {
        if let runtime::Key::Shortcut(name, shift) = key {
            if source == self.current && self.views.contains_key(&source) {
                let _ = self.ui.focus();
                self.script(&format!("shortcut('{name}',{shift})"));
            }
            return;
        }
        if source != 0 && source != self.current {
            return;
        }
        if self.mode.cinema.is_some() {
            self.mode.exit_video(&self.views);
        } else if key == runtime::Key::F11 || self.mode.browser {
            self.mode.browser = !self.mode.browser;
        } else {
            return;
        }
        self.manager.close();
        self.panel = None;
        self.script("dismiss()");
        self.layout();
    }

    fn panel_choice(&mut self, token: u64, index: i32) {
        let Some(panel) = self.panel.as_ref().filter(|p| p.token == token) else {
            return;
        };
        if panel.addons && panel.keep.contains(&index) {
            self.script(&format!("panelResult({token},{index})"));
            return;
        }
        if Qa::panel(self, token, index) {
            return;
        }
        self.panel = None;
        self.script(&format!("panelResult({token},{index})"));
    }

    /// Riallinea visibilità e dimensioni dopo un cambio di scheda o di finestra.
    pub fn layout(&mut self) {
        self.mode.sync(&self.win);
        let current = self.current;
        if self.sleeping.remove(&current)
            && let Some(view) = self.views.get(&current)
        {
            let _ = runtime::resume(view);
        }
        let shown = self.views.contains_key(&current);
        let pair = self.pair();
        let low = self.saver && shown;
        if low != self.shell_low {
            let _ = runtime::memory_target(&self.ui, low);
            self.shell_low = low;
        }
        let full = self.mode.full() && shown;
        let _ = self.ui.set_visible(!full);
        if !full {
            let _ = self.ui.set_bounds(page::full(&self.win));
        }
        for (id, view) in &self.views {
            let slot = match pair {
                Some([a, _]) if *id == a => Some(page::Slot::Left),
                Some([_, b]) if *id == b => Some(page::Slot::Right),
                Some(_) => None,
                None => (*id == current).then_some(page::Slot::Whole),
            };
            let slot = if full {
                (*id == current).then_some(page::Slot::Whole)
            } else {
                slot
            };
            let slot = slot.filter(|_| !self.insets.cover);
            let _ = view.set_visible(slot.is_some());
            if let Some(slot) = slot {
                let _ = view.set_bounds(if full {
                    page::full(&self.win)
                } else {
                    page::page_rect(&self.win, &self.insets, slot)
                });
            }
        }
        if let Some((_, side)) = &self.side {
            let _ = side.set_visible(!full && !self.insets.cover && self.insets.right > 0.);
            let _ = side.set_bounds(page::side_rect(&self.win, &self.insets));
        }
    }

    /// Le due schede affiancate, se quella corrente è una di loro ed esistono.
    pub fn pair(&self) -> Option<[u64; 2]> {
        self.insets.split.filter(|[a, b]| {
            a != b
                && [a, b].contains(&&self.current)
                && self.views.contains_key(a)
                && self.views.contains_key(b)
        })
    }

    pub fn finish_transfer(&mut self) {
        self.transfer = None;
        self.starting.store(false, Ordering::Release);
        self.script("location.reload()");
    }
}

fn toolbar(
    events: &EventLoop<Msg>,
    win: &Window,
    context: &mut WebContext,
    shared: bool,
    style_root: Option<&PathBuf>,
    loading: Arc<AtomicBool>,
    session: Mode,
) -> wry::Result<WebView> {
    use wry::WebViewBuilderExtWindows;
    let proxy = events.create_proxy();
    let ui = shell_profile::builder(context, shared);
    let ui = if let Some(root) = style_root {
        ui.with_extensions_path(root)
    } else {
        ui
    };
    let ui = ui
        .with_bounds(page::full(win))
        .with_custom_protocol("aegis".into(), move |_, request| {
            serve(
                request.uri().path(),
                loading.load(Ordering::Acquire),
                session,
            )
        })
        .with_url("aegis://localhost/")
        .with_navigation_handler(|s| shell_origin(&s))
        .with_hotkeys_zoom(false)
        .with_new_window_req_handler(|_, _| NewWindowResponse::Deny)
        .with_ipc_handler(move |r| {
            if shell_origin(&r.uri().to_string()) {
                let _ = proxy.send_event(Msg::Command(r.into_body()));
            }
        })
        .build_as_child(win)?;
    let keys = events.create_proxy();
    // Nella barra le scorciatoie arrivano già a JavaScript.
    let _ = runtime::accelerator_keys(&ui, false, move |key| {
        let _ = keys.send_event(Msg::Key(0, key));
    });
    Ok(ui)
}

const CSP: &str = "default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:; worker-src blob:; connect-src 'self' blob:; style-src 'unsafe-inline'; img-src data: blob:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";

/// Protocollo locale dell'interfaccia: il documento e le risorse di traduzione.
fn serve(
    path: &str,
    loading: bool,
    session: Mode,
) -> wry::http::Response<std::borrow::Cow<'static, [u8]>> {
    use std::borrow::Cow;
    use wry::http::{HeaderValue, Response, StatusCode};
    let (body, kind) = if path != "/" {
        (
            Cow::Borrowed(translation::asset(path)),
            "application/octet-stream",
        )
    } else {
        let html = if loading {
            shell_profile::START.to_owned()
        } else {
            page::shell(session.name())
        };
        (Cow::Owned(html.into_bytes()), "text/html; charset=utf-8")
    };
    let missing = body.is_empty();
    let mut response = Response::new(body);
    if missing {
        *response.status_mut() = StatusCode::NOT_FOUND;
    }
    let headers = response.headers_mut();
    headers.insert("content-type", HeaderValue::from_static(kind));
    headers.insert("cache-control", HeaderValue::from_static("no-store"));
    if path == "/" {
        headers.insert("content-security-policy", HeaderValue::from_static(CSP));
    }
    response
}
