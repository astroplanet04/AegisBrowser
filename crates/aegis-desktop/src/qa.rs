//! Diagnostica WebView2 per gli script in `installer/`. Solo con la feature `qa`.
use crate::{
    Msg, addons, app::App, commands::Op, extensions, imports, runtime, shell_profile, translation,
};
use std::{
    io,
    path::{Path, PathBuf},
    time::Instant,
};
use wry::WebView;

#[derive(Default)]
pub struct Qa {
    pub active: bool,
    online: bool,
    tools: bool,
    import: bool,
    reader: bool,
    addons: bool,
    shared: bool,
    reverse: bool,
    site: Option<&'static str>,
}

fn flag(name: &str) -> bool {
    std::env::args().any(|a| a == name)
}

fn passed(value: &str) -> bool {
    serde_json::from_str::<serde_json::Value>(value).is_ok_and(|report| {
        report["errors"].as_array().is_some_and(Vec::is_empty)
            && (report["checks"].as_u64().is_some_and(|count| count > 0)
                || (report["online"] == true
                    && report["popup"] == true
                    && report["history"] == true
                    && report["reopened"] == true))
    })
}

pub fn finish(value: &str) -> ! {
    let path = std::env::temp_dir().join(format!("AegisQA-{}.json", std::process::id()));
    let ok = std::fs::write(path, value).is_ok() && passed(value);
    std::process::exit(if ok { 0 } else { 1 })
}

fn check_reader(ui: &WebView) {
    let js = include_str!("check_reader.js")
        .replace(
            "__APPLY__",
            &crate::reader::script("[0,3,3,3,4,2,1]").unwrap(),
        )
        .replace("__RESET__", &crate::reader::script("off").unwrap());
    if ui
        .evaluate_script_with_callback(&js, |s| finish(&s))
        .is_err()
    {
        finish(r#"{"errors":["Diagnostica lettura non disponibile"]}"#)
    }
}

impl Qa {
    pub fn new() -> Self {
        let mut qa = Self {
            online: flag("--check-web"),
            tools: flag("--check-translate"),
            import: flag("--check-import"),
            reader: flag("--check-reader"),
            addons: flag("--check-extensions"),
            ..Self::default()
        };
        qa.active =
            qa.online || qa.tools || qa.import || qa.reader || qa.addons || flag("--check-shell");
        qa.shared = qa.active && flag("--shared");
        qa.reverse = qa.active && flag("--reverse");
        if cfg!(debug_assertions) && qa.active && !qa.online {
            qa.site = [
                "www.google.com",
                "www.youtube.com",
                "example.org",
                "it.wikipedia.org",
                "github.com",
                "chromewebstore.google.com",
            ]
            .into_iter()
            .find(|host| flag(&format!("--site={host}")));
        }
        qa
    }
    pub fn online(&self) -> bool {
        self.online
    }
    pub fn extensions(&self) -> bool {
        self.addons
    }
    pub fn checks_panel(&self) -> bool {
        self.online || self.tools
    }
    pub fn profile_dir(&self) -> Option<PathBuf> {
        self.active.then(|| {
            let now = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map_or(0, |d| d.as_millis());
            std::env::temp_dir().join(format!("AegisQA-{}-{now}", std::process::id()))
        })
    }
    pub fn prepare(&self, dir: &Path) -> io::Result<()> {
        if self.shared {
            std::fs::create_dir_all(dir.join("PagesWithExtensions"))?;
            std::fs::write(dir.join("addons-active"), [])?;
        } else if self.reverse {
            std::fs::create_dir_all(dir.join("PagesWithExtensions"))?;
            std::fs::write(dir.join("shell-shared-v1"), [])?;
        }
        Ok(())
    }
    pub fn configure(&self, _manager: &mut addons::Manager) {
        #[cfg(debug_assertions)]
        if self.addons || matches!(self.site, Some("chromewebstore.google.com" | "example.org")) {
            _manager.probe = flag("--probe-package");
        }
    }
    pub fn timeout(&self, probe: bool) -> Option<u64> {
        if !self.active {
            None
        } else if self.site.is_some() {
            Some(if probe { 420 } else { 50 })
        } else if self.addons {
            Some(120)
        } else if self.tools {
            Some(45)
        } else {
            Some(18)
        }
    }
    pub fn check_deadline(&self, deadline: Instant) {
        if Instant::now() >= deadline {
            finish(r#"{"errors":["WebView2 diagnostic timeout"]}"#)
        }
    }

    fn ready(app: &mut App) {
        let qa = &app.qa;
        if qa.shared || qa.reverse {
            if !runtime::profile_name(&app.ui)
                .is_ok_and(|s| s.eq_ignore_ascii_case(shell_profile::PROFILE) == app.shared)
            {
                finish(r#"{"errors":["Wrong toolbar profile"]}"#)
            }
            app.script(r#"if(read('qaProfile','')!=='È sicuro </script> ✓'||localStorage.getItem('not-aegis')!==null)send('report',JSON.stringify({errors:['Preferences transfer']}))"#);
        }
        if qa.addons {
            #[cfg(debug_assertions)]
            if app.manager.probe {
                app.script("window.packageProbe=true");
            }
            app.script(include_str!("check_addons.js"));
            return;
        }
        if qa.reader {
            check_reader(&app.ui);
            return;
        }
        if let Some(host) = qa.site {
            match host {
                "example.org" => app.script("window.mediaQA=true"),
                "chromewebstore.google.com" => app.script(
                    "go('https://chromewebstore.google.com/detail/bitwarden-password-manage/' + bitwardenID + '?hl=it')",
                ),
                _ => {
                    let delay = if host == "www.youtube.com" {
                        26000
                    } else {
                        10000
                    };
                    app.script(&format!(
                        "go('https://{host}/');setTimeout(()=>send('siteProbe'),{delay})"
                    ));
                }
            }
            return;
        }
        app.script(if qa.import {
            include_str!("check_import.js")
        } else if qa.online || qa.tools {
            r#"go("https://example.org/")"#
        } else {
            include_str!("diagnostic.js")
        });
    }

    /// Restituisce `true` se il comando è stato gestito dalla diagnostica.
    pub fn command(app: &mut App, op: Op, id: u64, value: &str) -> bool {
        if !app.qa.active {
            return false;
        }
        match op {
            Op::Ready => Self::ready(app),
            Op::Report => finish(value),
            // Nei test non si apre mai il Chrome del computer.
            Op::ChromeStore => {}
            Op::FixturePage if app.qa.addons => {
                if let Some(view) = app.views.get(&id) {
                    let reply = app.proxy.clone();
                    let _ = view.evaluate_script_with_callback(
                        "document.documentElement?.dataset.aegisFixture||''",
                        move |s| {
                            let marker = serde_json::from_str::<String>(&s).unwrap_or_default();
                            let _ = reply.send_event(Msg::PageUpdate(
                                id,
                                format!("localExtensions.marker={}", serde_json::json!(marker)),
                            ));
                        },
                    );
                }
            }
            Op::VerifyTranslation if app.qa.tools && app.current == id => {
                Self::verify_translation(app, id, value)
            }
            Op::Extract if app.qa.tools => {
                if let (Some(view), Ok(job)) = (app.views.get(&id), value.parse::<u64>()) {
                    let _ = view.evaluate_script("window.__aegisBefore={parts:Array.from(document.querySelectorAll('p'),el=>[el,el.textContent]),links:Array.from(document.links,el=>[el,el.href])}");
                    translation::extract(view, app.proxy.clone(), id, job);
                }
            }
            Op::SiteProbe if app.qa.site.is_some() && app.current == id => {
                if let Some(view) = app.views.get(&id) {
                    let _ = view
                        .evaluate_script_with_callback(include_str!("site_probe.js"), |raw| {
                            finish(&raw)
                        });
                } else {
                    finish(r#"{"errors":["No page available"]}"#)
                }
            }
            Op::ProbeStyles if app.qa.online => {
                if let Some(view) = app.views.get(&id) {
                    let feedback = app.proxy.clone();
                    let _ = view.evaluate_script_with_callback(extensions::PROBE, move |result| {
                        let actual = serde_json::from_str::<u16>(&result).ok();
                        let _ = feedback.send_event(Msg::StyleCheck(id, actual));
                    });
                }
            }
            _ => return false,
        }
        true
    }

    fn verify_translation(app: &mut App, id: u64, value: &str) {
        let Some(view) = app.views.get(&id) else {
            return;
        };
        let step = value == "restored";
        let reply = app.proxy.clone();
        let _ = view.evaluate_script_with_callback(
            "(()=>{const {parts,links}=window.__aegisBefore; const text=parts[0][0].textContent;return [typeof window.__aegisReadPoint==='function',/dominio/i.test(text),parts.every(([el,v])=>el.isConnected&&el.textContent===v),/documentazione/i.test(text),links.every(([el,v])=>el.isConnected&&el.href===v),!!document[Symbol.for('aegis.reader.sheet.v1')]&&getComputedStyle(document.querySelector('p')).fontSize==='18px']})()",
            move |s| {
                let got = serde_json::from_str::<[bool; 6]>(&s).unwrap_or_default();
                if got != [true, !step, step, !step, true, !step] {
                    finish(&serde_json::json!({"errors":["Testo pagina inatteso"],"restored":step,"actual":got}).to_string());
                } else if step {
                    finish(r#"{"checks":9,"pins":true,"context":true,"translated":true,"restored":true,"reader":true,"errors":[]}"#);
                } else {
                    let _ = reply.send_event(Msg::PageUpdate(
                        id,
                        "restoreText(current());toggleReading(current());send('verifyTranslation','restored')".into(),
                    ));
                }
            },
        );
    }

    pub fn after_update(&self, ui: &WebView) {
        if self.online {
            let _ = ui.evaluate_script(include_str!("online_start.js"));
        }
        if self.tools {
            let _ = ui.evaluate_script("if(current().visited&&current().title==='Example Domain'&&!window.startedCheck){window.startedCheck=true;showAddons()}");
        }
    }

    pub fn panel(app: &mut App, token: u64, index: i32) -> bool {
        if app.qa.online {
            let active = app
                .views
                .get(&app.current)
                .and_then(|v| v.bounds().ok())
                .is_some();
            if index >= 0 && active {
                app.panel = None;
                app.script(&format!("panelResult({token},{index});"));
                app.script(include_str!("online.js"));
                return true;
            }
            finish(
                &serde_json::json!({
                    "errors": ["web panel selection"], "active": active, "index": index
                })
                .to_string(),
            )
        }
        if app.qa.tools {
            app.panel = None;
            app.script(&format!("panelResult({token},{index})"));
            if index < 0 {
                let _ = app
                    .proxy
                    .send_event(Msg::ContextPoint(app.current, 9700, 9600));
            } else {
                app.script(include_str!("check_translation.js"));
            }
            return true;
        }
        false
    }
    pub fn panel_failed(&self) {
        if self.online {
            finish(r#"{"errors":["WebView2 panel creation failed"]}"#);
        }
    }
    pub fn sources(&self) -> Option<Vec<imports::Source>> {
        if self.import {
            Some(imports::fixture())
        } else {
            self.active.then(Vec::new)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn online_report_requires_actual_reopen() {
        let mut report = serde_json::json!({
            "online": true, "popup": true, "history": true, "errors": []
        });
        assert!(!passed(&report.to_string()));
        report["reopened"] = true.into();
        assert!(passed(&report.to_string()));
        report["errors"] = serde_json::json!(["failed"]);
        assert!(!passed(&report.to_string()));
    }
}
