use super::Msg;
use base64::{Engine as _, engine::general_purpose::STANDARD};
pub fn engine(font: bool) -> String {
    let data = if font {
        STANDARD.encode(include_bytes!("../lang/OpenDyslexic-Regular.woff2"))
    } else {
        String::new()
    };
    include_str!("reader_style.js").replace("__READFONT__", &data)
}
use tao::event_loop::EventLoopProxy;
use wry::WebView;

// Send only numeric style choices to the document. No page content is returned.
pub(crate) fn script(raw: &str) -> Option<String> {
    let mut font = false;
    let options = if raw == "off" {
        "null".to_owned()
    } else {
        let values = serde_json::from_str::<[u8; 7]>(raw).ok()?;
        if values
            .into_iter()
            .zip([6, 7, 5, 5, 5, 4, 5])
            .any(|(i, len)| i >= len)
        {
            return None;
        }
        font = values[0] == 5;
        serde_json::to_string(&values).ok()?
    };
    Some(format!(
        "(()=>{{{}\nreturn applyReadingStyle({options})}})()",
        engine(font)
    ))
}
pub fn apply(view: &WebView, proxy: EventLoopProxy<Msg>, id: u64, raw: &str) {
    if let Some(script) = script(raw) {
        let _ = view.evaluate_script_with_callback(&script, move |result| {
            if result != "true" {
                let _ = proxy.send_event(Msg::PageUpdate(id, format!("readingFailed({id})")));
            }
        });
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn options_are_indices_only() {
        for invalid in [
            "null",
            "{}",
            "[]",
            "on",
            "[0,0,0,0,0,0,0,0]",
            "[0,0,0,0,0,4,1]",
            "[0,7,0,0,0,0,0]",
            "[6,0,0,0,0,0,0]",
            "[-1,0,0,0,0,0,0]",
            "[0,0,0,0,0,0,5]",
        ] {
            assert!(script(invalid).is_none());
        }
        assert!(script("off").is_some());
        assert!(script("[5,6,4,4,4,3,4]").unwrap().contains("d09GMk9UVE8A"));
        assert!(!script("[4,6,4,4,4,3,4]").unwrap().contains("d09GMk9UVE8A"));
    }
}
