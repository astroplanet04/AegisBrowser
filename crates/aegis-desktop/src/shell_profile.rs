//! Host the toolbar in the same WebView2 process group as the pages. A named
//! profile keeps user extensions, their storage and their scripts out of it.
use crate::{Msg, shell_origin};
use std::path::{Path, PathBuf};
use tao::{event_loop::EventLoopProxy, window::Window};
use wry::{NewWindowResponse, WebContext, WebView, WebViewBuilder, WebViewBuilderExtWindows};

pub const PROFILE: &str = "AegisShell";
const MARKER: &str = "shell-shared-v1";

pub fn context(root: &Path, shared: bool) -> WebContext {
    WebContext::new(Some(if shared {
        root.join("PagesWithExtensions")
    } else {
        root.to_owned()
    }))
}

pub fn builder(ctx: &mut WebContext, shared: bool) -> WebViewBuilder<'_> {
    let b = crate::engine::builder(ctx);
    if shared {
        b.with_profile_name(PROFILE)
    } else {
        b
    }
}

// Only run on a change of profile. The source has no command handler, no
// third-party extensions, and can open only the built-in settings reader.
// The transfer never touches login state or the web/extension storage.
pub struct Transfer {
    marker: PathBuf,
    shared: bool,
    source: Option<WebView>,
    data: Option<String>,
    ready: bool,
    sent: bool,
}

/// Aggancia una vista figlia alla finestra.
pub fn attach(
    view: wry::WebViewBuilder<'_>,
    win: &tao::window::Window,
) -> wry::Result<wry::WebView> {
    view.build_as_child(win)
}

pub const START: &str = r#"<!doctype html><meta charset=utf-8><title>Aegis</title>
<body style="font:15px system-ui;padding:24px;color-scheme:light dark">
<p>Aggiornamento delle impostazioni di Aegis…</p>
<script>
function report(state){window.ipc.postMessage(JSON.stringify(["profile",0,state]))}
function restore(entries) {
  try {
    for (const k of Object.keys(localStorage)) if(k.startsWith('aegis.')) localStorage.removeItem(k)
    for(const [k,v] of entries) localStorage.setItem(k,v)
    if(!entries.every(([k,v])=>localStorage.getItem(k)===v)) throw Error()
    report("saved")
  } catch { failed() }
}
function failed(){document.querySelector('p').textContent="Impossibile trasferire le impostazioni. Il profilo originale è intatto. Chiudi Aegis e riprova."}
const timer=setTimeout(failed,15000)
report("ready")
</script>"#;

const READ: &str = r#"<!doctype html><meta charset=utf-8>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'">
<script>
const pairs=Object.keys(localStorage).filter(k=>k.startsWith('aegis.')).map(k=>[k,localStorage.getItem(k)])
window.ipc.postMessage(JSON.stringify(pairs))
</script>"#;

fn checked_data(raw: &str) -> Option<String> {
    let entries: Vec<(String, String)> = serde_json::from_str(raw).ok()?;
    if entries.iter().any(|(k, _)| !k.starts_with("aegis.")) {
        return None;
    }
    serde_json::to_string(&entries).ok()
}

impl Transfer {
    pub fn start(
        root: &Path,
        shared: bool,
        win: &Window,
        proxy: EventLoopProxy<Msg>,
        test: bool,
    ) -> wry::Result<Option<Self>> {
        let marker = root.join(MARKER);
        let prior = marker.is_file();
        if prior == shared {
            return Ok(None);
        }
        let mut ctx = context(root, prior);
        let source = builder(&mut ctx, prior)
            .with_visible(false)
            .with_focused(false)
            .with_custom_protocol("aegis".into(), move |_, _| {
                let page = if test {
                    READ.replace("const pairs=", r#"localStorage.setItem("aegis.qaProfile",JSON.stringify("È sicuro </scr"+"ipt> ✓"));localStorage.setItem("not-aegis","excluded");const pairs="#)
                } else { READ.to_owned() };
                let mut r = wry::http::Response::new(std::borrow::Cow::Owned(page.into_bytes()));
                r.headers_mut().insert(
                    "content-type",
                    wry::http::HeaderValue::from_static("text/html; charset=utf-8"),
                );
                r.headers_mut().insert(
                    "cache-control",
                    wry::http::HeaderValue::from_static("no-store"),
                );
                r
            })
            .with_new_window_req_handler(|_, _| NewWindowResponse::Deny)
            .with_navigation_handler(|s| shell_origin(&s))
            .with_ipc_handler(move |req| {
                if shell_origin(&req.uri().to_string())
                    && let Some(entries) = checked_data(req.body())
                {
                    let _ = proxy.send_event(Msg::Preferences(entries));
                }
            })
            .with_url("aegis://localhost/")
            .build_as_child(win)?;
        Ok(Some(Self {
            marker,
            shared,
            source: Some(source),
            data: None,
            ready: false,
            sent: false,
        }))
    }

    pub fn read(&mut self, data: String, ui: &WebView) {
        if self.source.take().is_some() {
            self.data = Some(data);
            self.write(ui);
        }
    }
    fn write(&mut self, ui: &WebView) {
        if self.ready
            && let Some(data) = self.data.take()
        {
            self.sent = ui.evaluate_script(&format!("restore({data})")).is_ok();
        }
    }
    pub fn message(&mut self, state: &str, ui: &WebView) -> bool {
        match state {
            "ready" => {
                self.ready = true;
                self.write(ui);
            }
            "saved" if self.sent => {
                let committed = if self.shared {
                    std::fs::write(&self.marker, [])
                } else {
                    std::fs::remove_file(&self.marker)
                };
                if committed.is_ok() {
                    return true;
                }
                let _ = ui.evaluate_script("failed()");
            }
            _ => {}
        }
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_toolbar_preferences_are_transferred() {
        assert!(checked_data(r#"[["aegis.saved","[]"],["aegis.theme","dark"]]"#).is_some());
        assert!(checked_data(r#"[["other","1"]]"#).is_none());
        assert!(checked_data("not JSON").is_none());
        assert!(checked_data(r#"[["aegis.saved",{}]]"#).is_none());
    }
}
