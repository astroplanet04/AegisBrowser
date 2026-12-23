use super::Msg;
use qrcodegen::{QrCode, QrCodeEcc};
use serde_json::{Value, json};
use tao::event_loop::EventLoopProxy;
use wry::WebView;
fn matrix(url: &str) -> Value {
    if url.len() > 2900 || !super::allowed(url) {
        return Value::Null;
    }
    let Ok(code) = QrCode::encode_text(url, QrCodeEcc::Medium) else {
        return Value::Null;
    };
    json!(
        (0..code.size())
            .map(|y| (0..code.size())
                .map(|x| if code.get_module(x, y) { '1' } else { '0' })
                .collect::<String>())
            .collect::<Vec<_>>()
    )
}
pub fn run(view: &WebView, id: u64, proxy: EventLoopProxy<Msg>, value: &str) {
    let Ok((request, command, arg)) = serde_json::from_str::<(u64, String, u32)>(value) else {
        return;
    };
    match command.as_str() {
        "qr" => {
            let data = view
                .url()
                .ok()
                .map_or(Value::Null, |url| matrix(url.as_str()));
            let _ = proxy.send_event(Msg::PageUpdate(
                id,
                format!("utilityResult({id},{request},{data})"),
            ));
            return;
        }
        "outline" | "stats" | "mute" => {}
        "heading" if arg < 160 => {}
        "speed" if [50, 75, 100, 125, 150, 175, 200, 250, 300].contains(&arg) => {}
        _ => return,
    }
    let script = include_str!("page_tools.js")
        .replace("__COMMAND__", &json!(command).to_string())
        .replace("__VALUE__", &arg.to_string());
    let _ = view.evaluate_script_with_callback(&script, move |raw| {
        let safe = if raw.len() <= 150000 {
            serde_json::from_str::<Value>(&raw).unwrap_or_default()
        } else {
            Value::Null
        };
        let _ = proxy.send_event(Msg::PageUpdate(
            id,
            format!("utilityResult({id},{request},{safe})"),
        ));
    });
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn qr_only_https() {
        assert!(matrix("file:///C:/test").is_null());
        let m = matrix("https://example.org/");
        let rows = m.as_array().unwrap();
        assert!(rows.len() >= 21);
        assert!(rows.iter().all(|r| r.as_str().unwrap().len() == rows.len()));
        assert!(rows[0].as_str().unwrap().starts_with("1111111"));
    }
}
