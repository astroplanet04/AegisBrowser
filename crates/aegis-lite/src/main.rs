//! AegisBrowser per Linux e macOS: la stessa barra (HTML e JS) e la stessa logica
//! Rust della versione Windows, sopra il motore WebKit del sistema.
#![cfg_attr(windows, windows_subsystem = "windows")]
#[path = "../../aegis-desktop/src/address.rs"]
mod address;
// WebKit non chiede richiesta per richiesta: quella parte resta inutilizzata.
#[allow(dead_code)]
#[path = "../../aegis-desktop/src/blocker.rs"]
mod blocker;
#[path = "../../aegis-desktop/src/bookmarks.rs"]
mod bookmarks;
#[path = "../../aegis-desktop/src/layout.rs"]
mod layout;
#[allow(dead_code)]
#[path = "../../aegis-desktop/src/native_panel.rs"]
mod native_panel;
mod platform;
mod qa;
#[path = "../../aegis-desktop/src/reader.rs"]
mod reader;
mod rules;
mod runtime;
#[path = "../../aegis-desktop/src/shell_page.rs"]
mod shell_page;
mod shell_profile;
#[path = "../../aegis-desktop/src/sync.rs"]
mod sync;
#[path = "../../aegis-desktop/src/update.rs"]
mod update;

pub(crate) use address::{allowed, external, shell_origin};
use blocker::Blocker;
use layout::{Layout, Slot, full, page_rect, side_rect};
use serde_json::{Value, json};
use std::{
    cell::RefCell,
    collections::{HashMap, HashSet},
    path::{Path, PathBuf},
    rc::Rc,
    time::{SystemTime, UNIX_EPOCH},
};
use tao::{
    dpi::LogicalSize,
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoop, EventLoopBuilder, EventLoopProxy},
    window::{ResizeDirection, Window, WindowBuilder},
};
use wry::{NewWindowResponse, PageLoadEvent, WebContext, WebView, WebViewBuilder};

/// Numero riservato alla vista del pannello laterale: non è mai una scheda.
const SIDE: u64 = 900_000_000;
const IDLE: &str = include_str!("../../aegis-desktop/src/idle.js");
const SPEAK: &str = include_str!("../../aegis-desktop/src/speak.js");

pub(crate) enum Msg {
    Command(String),
    PageUpdate(u64, String),
    OpenTab(u64, String),
    Shortcut(u64, String, bool),
    #[cfg_attr(not(target_os = "macos"), allow(dead_code))]
    External(String),
    Panel(u64, i32),
    Memo(u64, String),
    SuspendReady(u64, u8),
    Download(u64, PathBuf, &'static str),
    Update(Value, bool),
    /// Risposta pronta per la barra, composta solo da codice e JSON.
    Script(String),
    Rules(Option<String>),
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Mode {
    Primary,
    Window,
    Private,
}

impl Mode {
    fn name(self) -> &'static str {
        match self {
            Self::Primary => "primary",
            Self::Window => "window",
            Self::Private => "private",
        }
    }
}

pub(crate) fn data_dir() -> PathBuf {
    std::env::var_os("AEGIS_DATA")
        .map(PathBuf::from)
        .or_else(|| dirs::data_dir().map(|d| d.join("AegisBrowser")))
        .unwrap_or_else(|| PathBuf::from(".aegis"))
}

const OS: &str = if cfg!(target_os = "macos") {
    "macos"
} else if cfg!(target_os = "linux") {
    "linux"
} else {
    "windows"
};

fn toolbar_html(mode: Mode) -> String {
    let mut html = shell_page::shell(mode.name()).replacen(
        "</style>",
        concat!(include_str!("lite.css"), "</style>"),
        1,
    );
    if let Some(end) = html.rfind("</script>") {
        html.insert_str(end, &include_str!("lite.js").replace("__OS__", OS));
    }
    html
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "download".to_owned())
}

/// Un file già presente non viene sovrascritto.
fn free_path(folder: &Path, name: &str) -> PathBuf {
    let first = folder.join(name);
    if !first.exists() {
        return first;
    }
    let (stem, extension) = match name.rsplit_once('.') {
        Some((stem, extension)) if !stem.is_empty() => (stem, format!(".{extension}")),
        _ => (name, String::new()),
    };
    (1..1000)
        .map(|n| folder.join(format!("{stem} ({n}){extension}")))
        .find(|path| !path.exists())
        .unwrap_or(first)
}

struct App {
    win: Window,
    proxy: EventLoopProxy<Msg>,
    ui: WebView,
    ui_ctx: WebContext,
    ctx: WebContext,
    views: HashMap<u64, WebView>,
    side: Option<(String, WebView)>,
    panel: Option<native_panel::Panel>,
    current: u64,
    insets: Layout,
    saver: bool,
    unsaved: HashSet<u64>,
    waiting: Vec<String>,
    blocker: Blocker,
    shield: String,
    /// Ultime regole compilate: le stesse non si ricompilano.
    rules: Option<Option<String>>,
    dir: PathBuf,
    mode: Mode,
    sources: Vec<bookmarks::Source>,
    downloads: Rc<RefCell<HashMap<String, (u64, PathBuf)>>>,
    saved_files: HashSet<PathBuf>,
    downloads_hooked: bool,
    run: u64,
}

impl App {
    fn script(&self, code: &str) {
        let _ = self.ui.evaluate_script(code);
    }

    fn page(&mut self, id: u64, url: &str) -> wry::Result<WebView> {
        let title = self.proxy.clone();
        let load = self.proxy.clone();
        let popup = self.proxy.clone();
        let keys = self.proxy.clone();
        let mut builder = WebViewBuilder::new_with_web_context(&mut self.ctx)
            .with_bounds(page_rect(&self.win, &self.insets, Slot::Whole))
            .with_incognito(self.mode == Mode::Private)
            .with_url(url)
            // Anche le cornici interne passano di qui: oltre a HTTPS servono
            // gli indirizzi generati dalla pagina stessa.
            .with_navigation_handler(|s| {
                allowed(&s)
                    || ["about:", "data:", "blob:"]
                        .iter()
                        .any(|p| s.starts_with(p))
            })
            .with_initialization_script(include_str!("keys.js"))
            .with_ipc_handler(move |request| {
                // I siti possono scrivere qui: si accettano solo scorciatoie innocue.
                let mut parts = request.body().split(':');
                if let (Some("key"), Some(key), Some(shift)) =
                    (parts.next(), parts.next(), parts.next())
                    && matches!(
                        key,
                        "l" | "t"
                            | "w"
                            | "d"
                            | "h"
                            | "b"
                            | "j"
                            | "r"
                            | "a"
                            | "tab"
                            | "1"
                            | "2"
                            | "3"
                            | "4"
                            | "5"
                            | "6"
                            | "7"
                            | "8"
                            | "9"
                    )
                {
                    let _ = keys.send_event(Msg::Shortcut(id, key.to_owned(), shift == "1"));
                }
            })
            .with_document_title_changed_handler(move |text| {
                let text: String = text.chars().take(512).collect();
                let _ = title.send_event(Msg::PageUpdate(
                    id,
                    format!("update({id},'title',{})", json!(text)),
                ));
            })
            .with_on_page_load_handler(move |event, url| {
                if !allowed(&url) {
                    return;
                }
                let mut code = format!("update({id},'url',{});", json!(url));
                if matches!(event, PageLoadEvent::Finished) {
                    code.push_str(&format!("update({id},'visited',true);"));
                }
                let _ = load.send_event(Msg::PageUpdate(id, code));
            })
            .with_new_window_req_handler(move |url, _| {
                if allowed(&url) {
                    let _ = popup.send_event(Msg::OpenTab(id, url));
                }
                NewWindowResponse::Deny
            });
        // Su Linux i gestori valgono per tutto il contesto: si registrano una volta.
        if !cfg!(target_os = "linux") || !self.downloads_hooked {
            self.downloads_hooked = true;
            let started = self.downloads.clone();
            let finished = self.downloads.clone();
            let report = self.proxy.clone();
            let done = self.proxy.clone();
            builder = builder
                .with_download_started_handler(move |url, path| {
                    let folder = dirs::download_dir().unwrap_or_else(data_dir);
                    *path = free_path(&folder, &file_name(path));
                    let mut all = started.borrow_mut();
                    let key = all.len() as u64 + 1;
                    all.insert(url, (key, path.clone()));
                    let _ = report.send_event(Msg::Download(key, path.clone(), "running"));
                    true
                })
                .with_download_completed_handler(move |url, _, ok| {
                    if let Some((key, path)) = finished.borrow().get(&url) {
                        let state = if ok { "done" } else { "failed" };
                        let _ = done.send_event(Msg::Download(*key, path.clone(), state));
                    }
                });
        }
        let view = platform::attach(builder, &self.win)?;
        platform::filter_view(&view);
        Ok(view)
    }

    fn layout(&mut self) {
        let _ = self.ui.set_bounds(full(&self.win));
        let pair = self.insets.split.filter(|[a, b]| {
            a != b
                && [a, b].contains(&&self.current)
                && self.views.contains_key(a)
                && self.views.contains_key(b)
        });
        for (id, view) in &self.views {
            let slot = match pair {
                Some([a, _]) if *id == a => Some(Slot::Left),
                Some([_, b]) if *id == b => Some(Slot::Right),
                Some(_) => None,
                None => (*id == self.current).then_some(Slot::Whole),
            }
            .filter(|_| !self.insets.cover);
            let _ = view.set_visible(slot.is_some());
            if let Some(slot) = slot {
                let _ = view.set_bounds(page_rect(&self.win, &self.insets, slot));
            }
        }
        if let Some((_, side)) = &self.side {
            let _ = side.set_visible(!self.insets.cover && self.insets.right > 0.);
            let _ = side.set_bounds(side_rect(&self.win, &self.insets));
        }
    }

    fn go(&mut self, id: u64, url: &str) {
        let loaded = allowed(url)
            && match self.views.get(&id) {
                Some(view) => view.load_url(url).is_ok(),
                None => match self.page(id, url) {
                    Ok(view) => {
                        self.views.insert(id, view);
                        true
                    }
                    Err(_) => false,
                },
            };
        if !loaded {
            self.script(&format!("update({id},'error',true)"));
        }
        self.panel = None;
        self.layout();
    }

    /// Apre un sito nel pannello; con testo vuoto chiude la vista.
    fn open_side(&mut self, value: &str) {
        let Some(url) = external(value) else {
            self.side = None;
            return;
        };
        if self.side.as_ref().is_none_or(|(open, _)| *open != url) {
            self.side = None;
            match self.page(SIDE, &url) {
                Ok(view) => self.side = Some((url, view)),
                Err(_) => self.script("studio.sideFailed()"),
            }
        }
        self.layout();
    }

    fn idle(&mut self, id: u64) {
        if self.saver
            && id != self.current
            && let Some(view) = self.views.get(&id)
        {
            let reply = self.proxy.clone();
            let _ = view.evaluate_script_with_callback(IDLE, move |state| {
                let _ = reply.send_event(Msg::SuspendReady(id, state.parse().unwrap_or(0)));
            });
        }
    }

    /// Ricompila il blocco fuori dal thread dell'interfaccia.
    fn rebuild_rules(&self) {
        let (blocker, dir, reply) = (self.blocker.clone(), self.dir.clone(), self.proxy.clone());
        std::thread::spawn(move || {
            let rules = blocker.plain(&dir).map(|plain| rules::encode(&plain));
            let _ = reply.send_event(Msg::Rules(rules));
        });
    }

    fn check_update(&self, asked: bool) {
        let reply = self.proxy.clone();
        std::thread::spawn(move || {
            let _ = reply.send_event(Msg::Update(update::check(), asked));
        });
    }

    fn spawn(&self, private: bool, url: &str) {
        let started = std::env::current_exe().and_then(|exe| {
            let mut command = std::process::Command::new(exe);
            command.arg(if private { "--private" } else { "--window" });
            if let Some(url) = external(url) {
                command.arg(url);
            }
            command.spawn()
        });
        if started.is_err() {
            self.script("inform('Nuova finestra','Impossibile aprire un’altra finestra.')");
        }
    }

    /// Mostra la cartella di un file scaricato in questa sessione.
    fn reveal(&self, value: &str) {
        let path = Path::new(value);
        if !self.saved_files.contains(path) || !path.is_file() {
            return;
        }
        let _ = if cfg!(target_os = "macos") {
            std::process::Command::new("open")
                .arg("-R")
                .arg(path)
                .spawn()
        } else {
            std::process::Command::new(if cfg!(windows) {
                "explorer"
            } else {
                "xdg-open"
            })
            .arg(path.parent().unwrap_or(path))
            .spawn()
        };
    }

    fn import_bookmarks(&self, value: &str) {
        let source = value
            .parse::<usize>()
            .ok()
            .and_then(|i| self.sources.get(i).cloned());
        if source.is_none() && value != "file" {
            return;
        }
        let reply = self.proxy.clone();
        let send = move |found: Vec<bookmarks::Bookmark>| {
            let _ = reply.send_event(Msg::Script(format!("studio.imported({})", json!(found))));
        };
        match source {
            Some(source) => drop(std::thread::spawn(move || send(source.read()))),
            // La finestra di scelta del file vive sul thread principale.
            None => {
                if let Some(found) = bookmarks::pick() {
                    send(found);
                }
            }
        }
    }

    fn sync_status(&self, failed: Option<String>) {
        self.script(&format!(
            "studio.syncStatus({})",
            json!({"url": sync::address(&self.dir), "error": failed})
        ));
    }

    fn sync_setup(&self, value: &str) {
        if value.is_empty() {
            sync::disable(&self.dir);
        }
        if value.is_empty() || value == "status" {
            self.sync_status(None);
            return;
        }
        let Ok((url, phrase)) = serde_json::from_str::<(String, String)>(value) else {
            return;
        };
        if !allowed(&url) {
            self.sync_status(Some("Serve un indirizzo HTTPS.".into()));
            return;
        }
        let (dir, reply) = (self.dir.clone(), self.proxy.clone());
        std::thread::spawn(move || {
            let outcome = sync::configure(&dir, &url, &phrase);
            let status = json!({"url": sync::address(&dir), "error": outcome.err(), "ready": true});
            let _ = reply.send_event(Msg::Script(format!("studio.syncStatus({status})")));
        });
    }

    fn sync_now(&self, value: &str) {
        let Ok(local) = serde_json::from_str::<Value>(value) else {
            return;
        };
        let (dir, reply) = (self.dir.clone(), self.proxy.clone());
        std::thread::spawn(move || {
            let result = match sync::sync(&dir, local) {
                Ok(data) => json!({"data": data}),
                Err(error) => json!({"error": error}),
            };
            let _ = reply.send_event(Msg::Script(format!("studio.synced({result})")));
        });
    }

    fn command(&mut self, raw: &str, flow: &mut ControlFlow) {
        let Ok((name, id, value)) = serde_json::from_str::<(String, u64, String)>(raw) else {
            return;
        };
        if qa::command(self, &name, id, &value, flow) {
            return;
        }
        let view = self.views.get(&id);
        match name.as_str() {
            "ready" => {
                for url in std::mem::take(&mut self.waiting) {
                    self.script(&format!("add({})", json!(url)));
                }
            }
            "go" => self.go(id, &value),
            "select" => {
                self.current = id;
                self.panel = None;
                if !self.views.contains_key(&id) {
                    let _ = self.ui.focus();
                }
                self.layout();
            }
            "drop" => {
                if let Ok(key) = value.parse() {
                    self.views.remove(&key);
                }
            }
            "back" => drop(view.map(|v| v.evaluate_script("history.back()"))),
            "forward" => drop(view.map(|v| v.evaluate_script("history.forward()"))),
            "stop" => drop(view.map(|v| v.evaluate_script("window.stop()"))),
            "reload" | "refresh" => drop(view.map(|v| v.evaluate_script("location.reload()"))),
            "print" => drop(view.map(|v| v.print())),
            "zoom" => {
                if let (Some(view), Ok(zoom)) = (view, value.parse::<f64>()) {
                    let _ = view.zoom(zoom.clamp(0.5, 3.));
                }
            }
            "layoutChange" => {
                if let Ok(layout) = serde_json::from_str::<Layout>(&value) {
                    self.insets = layout.checked();
                    self.layout();
                }
            }
            "side" => self.open_side(&value),
            "speak" => {
                if let Some(view) = view {
                    let reply = self.proxy.clone();
                    let script = SPEAK.replace("__STOP__", &(value == "stop").to_string());
                    let _ = view.evaluate_script_with_callback(&script, move |result| {
                        let _ = reply.send_event(Msg::Script(format!(
                            "studio.speaking({id},{})",
                            result == "true"
                        )));
                    });
                }
            }
            "reading" => {
                if let Some(view) = view {
                    reader::apply(view, self.proxy.clone(), id, &value);
                }
            }
            "pageColor" => {
                if let Some(view) = view {
                    let reply = self.proxy.clone();
                    let _ = view.evaluate_script_with_callback(
                        "document.querySelector('meta[name=\"theme-color\"]')?.content||''",
                        move |result| {
                            let color: String = serde_json::from_str(&result).unwrap_or_default();
                            let color: String = color.chars().take(32).collect();
                            let _ = reply.send_event(Msg::Script(format!(
                                "studio.pageColor({id},{})",
                                json!(color)
                            )));
                        },
                    );
                }
            }
            "shield" => {
                if value != self.shield {
                    self.blocker.configure(&value);
                    self.shield = value;
                    self.rebuild_rules();
                }
            }
            "panel" => {
                if self.current == id && self.views.contains_key(&id) {
                    self.panel = native_panel::open(
                        &self.win,
                        &mut self.ui_ctx,
                        false,
                        self.proxy.clone(),
                        &value,
                        false,
                    );
                }
                if self.panel.is_none() {
                    self.script("dismiss()");
                }
            }
            "hidePanel" => {
                if self.panel.as_ref().map(|p| p.token) == value.parse().ok() {
                    self.panel = None;
                }
            }
            "memory" => self.saver = value == "on",
            "idle" => self.idle(id),
            "updateCheck" => self.check_update(true),
            "newWindow" => self.spawn(false, &value),
            "privateWindow" => self.spawn(true, &value),
            "downloadReveal" => self.reveal(&value),
            "bookmarkSources" => {
                self.sources = bookmarks::discover();
                self.script(&format!("studio.sources({})", json!(&self.sources)));
            }
            "bookmarkImport" => self.import_bookmarks(&value),
            "syncSetup" => self.sync_setup(&value),
            "syncNow" => self.sync_now(&value),
            "min" => self.win.set_minimized(true),
            "max" => self.win.set_maximized(!self.win.is_maximized()),
            "quit" => *flow = ControlFlow::Exit,
            "drag" => drop(self.win.drag_window()),
            "resize" if !self.win.is_maximized() => {
                use ResizeDirection::*;
                let direction = match value.as_str() {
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
            _ => {}
        }
    }

    fn message(&mut self, message: Msg, flow: &mut ControlFlow) {
        match message {
            Msg::Command(raw) => self.command(&raw, flow),
            Msg::PageUpdate(source, code) => {
                if self.views.contains_key(&source) {
                    self.script(&code);
                }
            }
            Msg::OpenTab(source, url) => {
                if source == SIDE || self.current == source {
                    self.script(&format!("add({})", json!(url)));
                }
            }
            Msg::Shortcut(source, key, shift) => {
                if self.current == source {
                    let _ = self.ui.focus();
                    self.script(&format!("shortcut('{key}',{shift})"));
                }
            }
            Msg::External(url) => {
                if let Some(url) = external(&url) {
                    self.script(&format!("add({})", json!(url)));
                    self.win.set_focus();
                }
            }
            Msg::Panel(token, index) => {
                if self.panel.as_ref().is_some_and(|p| p.token == token) {
                    self.panel = None;
                    self.script(&format!("panelResult({token},{index})"));
                }
            }
            Msg::Memo(token, text) => {
                if self.panel.as_ref().is_some_and(|p| p.token == token) {
                    self.panel = None;
                    self.script(&format!("panelResult({token},0,{})", json!(text)));
                }
            }
            Msg::SuspendReady(source, state) => {
                // WebKit sospende da solo le viste nascoste: qui si segna soltanto
                // che la scheda si può chiudere dopo cinque minuti.
                if state == 2 {
                    self.unsaved.insert(source);
                } else {
                    self.unsaved.remove(&source);
                }
                if self.saver && source != self.current {
                    let keep = self.unsaved.contains(&source);
                    self.script(&format!("idleResult({source},{},{keep})", state != 0));
                }
            }
            Msg::Download(key, path, state) => {
                self.saved_files.insert(path.clone());
                let size = std::fs::metadata(&path).map_or(0, |m| m.len());
                self.script(&format!(
                    "downloadEvent({})",
                    json!({
                        "run": self.run, "key": key, "name": file_name(&path),
                        "path": path.to_string_lossy(), "state": state,
                        "received": size, "total": size,
                    })
                ));
            }
            Msg::Update(result, asked) => self.script(&format!("updateResult({result},{asked})")),
            Msg::Script(code) => self.script(&code),
            Msg::Rules(rules) => {
                if self.rules.as_ref() != Some(&rules) {
                    self.rules = Some(rules.clone());
                    platform::set_rules(&self.dir.join("filters"), rules);
                }
            }
        }
    }
}

fn start(events: &EventLoop<Msg>) -> Result<App, Box<dyn std::error::Error>> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let mode = if args.iter().any(|a| a == "--private") {
        Mode::Private
    } else if args.iter().any(|a| a == "--window") {
        Mode::Window
    } else {
        Mode::Primary
    };
    let dir = data_dir();
    std::fs::create_dir_all(&dir)?;
    let builder = WindowBuilder::new()
        .with_title(if mode == Mode::Private {
            "AegisBrowser — Privata"
        } else {
            "AegisBrowser"
        })
        // Su macOS si tengono cornice e pulsanti di sistema.
        .with_decorations(cfg!(target_os = "macos"))
        .with_inner_size(LogicalSize::new(1240., 820.))
        .with_min_inner_size(LogicalSize::new(640., 460.));
    let win = builder.build(events)?;
    platform::prepare(&win);
    let proxy = events.create_proxy();
    let mut ui_ctx = WebContext::new(Some(dir.join("ui")));
    let ctx = WebContext::new(Some(dir.join("web")));
    let commands = proxy.clone();
    let html = toolbar_html(mode);
    let ui = WebViewBuilder::new_with_web_context(&mut ui_ctx)
        .with_bounds(full(&win))
        .with_incognito(mode == Mode::Private)
        .with_custom_protocol("aegis".into(), move |_, request| {
            let found = request.uri().path() == "/";
            let body = if found { html.clone() } else { String::new() };
            wry::http::Response::builder()
                .status(if found { 200 } else { 404 })
                .header("content-type", "text/html; charset=utf-8")
                .header("content-security-policy", shell_page::CSP)
                .header("cache-control", "no-store")
                .body(std::borrow::Cow::Owned(body.into_bytes()))
                .unwrap_or_default()
        })
        .with_url("aegis://localhost/")
        .with_navigation_handler(|s| shell_origin(&s))
        .with_new_window_req_handler(|_, _| NewWindowResponse::Deny)
        .with_ipc_handler(move |request| {
            let _ = commands.send_event(Msg::Command(request.body().clone()));
        });
    let ui = platform::attach(ui, &win)?;
    let blocker = Blocker::load(&dir);
    Ok(App {
        win,
        proxy,
        ui,
        ui_ctx,
        ctx,
        views: HashMap::new(),
        side: None,
        panel: None,
        current: 0,
        insets: Layout::default(),
        saver: true,
        unsaved: HashSet::new(),
        waiting: args.iter().filter_map(|a| external(a)).collect(),
        blocker,
        shield: String::new(),
        rules: None,
        dir,
        mode,
        sources: Vec::new(),
        downloads: Rc::default(),
        saved_files: HashSet::new(),
        downloads_hooked: false,
        run: SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |d| d.as_secs()),
    })
}

/// Senza una barra dei menu macOS non consegna Comando+C e Comando+V.
#[cfg(target_os = "macos")]
fn mac_menu() -> Option<muda::Menu> {
    use muda::{Menu, PredefinedMenuItem as Item, Submenu};
    let menu = Menu::new();
    let app = Submenu::with_items(
        "AegisBrowser",
        true,
        &[&Item::hide(None), &Item::separator(), &Item::quit(None)],
    )
    .ok()?;
    let edit = Submenu::with_items(
        "Modifica",
        true,
        &[
            &Item::undo(None),
            &Item::redo(None),
            &Item::separator(),
            &Item::cut(None),
            &Item::copy(None),
            &Item::paste(None),
            &Item::select_all(None),
        ],
    )
    .ok()?;
    menu.append_items(&[&app, &edit]).ok()?;
    menu.init_for_nsapp();
    Some(menu)
}

fn run() -> Result<(), Box<dyn std::error::Error>> {
    let events = EventLoopBuilder::<Msg>::with_user_event().build();
    let mut app = start(&events)?;
    if app.mode == Mode::Primary {
        app.check_update(false);
        let (blocker, dir, reply) = (app.blocker.clone(), app.dir.clone(), app.proxy.clone());
        std::thread::spawn(move || {
            blocker.update_lists(&dir);
            let rules = blocker.plain(&dir).map(|plain| rules::encode(&plain));
            let _ = reply.send_event(Msg::Rules(rules));
        });
    }
    qa::start(&app);
    #[cfg(target_os = "macos")]
    let mut menu = None;
    events.run(move |event, _, flow| {
        *flow = ControlFlow::Wait;
        match event {
            #[cfg(target_os = "macos")]
            Event::NewEvents(tao::event::StartCause::Init) => menu = mac_menu(),
            #[cfg(target_os = "macos")]
            Event::Opened { urls } => {
                for url in urls {
                    let _ = app.proxy.send_event(Msg::External(url.to_string()));
                }
            }
            Event::UserEvent(message) => app.message(message, flow),
            Event::WindowEvent { event, .. } => match event {
                WindowEvent::CloseRequested => *flow = ControlFlow::Exit,
                WindowEvent::Resized(_) | WindowEvent::ScaleFactorChanged { .. } => {
                    app.panel = None;
                    app.layout();
                }
                _ => {}
            },
            _ => {}
        }
        #[cfg(target_os = "macos")]
        let _ = &menu;
    })
}

fn main() {
    if let Err(error) = run() {
        eprintln!("Impossibile avviare AegisBrowser: {error}");
        std::process::exit(1);
    }
}
