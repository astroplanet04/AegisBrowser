//! Only the separate PagesWithExtensions profile ever receives third-party code.
//! It owns no custom protocol and has no access to the shell's command channel.
use crate::{
    Msg, bitwarden, crx,
    package::{Package, resource},
    store,
};
use aegis_extension_host::{self as host, Change, Extension};
use serde_json::json;
use std::{
    collections::{HashMap, HashSet},
    fs,
    path::PathBuf,
};
use tao::{
    dpi::{LogicalPosition, LogicalSize},
    event_loop::EventLoopProxy,
    window::Window,
};
use wry::{NewWindowResponse, Rect, WebContext, WebView};

type Proxy = EventLoopProxy<Msg>;
type Reply<T> = Result<T, &'static str>;
const FAILED: &str =
    "Operazione non riuscita. Controlla la cartella e la compatibilità con WebView2.";
pub enum Verified {
    Github(bitwarden::Verified),
    Store(crx::Verified),
}
impl Verified {
    fn commit(self) -> bool {
        match self {
            Self::Github(v) => v.matches(),
            Self::Store(v) => v.commit(),
        }
    }
}
fn version(s: &str) -> Reply<[u16; 4]> {
    let mut parts = [0; 4];
    for (i, p) in s.split('.').enumerate() {
        *parts.get_mut(i).ok_or(FAILED)? = p.parse().map_err(|_| FAILED)?;
    }
    Ok(parts)
}
fn bitwarden_package(p: &Package, root: &std::path::Path) -> bool {
    p.folder == bitwarden::folder(root)
        || p.store_id.as_deref() == Some("nngceckbapebfimnlniiiahkandclblb")
}
pub enum Event {
    Picked(Option<Reply<Package>>),
    Downloaded(Reply<(Verified, Package)>),
    Verified(bool),
    Installed(Reply<Extension>),
    Listed(Reply<Vec<Extension>>),
    Changed(bool),
    Ready(u64, Option<i32>),
    Measure(u64, i32),
    Size(u64, i32, u32, u32),
    Blur(u64),
    #[cfg(debug_assertions)]
    Inspect,
}
pub struct Manager {
    root: PathBuf,
    context: WebContext,
    control: Option<WebView>,
    items: Vec<Extension>,
    metadata: HashMap<String, Package>,
    proxy: Proxy,
    pending: Option<Package>,
    busy: bool,
    verified: Option<Verified>,
    pub routed: HashSet<u64>,
    pub current_page: Option<u64>,
    active: bool,
    popup: Option<WebView>,
    serial: u64,
    pub check: bool,
    #[cfg(debug_assertions)]
    pub probe: bool,
}
fn send(p: &Proxy, e: Event) {
    let _ = p.send_event(Msg::Addons(Box::new(e)));
}
fn id_ok(s: &str) -> bool {
    s.len() == 32 && s.bytes().all(|c| matches!(c, b'a'..=b'p'))
}
impl Manager {
    pub fn new(root: PathBuf, proxy: Proxy, check: bool) -> Self {
        let dir = root.join("PagesWithExtensions");
        let metadata = fs::read(root.join("addons-v1.json"))
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default();
        let active = dir.is_dir() && root.join("addons-active").is_file();
        Self {
            context: WebContext::new(Some(dir)),
            root,
            control: None,
            items: Vec::new(),
            metadata,
            proxy,
            pending: None,
            busy: false,
            verified: None,
            routed: HashSet::new(),
            current_page: None,
            active,
            popup: None,
            serial: 0,
            check,
            #[cfg(debug_assertions)]
            probe: false,
        }
    }
    pub fn probe_requested(&self) -> bool {
        #[cfg(debug_assertions)]
        return self.probe;
        #[cfg(not(debug_assertions))]
        false
    }
    pub fn profile(&mut self, tab: u64) -> Option<&mut WebContext> {
        if self.active {
            self.routed.insert(tab);
            Some(&mut self.context)
        } else {
            None
        }
    }
    // Do not keep an about:blank control tab in front of actual pages
    // when an extension enumerates tabs in this profile.
    pub fn page_created(&mut self) {
        if !self.busy && !self.routed.is_empty() {
            self.control = None;
        }
    }
    pub fn close(&mut self) {
        self.popup = None;
    }
    pub fn active_token(&self) -> Option<u64> {
        self.popup.as_ref().map(|_| self.serial)
    }
    pub fn close_if(&mut self, token: u64) {
        if self.active_token() == Some(token) {
            self.close()
        }
    }
    fn control(&mut self, win: &Window) -> Reply<&WebView> {
        if self.control.is_none() {
            self.control = Some(
                crate::engine::builder(&mut self.context)
                    .with_visible(false)
                    .with_focused(false)
                    .with_new_window_req_handler(|_, _| NewWindowResponse::Deny)
                    .with_navigation_handler(|s| s == "about:blank")
                    .with_url("about:blank")
                    .build_as_child(win)
                    .map_err(|_| FAILED)?,
            );
        }
        let control = self.control.as_ref().ok_or(FAILED)?;
        let _ = host::memory_target(control, true);
        Ok(control)
    }
    fn list(&mut self, win: &Window) -> Reply<()> {
        let p = self.proxy.clone();
        host::list(self.control(win)?, move |r| {
            send(&p, Event::Listed(r.map_err(|_| FAILED)))
        })
        .map_err(|_| FAILED)
    }
    fn publish(&self, ui: &WebView, error: &str) {
        let rows:Vec<_>=self.items.iter().map(|item|{
            let meta=self.metadata.get(&item.id);
            json!({"official":meta.is_some_and(|p|bitwarden_package(p,&self.root)), "id":item.id,"enabled":item.enabled,"name":item.name,"package":meta})
        }).collect();
        let _ = ui.evaluate_script(&format!(
            "localExtensions.receive({},{})",
            json!(rows),
            json!(error)
        ));
    }
    fn page(&mut self, win: &Window, value: &str) -> Reply<()> {
        let (id, kind, right): (String, String, i32) =
            serde_json::from_str(value).map_err(|_| FAILED)?;
        let item = self
            .items
            .iter()
            .find(|it| it.id == id && it.enabled && id_ok(&id))
            .ok_or(FAILED)?;
        let meta = self.metadata.get(&item.id).ok_or(FAILED)?;
        let target = match kind.as_str() {
            "popup" => &meta.popup,
            "options" => &meta.options,
            "side" => &meta.side,
            _ => return Err(FAILED),
        };
        let origin = format!("chrome-extension://{id}/");
        let url = format!(
            "{}{}",
            origin,
            target.as_deref().and_then(resource).ok_or(FAILED)?
        );
        let size = win.inner_size().to_logical::<f64>(win.scale_factor());
        let width = (if kind == "options" {
            780f64
        } else if bitwarden_package(meta, &self.root) {
            480f64
        } else {
            400f64
        })
        .min(size.width - 16.);
        let height = (match kind.as_str() {
            "options" => 720f64,
            "side" => size.height,
            _ => 600f64,
        })
        .min((size.height - 96.).max(1.));
        let right = if kind == "side" {
            (size.width - 8.) as i32
        } else {
            right
        };
        let x = (f64::from(right) - width)
            .max(8.)
            .min((size.width - width - 8.).max(8.));
        let bounds = Rect {
            position: LogicalPosition::new(x, 88.).into(),
            size: LogicalSize::new(width, height).into(),
        };
        let measure = (kind == "popup" && !bitwarden_package(meta, &self.root)).then_some(right);
        self.close();
        self.serial += 1;
        let token = self.serial;
        let p = self.proxy.clone();
        let loaded = std::cell::Cell::new(false);
        let builder = crate::engine::builder(&mut self.context);
        let builder = if kind == "popup"
            && self.routed.len() == 1
            && self
                .current_page
                .is_some_and(|tab| self.routed.contains(&tab))
        {
            builder.with_initialization_script(
                include_str!("popup_tabs.js").replace("__EXTENSION__", &id),
            )
        } else {
            builder
        };
        let view = builder
            .with_focused(false)
            .with_on_page_load_handler(move |event, url| {
                if matches!(event, wry::PageLoadEvent::Finished)
                    && url.starts_with("chrome-extension://")
                    && !loaded.replace(true)
                {
                    send(&p, Event::Ready(token, measure));
                }
            })
            .with_bounds(bounds)
            .with_navigation_handler(move |s| s.starts_with(&origin))
            .with_new_window_req_handler(|_, _| NewWindowResponse::Deny)
            .with_url(&url)
            .build_as_child(win)
            .map_err(|_| FAILED)?;
        let _ = view.focus();
        self.popup = Some(view);
        Ok(())
    }
    pub fn command(&mut self, win: &Window, ui: &WebView, op: &str, value: &str, diagnostic: bool) {
        let testing = self.check;
        #[cfg(debug_assertions)]
        let testing = testing || self.probe;
        if self.busy || diagnostic && !testing {
            return;
        }
        let result = self.start(win, ui, op, value, diagnostic);
        if let Err(error) = result {
            self.busy = false;
            self.publish(ui, error)
        }
    }
    fn start(
        &mut self,
        win: &Window,
        ui: &WebView,
        op: &str,
        value: &str,
        diagnostic: bool,
    ) -> Reply<()> {
        let proxy = self.proxy.clone();
        match op {
            "addonsList" => {
                if self.metadata.is_empty() || !self.root.join("PagesWithExtensions").is_dir() {
                    self.publish(ui, "");
                    return Ok(());
                }
                self.busy = true;
                self.list(win)
            }
            "addonsChromeWindow" if !diagnostic => {
                if !store::isolated_chrome(&self.root, value) {
                    return Err("Google Chrome non disponibile. Controlla se è installato.");
                }
                Ok(())
            }
            "addonsStore" | "addonsBitwarden" => {
                if diagnostic {
                    #[cfg(not(debug_assertions))]
                    return Err(FAILED);
                    #[cfg(debug_assertions)]
                    if !self.probe {
                        return Err(FAILED);
                    }
                }
                self.pending = None;
                self.verified = None;
                self.busy = true;
                let root = self.root.clone();
                let id = if op == "addonsStore" {
                    if !store::valid_id(value) {
                        return Err("Link del Chrome Web Store non valido.");
                    }
                    Some(value.to_owned())
                } else {
                    None
                };
                std::thread::spawn(move || {
                    let result = match id {
                        Some(id) => crx::Verified::download(&root, &id)
                            .map(|(v, p)| (Verified::Store(v), p)),
                        None => bitwarden::Verified::download(&root)
                            .map(|(v, p)| (Verified::Github(v), p)),
                    };
                    send(&proxy, Event::Downloaded(result))
                });
                Ok(())
            }
            "addonsPick" => {
                self.verified = None;
                self.pending = None;
                self.busy = true;
                if diagnostic {
                    let folder = self.root.join("Fixture");
                    fixture(&folder)?;
                    send(&proxy, Event::Picked(Some(Package::read(folder))));
                } else {
                    std::thread::spawn(move || {
                        let selected = rfd::FileDialog::new()
                            .set_title("Seleziona la cartella con manifest.json")
                            .pick_folder();
                        send(&proxy, Event::Picked(selected.map(Package::read)));
                    });
                }
                Ok(())
            }
            "addonsCancel" => {
                self.pending = None;
                self.verified = None;
                Ok(())
            }
            "addonsInstall" => {
                let pending = self.pending.as_ref().ok_or(FAILED)?;
                let folder = pending.folder.clone();
                if pending.store_id.is_some() && !matches!(self.verified, Some(Verified::Store(_)))
                {
                    return Err(FAILED);
                }
                if pending.store_id.is_none() && Package::read(folder.clone())? != *pending {
                    return Err("Il manifest è cambiato. Seleziona di nuovo la cartella.");
                }
                self.busy = true;
                if let Some(download) = self.verified.take() {
                    std::thread::spawn(move || send(&proxy, Event::Verified(download.commit())));
                } else {
                    send(&proxy, Event::Verified(true))
                }
                Ok(())
            }
            "addonsEnable" | "addonsDisable" | "addonsRemove" => {
                if !self.items.iter().any(|e| e.id == value) {
                    return Err(FAILED);
                }
                self.close();
                self.busy = true;
                let action = if op == "addonsRemove" {
                    Change::Remove
                } else {
                    Change::Enable(op == "addonsEnable")
                };
                host::change(self.control(win)?, value.into(), action, move |ok| {
                    send(&proxy, Event::Changed(ok))
                })
                .map_err(|_| FAILED)
            }
            "addonsOpen" => self.page(win, value),
            "addonsTestPopup" if diagnostic => {
                #[cfg(debug_assertions)]
                if self.probe {
                    self.event(win, ui, Event::Inspect);
                    return Ok(());
                }
                let p = self.proxy.clone();
                self.popup.as_ref().ok_or(FAILED)?.evaluate_script_with_callback(
                    "document.title==='Aegis QA' && document.body.dataset.tested===chrome.runtime.id && !!chrome.storage.local",
                    move|s|{let _=p.send_event(Msg::Command(json!(["addonsVerified",0,s]).to_string()));}).map_err(|_|FAILED)
            }
            "addonsVerified" if diagnostic => {
                let _ = ui.evaluate_script(if value == "true" {
                    "localExtensions.popupOK=true"
                } else {
                    "localExtensions.popupOK=false"
                });
                Ok(())
            }
            _ => Err(FAILED),
        }
    }
    pub fn event(&mut self, win: &Window, ui: &WebView, event: Event) {
        if let Err(error) = self.complete(win, ui, event) {
            self.busy = false;
            self.publish(ui, error)
        }
    }
    fn complete(&mut self, win: &Window, ui: &WebView, event: Event) -> Reply<()> {
        match event {
            // During the hand-off from the initial blank document WebView2 can
            // signal LostFocus. Only the extension's loaded document owns blur.
            Event::Ready(token, measure) => {
                if token == self.serial
                    && let Some(view) = self.popup.as_ref()
                {
                    let p = self.proxy.clone();
                    host::on_blur(view, move || send(&p, Event::Blur(token)))
                        .map_err(|_| FAILED)?;
                    if let Some(right) = measure {
                        let p = self.proxy.clone();
                        std::thread::spawn(move || {
                            // Give asynchronously rendered popups a second pass after layout.
                            for ms in [140, 650, 1050] {
                                std::thread::sleep(std::time::Duration::from_millis(ms));
                                send(&p, Event::Measure(token, right));
                            }
                        });
                    }
                }
            }
            Event::Measure(token, right) => {
                if token == self.serial
                    && let Some(view) = self.popup.as_ref()
                {
                    let p = self.proxy.clone();
                    // Only accept two bounded dimensions. Never send text, form
                    // values or an extension's script to the trusted UI.
                    let _=view.evaluate_script_with_callback(
                        r#"(()=>{const b=document.body,d=document.documentElement;
                        if(!b)return null;
                        const w=Math.max(b.offsetWidth,b.scrollWidth,d.offsetWidth<innerWidth?d.offsetWidth:0);
                        const h=Math.max(b.offsetHeight,b.scrollHeight,d.offsetHeight<innerHeight?d.offsetHeight:0);
                        return [w,h]})()"#,
                        move|raw|{
                            if raw.len()<32 && let Ok([w,h])=serde_json::from_str::<[u32;2]>(&raw)
                            && w>=120 && h>=60 {send(&p,Event::Size(token,right,w,h))}
                        });
                }
            }
            Event::Size(token, right, w, h) => {
                if token == self.serial
                    && let Some(view) = self.popup.as_ref()
                {
                    let size = win.inner_size().to_logical::<f64>(win.scale_factor());
                    let width = f64::from(w.clamp(200, 800)).min((size.width - 16.).max(1.));
                    let height = f64::from(h.clamp(120, 600)).min((size.height - 96.).max(1.));
                    let x = (f64::from(right) - width)
                        .max(8.)
                        .min((size.width - width - 8.).max(8.));
                    let _ = view.set_bounds(Rect {
                        position: LogicalPosition::new(x, 88.).into(),
                        size: LogicalSize::new(width, height).into(),
                    });
                }
            }
            Event::Blur(token) => self.close_if(token),
            Event::Downloaded(result) => {
                let (archive, package) = result?;
                self.verified = Some(archive);
                self.complete(win, ui, Event::Picked(Some(Ok(package))))?;
            }
            Event::Verified(valid) => {
                if !valid {
                    self.pending = None;
                    return Err("Verifica dei file non riuscita. Installazione annullata.");
                }
                let folder = self.pending.as_ref().ok_or(FAILED)?.folder.clone();
                self.close();
                let proxy = self.proxy.clone();
                host::install(self.control(win)?, &folder, move |r| {
                    send(&proxy, Event::Installed(r.map_err(|_| FAILED)))
                })
                .map_err(|_| FAILED)?;
            }
            Event::Picked(picked) => {
                self.busy = false;
                if let Some(result) = picked {
                    let package = result?;
                    let official = matches!(self.verified, Some(Verified::Github(_)));
                    if let Some(id) = &package.key_id
                        && let Some(previous) = self.metadata.get(id)
                    {
                        if package.store_id.is_some() && previous.store_id.is_some() {
                            if version(&package.version)? < version(&previous.version)? {
                                self.verified = None;
                                return Err("È già installata una versione più recente.");
                            }
                            if package.version == previous.version {
                                self.verified = None;
                                return Err("Questa estensione è già aggiornata.");
                            }
                        } else if previous.store_id.is_some() || package.store_id.is_some() {
                            self.verified = None;
                            return Err(
                                "Esiste già un’estensione con questa identità e un’altra origine. Controlla i dettagli prima di sostituirla.",
                            );
                        }
                    }
                    if !official && package.folder == crate::bitwarden::folder(&self.root) {
                        return Err(
                            "Scegli Bitwarden per Chrome nel gestore per verificare il pacchetto.",
                        );
                    }
                    let _ = ui.evaluate_script(&format!(
                        "localExtensions.review({},{official})",
                        json!(package)
                    ));
                    self.pending = Some(package);
                } else {
                    self.publish(ui, "")
                }
            }
            Event::Installed(result) => {
                let package = self.pending.take().ok_or(FAILED)?;
                let ext = result?;
                if package.store_id.as_ref().is_some_and(|id| id != &ext.id) {
                    if id_ok(&ext.id) && !self.metadata.contains_key(&ext.id) {
                        let _ = host::change(self.control(win)?, ext.id, Change::Remove, |_| {});
                    }
                    return Err(
                        "WebView2 ha assegnato un’identità diversa. Installazione non confermata.",
                    );
                }
                if !id_ok(&ext.id) {
                    return Err(FAILED);
                }
                self.metadata.insert(ext.id, package);
                self.list(win)?;
            }
            Event::Changed(success) => {
                if !success {
                    return Err(FAILED);
                }
                self.list(win)?;
            }
            Event::Listed(result) => {
                self.busy = false;
                self.page_created();
                // The runtime also reports Edge's PDF viewer and clipboard. Never
                // offer to disable/remove them or count them as a user installation.
                self.items = result?
                    .into_iter()
                    .filter(|e| self.metadata.contains_key(&e.id))
                    .collect();
                self.active = self.items.iter().any(|e| e.enabled);
                self.metadata
                    .retain(|id, _| self.items.iter().any(|e| &e.id == id));
                let file = self.root.join("addons-v1.json");
                let temp = self
                    .root
                    .join(format!("addons-v1-{}.tmp", std::process::id()));
                let flag = self.root.join("addons-active");
                if self.active {
                    fs::write(&flag, []).map_err(|_| FAILED)?
                } else if flag.exists() {
                    fs::remove_file(flag).map_err(|_| FAILED)?
                }
                fs::write(&temp, json!(self.metadata).to_string())
                    .and_then(|_| fs::rename(temp, file))
                    .map_err(|_| "Impossibile salvare i dettagli delle estensioni.")?;
                self.publish(ui, "");
            }
            #[cfg(debug_assertions)]
            Event::Inspect => {
                let popup = self
                    .popup
                    .as_ref()
                    .ok_or("Pannello di prova chiuso prima del controllo")?;
                let onboarding_allowed = self.check;
                popup.evaluate_script_with_callback(
                    "({extension:location.protocol==='chrome-extension:',title:document.title==='Bitwarden',welcome:/Bitwarden/i.test(document.body?.innerText),login:/Accedi|Log in/i.test(document.body?.innerText),onboarding:/Salta|Skip/i.test(document.body?.innerText)&&/predefinito|default password manager/i.test(document.body?.innerText),runtime:!!chrome.runtime?.id,storage:!!chrome.storage})",
                    move|s|{
                        let data=serde_json::from_str::<serde_json::Value>(&s).unwrap_or_default();
                        let mut errors:Vec<_>=["extension","title","welcome","runtime","storage"].into_iter().filter(|key|data[*key]!=true).collect();
                        if data["login"]!=true && !(onboarding_allowed && data["onboarding"]==true) {errors.push("login");}
                        crate::qa::finish(&json!({"checks":6,"errors":errors,"bitwarden":data}).to_string())
                    }).map_err(|_|FAILED)?;
            }
        }
        Ok(())
    }
}

fn fixture(dir: &std::path::Path) -> Reply<()> {
    fs::create_dir(dir).map_err(|_| FAILED)?;
    for (name, content) in [
        (
            "manifest.json",
            r#"{"manifest_version":3,"name":"Aegis QA","version":"1.0","permissions":["storage"],"action":{"default_popup":"popup.html"},"options_page":"popup.html","side_panel":{"default_path":"popup.html"},"content_scripts":[{"matches":["https://example.org/*"],"js":["page.js"]}]}"#,
        ),
        (
            "page.js",
            "document.documentElement.dataset.aegisFixture = chrome.runtime.id",
        ),
        (
            "popup.html",
            r#"<!doctype html><title>Aegis QA</title><body>Prova locale<script src="popup.js"></script>"#,
        ),
        (
            "popup.js",
            "chrome.storage.local.set({qa:chrome.runtime.id}).then(()=>chrome.storage.local.get('qa')).then(r=>document.body.dataset.tested=r.qa)",
        ),
    ] {
        fs::write(dir.join(name), content).map_err(|_| FAILED)?
    }
    Ok(())
}
