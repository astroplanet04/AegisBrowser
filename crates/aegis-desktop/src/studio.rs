//! Comandi delle funzioni di interfaccia: margini, pannello laterale, anteprime,
//! lettura vocale, importazione, compilazione, statistiche e sincronizzazione.
use crate::{Msg, allowed, app::App, bookmarks, external, page, runtime, sync};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde_json::{Value, json};

/// Numero riservato alla vista del pannello laterale: non è mai una scheda.
pub const SIDE: u64 = 900_000_000;

const SPEAK: &str = include_str!("speak.js");

impl App {
    pub fn set_layout(&mut self, raw: &str) {
        if let Ok(layout) = serde_json::from_str::<page::Layout>(raw) {
            self.insets = layout.checked();
            self.layout();
        }
    }

    /// Apre (o mostra di nuovo) un sito nel pannello; con testo vuoto lo chiude.
    pub fn side(&mut self, value: &str) {
        if value == "hide" {
            if let Some((_, view)) = &self.side {
                let _ = view.set_visible(false);
            }
            return;
        }
        let Some(url) = external(value) else {
            self.side = None;
            return;
        };
        if self.side.as_ref().is_some_and(|(open, _)| *open == url) {
            self.layout();
            return;
        }
        self.side = None;
        match page::new_page(
            &mut self.ctx,
            &self.win,
            SIDE,
            &url,
            self.proxy.clone(),
            &self.blocker,
        ) {
            Ok(view) => {
                self.side = Some((url, view));
                self.layout();
            }
            Err(_) => self.script("studio.sideFailed()"),
        }
    }

    /// Anteprima della scheda visibile, per la scheda sotto il puntatore.
    pub fn thumbnail(&self, id: u64) {
        if let Some(view) = self.views.get(&id).filter(|_| self.current == id) {
            let reply = self.proxy.clone();
            let _ = runtime::capture(view, move |jpeg| {
                if jpeg.len() < 4 * 1024 * 1024 {
                    let data = format!("data:image/jpeg;base64,{}", STANDARD.encode(jpeg));
                    let _ = reply.send_event(Msg::Studio(format!(
                        "studio.thumbnail({id},{})",
                        json!(data)
                    )));
                }
            });
        }
    }

    /// Avvia o ferma la lettura vocale del testo principale.
    pub fn speak(&mut self, id: u64, value: &str) {
        if let Some(view) = self.views.get(&id) {
            let reply = self.proxy.clone();
            let script = SPEAK.replace("__STOP__", if value == "stop" { "true" } else { "false" });
            let _ = view.evaluate_script_with_callback(&script, move |result| {
                let _ = reply.send_event(Msg::Studio(format!(
                    "studio.speaking({id},{})",
                    result == "true"
                )));
            });
        }
    }

    pub fn autofill(&mut self, on: bool) {
        self.autofill = on;
        let side = self.side.iter().map(|(_, view)| view);
        for view in self.views.values().chain(side) {
            let _ = runtime::set_autofill(view, on);
        }
    }

    pub fn privacy_stats(&self, id: u64) {
        let url = self.views.get(&id).and_then(|v| v.url().ok());
        let here = url.map_or(0, |url| self.blocker.page_count(&url));
        let (total, top) = self.blocker.stats();
        self.script(&format!(
            "studio.stats({})",
            json!({"page": here, "total": total, "top": top})
        ));
    }

    /// Colore dichiarato dal sito, per tingere la barra.
    pub fn page_color(&self, id: u64) {
        if let Some(view) = self.views.get(&id) {
            let reply = self.proxy.clone();
            let _ = view.evaluate_script_with_callback(
                "document.querySelector('meta[name=\"theme-color\"]')?.content||''",
                move |result| {
                    let color: String = serde_json::from_str(&result).unwrap_or_default();
                    let color: String = color.chars().take(32).collect();
                    let _ = reply.send_event(Msg::Studio(format!(
                        "studio.pageColor({id},{})",
                        json!(color)
                    )));
                },
            );
        }
    }

    pub fn bookmark_sources(&mut self) {
        self.bookmark_sources = if self.qa.active {
            Vec::new()
        } else {
            bookmarks::discover()
        };
        self.script(&format!(
            "studio.sources({})",
            json!(&self.bookmark_sources)
        ));
    }

    pub fn import_bookmarks(&self, value: &str) {
        let source = value
            .parse::<usize>()
            .ok()
            .and_then(|i| self.bookmark_sources.get(i).cloned());
        let file = value == "file" && !self.qa.active;
        if source.is_none() && !file {
            return;
        }
        let reply = self.proxy.clone();
        std::thread::spawn(move || {
            let found = match source {
                Some(source) => Some(source.read()),
                None => bookmarks::pick(),
            };
            if let Some(found) = found {
                let _ = reply.send_event(Msg::Studio(format!("studio.imported({})", json!(found))));
            }
        });
    }

    fn sync_status(&self, failed: Option<String>) {
        self.script(&format!(
            "studio.syncStatus({})",
            json!({"url": sync::address(&self.dir), "error": failed})
        ));
    }

    pub fn sync_setup(&self, value: &str) {
        if value.is_empty() {
            sync::disable(&self.dir);
            self.sync_status(None);
            return;
        }
        if value == "status" {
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
            let _ = reply.send_event(Msg::Studio(format!("studio.syncStatus({status})")));
        });
    }

    pub fn sync_now(&self, value: &str) {
        let Ok(local) = serde_json::from_str::<Value>(value) else {
            return;
        };
        let (dir, reply) = (self.dir.clone(), self.proxy.clone());
        std::thread::spawn(move || {
            let result = match sync::sync(&dir, local) {
                Ok(data) => json!({"data": data}),
                Err(error) => json!({"error": error}),
            };
            let _ = reply.send_event(Msg::Studio(format!("studio.synced({result})")));
        });
    }
}
