use super::Msg;
use tao::event_loop::EventLoopProxy;
use wry::WebView;

pub fn asset(path: &str) -> &'static [u8] {
    match path {
        "/lang/translator-worker.js" => include_bytes!("../lang/translator-worker.js"),
        "/lang/bergamot-translator-worker.js" => {
            include_bytes!("../lang/bergamot-translator-worker.js")
        }
        "/lang/bergamot-translator-worker.wasm" => {
            include_bytes!("../lang/bergamot-translator-worker.wasm")
        }
        "/lang/model.bin" => include_bytes!("../lang/model.bin"),
        "/lang/vocab.bin" => include_bytes!("../lang/vocab.bin"),
        "/lang/lex.bin" => include_bytes!("../lang/lex.bin"),
        _ => &[],
    }
}
fn valid_blocks(raw: &str) -> Vec<String> {
    if raw.len() > 4_500_000 {
        return Vec::new();
    }
    serde_json::from_str::<Vec<String>>(raw)
        .ok()
        .filter(|v| v.len() <= 18500 && v.iter().all(|s| s.len() <= 6000))
        .unwrap_or_default()
}
pub fn extract(view: &WebView, proxy: EventLoopProxy<Msg>, id: u64, job: u64) {
    let script = include_str!("page_text.js").replace("__JOB__", &job.to_string());
    let feedback = proxy.clone();
    if view
        .evaluate_script_with_callback(&script, move |s| {
            let _ = feedback.send_event(Msg::Segments(id, job, valid_blocks(&s)));
        })
        .is_err()
    {
        let _ = proxy.send_event(Msg::Segments(id, job, Vec::new()));
    }
}
pub fn write(view: &WebView, value: &str) {
    if value.len() > 250_000 {
        return;
    }
    if let Ok((job, index, text)) = serde_json::from_str::<(u64, u32, Vec<String>)>(value) {
        if text.len() > 12 || index > 18500 {
            return;
        }
        let _ = view.evaluate_script(&format!(
            "window.__aegisPage?.({job},{index},{})",
            serde_json::json!(text)
        ));
    }
}
pub fn detect(view: &WebView, proxy: EventLoopProxy<Msg>, id: u64) {
    let _ = view.evaluate_script_with_callback(
        "document.documentElement.lang.slice(0,12).toLowerCase().split('-')[0]",
        move |s| {
            if let Some(code) = serde_json::from_str::<String>(&s)
                .ok()
                .filter(|s| s.len() <= 8 && s.bytes().all(|b| b.is_ascii_lowercase()))
            {
                let _ =
                    proxy.send_event(Msg::PageUpdate(id, format!("update({id},'lang','{code}')")));
            }
        },
    );
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn fixed_assets_only() {
        assert!(asset("/lang/../Cargo.toml").is_empty());
        assert!(asset("/lang/unknown").is_empty());
        assert_eq!(asset("/lang/model.bin").len(), 31561787);
    }
    #[test]
    fn accepts_only_bounded_strings() {
        assert_eq!(valid_blocks(r#"["a","b"]"#), vec!["a", "b"]);
        assert!(valid_blocks(r#"["text",42]"#).is_empty());
        assert!(valid_blocks(&serde_json::json!(["x".repeat(6001)]).to_string()).is_empty());
    }
}
