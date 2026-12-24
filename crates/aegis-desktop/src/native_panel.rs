use super::Msg;
use serde_json::Value;
use tao::{
    dpi::{LogicalPosition, LogicalSize},
    event_loop::EventLoopProxy,
    window::Window,
};
use wry::{NewWindowResponse, Rect, WebContext, WebView};

pub struct Panel {
    pub token: u64,
    pub addons: bool,
    pub keep: Vec<i32>,
    pub _view: WebView,
}
impl Panel {
    pub fn sync(&self, raw: &str) {
        if let Some(model) = serde_json::from_str::<Value>(raw)
            .ok()
            .filter(|v| v["token"].as_u64() == Some(self.token))
        {
            let _ = self
                ._view
                .evaluate_script(&format!("root.syncAddons({})", model["state"]));
        }
    }
}

fn panel_html(model: &mut Value, check: bool) -> Option<String> {
    // The full URL belongs to the tab, not to the temporary copy displayed in search.
    // Keep individual labels bounded even when a page has a very long query string.
    for row in model.get_mut("items")?.as_array_mut()? {
        for field in ["url", "text"] {
            let Some(Value::String(value)) = row.get_mut(field) else {
                continue;
            };
            if let Some((end, _)) = value.char_indices().nth(512) {
                value.truncate(end);
                value.push('…');
            }
        }
    }
    // Protect the enclosing HTML script element as well as the JS string literal.
    let json = model.to_string().replace('<', "\\u003c");
    let html = include_str!("floating.html")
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
        .replace("__CHECK__", if check { "true" } else { "false" })
        .replace("__DATA__", &json);
    // WebView2 loads this as a UTF-16 document with NavigateToString.
    (html.len() <= 1_000_000 || html.encode_utf16().nth(1_000_000).is_none()).then_some(html)
}

// A child above the page, sized to the menu. The document underneath stays live.
pub fn open(
    win: &Window,
    ctx: &mut WebContext,
    shared: bool,
    proxy: EventLoopProxy<Msg>,
    raw: &str,
    check: bool,
) -> Option<Panel> {
    let mut model: Value = serde_json::from_str(raw).ok()?;
    let token = model["token"].as_u64()?;
    let size = win.inner_size().to_logical::<f64>(win.scale_factor());
    let width = model["width"].as_f64()?.clamp(240., 390.).min(size.width);
    let addons = model["type"] == "addons";
    let keep: Vec<i32> = serde_json::from_value(model["keep"].clone()).unwrap_or_default();
    let memo = model["type"] == "utility" && model["extra"]["memo"].is_string();
    let page = model["type"] == "page";
    // L'anteprima non prende il focus e può stare ovunque sotto la barra delle schede.
    let preview = model["type"] == "preview";
    let requested = model["top"].as_f64()?;
    let top = if page { 88. } else { requested.clamp(38., 88.) };
    let height = model["height"]
        .as_f64()?
        .clamp(64., 450.)
        .min((size.height - top - 8.).max(1.));
    let top = if page {
        requested.min(size.height - height - 6.).max(88.)
    } else if preview {
        requested.min(size.height - height - 6.).max(38.)
    } else {
        top
    };
    let left = model["left"]
        .as_f64()?
        .max(0.)
        .min((size.width - width).max(0.));
    let bounds = Rect {
        position: LogicalPosition::new(left, top).into(),
        size: LogicalSize::new(width, height).into(),
    };
    let html = panel_html(&mut model, check)?;
    let view = crate::shell_profile::builder(ctx, shared)
        .with_bounds(bounds)
        .with_focused(!preview)
        .with_hotkeys_zoom(false)
        .with_html(html)
        .with_new_window_req_handler(|_, _| NewWindowResponse::Deny)
        .with_ipc_handler(move |req| {
            if let Ok(index) = req.body().parse::<i32>() {
                let _ = proxy.send_event(Msg::Panel(token, index));
            } else if memo {
                if let Ok((0, text)) = serde_json::from_str::<(i32, String)>(req.body())
                    && text.len() <= 20000
                {
                    let _ = proxy.send_event(Msg::Memo(token, text));
                }
            } else if check {
                let metrics = serde_json::from_str::<Value>(req.body()).unwrap_or_default();
                crate::qa::finish(
                    &serde_json::json!({
                        "errors": ["web panel layout"], "metrics": metrics
                    })
                    .to_string(),
                );
            }
        });
    let view = crate::shell_profile::attach(view, win).ok()?;
    if !preview {
        let _ = view.focus();
    }
    Some(Panel {
        token,
        addons,
        keep,
        _view: view,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn panel_escapes_titles_inside_script_elements() {
        let mut model = json!({"items":[{"text":"</script><em>Example</em>"}]});
        let html = panel_html(&mut model, false).unwrap_or_default();
        assert!(html.contains(r"\u003c/script>\u003cem>Example\u003c/em>"));
        assert!(!html.contains("</script><em>"));
    }

    #[test]
    fn long_labels_end_on_unicode_boundaries() {
        let mut model = json!({"items":[{"text":"湖".repeat(513),"url":"https://example.org/"}]});
        assert!(panel_html(&mut model, false).is_some());
        assert_eq!(model["items"][0]["text"], format!("{}…", "湖".repeat(512)));
        assert_eq!(model["items"][0]["url"], "https://example.org/");
    }

    #[test]
    fn panel_rejects_malformed_item_lists() {
        let mut model = json!({"items": "invalid"});
        assert!(panel_html(&mut model, false).is_none());
    }
}
