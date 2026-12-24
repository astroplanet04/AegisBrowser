//! Liste di blocco nel formato dei "content blocker" di WebKit.
use crate::blocker::Plain;
use serde_json::{Value, json};

/// WebKit rifiuta le liste oltre 150.000 regole.
const LIMIT: usize = 149_000;

/// Il dominio stesso e i suoi sottodomini, con qualsiasi schema.
fn filter(domain: &str) -> Option<String> {
    let safe = !domain.is_empty()
        && domain
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-' | b'_'));
    safe.then(|| {
        format!(
            "^[^:]+:(//)?([^/?#]*\\.)?{}[:/]",
            domain.replace('.', "\\.")
        )
    })
}

fn rule(domain: &str, action: &str) -> Option<Value> {
    Some(json!({
        "trigger": {"url-filter": filter(domain)?, "load-type": ["third-party"]},
        "action": {"type": action},
    }))
}

/// L'ordine conta: le eccezioni delle liste estese annullano solo le regole che
/// le precedono, quindi la lista interna viene dopo.
pub fn encode(plain: &Plain) -> String {
    let mut out: Vec<Value> = Vec::new();
    let reserved = plain.builtin.len() + plain.off_sites.len() + plain.exceptions.len();
    let room = LIMIT.saturating_sub(reserved);
    out.extend(
        plain
            .listed
            .iter()
            .filter_map(|d| rule(d, "block"))
            .take(room),
    );
    out.extend(
        plain
            .exceptions
            .iter()
            .filter_map(|d| rule(d, "ignore-previous-rules")),
    );
    out.extend(plain.builtin.iter().filter_map(|d| rule(d, "block")));
    for site in plain.off_sites.iter().filter(|s| filter(s).is_some()) {
        out.push(json!({
            "trigger": {"url-filter": ".*", "if-domain": [format!("*{site}")]},
            "action": {"type": "ignore-previous-rules"},
        }));
    }
    Value::Array(out).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_the_order_and_skips_unsafe_names() {
        let plain = Plain {
            listed: vec!["ads.test".into(), "a(b.test".into()],
            exceptions: vec!["ok.ads.test".into()],
            builtin: vec!["track.test".into()],
            off_sites: vec!["news.test".into()],
        };
        let rules: Vec<Value> = serde_json::from_str(&encode(&plain)).unwrap();
        let actions: Vec<_> = rules
            .iter()
            .map(|r| r["action"]["type"].as_str().unwrap())
            .collect();
        assert_eq!(
            actions,
            [
                "block",
                "ignore-previous-rules",
                "block",
                "ignore-previous-rules"
            ]
        );
        assert_eq!(
            rules[0]["trigger"]["url-filter"],
            "^[^:]+:(//)?([^/?#]*\\.)?ads\\.test[:/]"
        );
        assert_eq!(rules[3]["trigger"]["if-domain"][0], "*news.test");
    }
}
