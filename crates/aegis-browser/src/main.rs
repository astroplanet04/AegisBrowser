#![forbid(unsafe_code)]
use aegis_browser::net;
use eframe::egui;
use scraper::{Html, Selector};
use std::sync::mpsc::{Receiver, channel};
type Rows = Vec<(String, String, Option<String>)>;
type Page = Result<(String, Rows), String>;
fn read(url: &str) -> Page {
    let (base, html) = net::fetch(url).map_err(|e| e.to_string())?;
    let doc = Html::parse_document(&html);
    let selector = Selector::parse("h1,h2,h3,p,pre,li,a[href]").map_err(|e| e.to_string())?;
    let mut rows = Vec::new();
    let mut left = 200000;
    for el in doc.select(&selector).take(1500) {
        let tag = el.value().name();
        let s = el.text().collect::<Vec<_>>().join(" ");
        let s = s.trim();
        if s.is_empty() {
            continue;
        }
        if s.len() > left {
            break;
        }
        left -= s.len();
        let link = el
            .value()
            .attr("href")
            .and_then(|v| base.join(v).ok())
            .and_then(|v| net::clean(v).ok())
            .map(String::from);
        rows.push((tag.to_owned(), s.to_owned(), link));
    }
    if rows.is_empty() {
        return Err("Nessun testo leggibile".into());
    }
    Ok((base.into(), rows))
}
#[derive(Default)]
struct Reader {
    address: String,
    history: Vec<String>,
    rows: Rows,
    status: String,
    pending: Option<Receiver<Page>>,
}
impl Reader {
    fn open(&mut self, mut url: String, ctx: egui::Context) {
        if self.pending.is_some() {
            return;
        }
        if !url.contains("://") {
            url = format!("https://{url}")
        }
        self.address = url.clone();
        self.rows.clear();
        self.status = "Caricamento…".into();
        let (tx, rx) = channel();
        self.pending = Some(rx);
        std::thread::spawn(move || {
            let _ = tx.send(read(&url));
            ctx.request_repaint();
        });
    }
}
impl eframe::App for Reader {
    fn update(&mut self, ctx: &egui::Context, _: &mut eframe::Frame) {
        if let Some(rx) = &self.pending {
            match rx.try_recv() {
                Ok(page) => {
                    self.pending = None;
                    match page {
                        Ok((url, rows)) => {
                            self.address = url.clone();
                            self.history.push(url);
                            self.rows = rows;
                            self.status.clear()
                        }
                        Err(e) => self.status = e,
                    }
                }
                Err(std::sync::mpsc::TryRecvError::Disconnected) => {
                    self.pending = None;
                    self.status = "Lettura interrotta".into()
                }
                _ => {}
            }
        }
        let mut next = None;
        egui::TopBottomPanel::top("bar").show(ctx, |ui| {
            ui.add_space(10.);
            ui.horizontal(|ui| {
                ui.heading("Aegis");
                ui.add_enabled_ui(self.pending.is_none(), |ui| {
                    if ui
                        .add_enabled(self.history.len() > 1, egui::Button::new("Indietro"))
                        .clicked()
                    {
                        self.history.pop();
                        next = self.history.pop();
                    }
                    let field = ui.add(
                        egui::TextEdit::singleline(&mut self.address)
                            .hint_text("example.org")
                            .desired_width((ui.available_width() - 80.).max(60.)),
                    );
                    if ui.button("Apri").clicked()
                        || field.lost_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter))
                    {
                        next = Some(self.address.trim().to_owned())
                    }
                });
            });
            ui.add_space(10.);
        });
        egui::CentralPanel::default().show(ctx, |ui| {
            ui.label("Lettura sperimentale  /  HTTPS  /  JavaScript disattivato");
            ui.separator();
            ui.label(&self.status);
            egui::ScrollArea::vertical()
                .id_salt(self.history.len())
                .show(ui, |ui| {
                    ui.set_max_width(840.);
                    for (tag, s, url) in &self.rows {
                        if let Some(url) = url {
                            if ui.link(s).on_hover_text(url).clicked() {
                                next = Some(url.clone())
                            }
                        } else if tag.starts_with('h') {
                            ui.heading(s);
                        } else {
                            ui.label(egui::RichText::new(s).size(17.));
                        }
                        ui.add_space(7.);
                    }
                });
        });
        if let Some(url) = next {
            self.open(url, ctx.clone())
        }
    }
}
fn main() -> eframe::Result {
    eframe::run_native(
        "AegisBrowser",
        Default::default(),
        Box::new(|_| {
            Ok(Box::new(Reader {
                status: "Inserisci un dominio per leggere una pagina.".into(),
                ..Default::default()
            }))
        }),
    )
}
