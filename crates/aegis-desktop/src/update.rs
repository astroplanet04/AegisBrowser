//! Controllo di una versione nuova. Avvisa soltanto: non scarica e non esegue.
//! Di norma legge l'ultima release su GitHub. L'indirizzo si cambia con
//! `AEGIS_UPDATE_URL` in compilazione, oppure con un file `update-url.txt`
//! accanto al programma.
use serde_json::Value;
use std::{io::Read, time::Duration};

const RELEASES: &str = "https://api.github.com/repos/astroplanet04/AegisBrowser/releases/latest";

fn endpoint() -> Option<String> {
    let beside = std::env::current_exe()
        .ok()
        .and_then(|exe| std::fs::read_to_string(exe.with_file_name("update-url.txt")).ok());
    beside
        .or_else(|| {
            Some(
                option_env!("AEGIS_UPDATE_URL")
                    .unwrap_or(RELEASES)
                    .to_owned(),
            )
        })
        .map(|s| s.trim().to_owned())
        .filter(|s| crate::allowed(s))
}

fn version(raw: &str) -> Option<[u32; 3]> {
    let mut parts = raw.trim().trim_start_matches(['v', 'V']).split('.');
    let mut out = [0; 3];
    for slot in &mut out {
        *slot = parts.next()?.parse().ok()?;
    }
    parts.next().is_none().then_some(out)
}

/// Accetta `{"version","url"}` oppure la risposta delle release di GitHub.
fn newer(body: &str, current: &str) -> Option<Option<(String, String)>> {
    let data: Value = serde_json::from_str(body).ok()?;
    let found = data["version"].as_str().or(data["tag_name"].as_str())?;
    let url = data["url"].as_str();
    let url = data["html_url"]
        .as_str()
        .or(url)
        .filter(|s| crate::allowed(s))?;
    Some((version(found)? > version(current)?).then(|| (found.to_owned(), url.to_owned())))
}

fn fetch(url: &str) -> Option<String> {
    let client = reqwest::blocking::Client::builder()
        .https_only(true)
        .timeout(Duration::from_secs(10))
        .user_agent("AegisBrowser")
        .build()
        .ok()?;
    let response = client.get(url).send().ok()?.error_for_status().ok()?;
    let mut body = String::new();
    response.take(256 * 1024).read_to_string(&mut body).ok()?;
    Some(body)
}

/// Risultato per la barra: `{"state": "off" | "error" | "current" | "new", …}`.
pub fn check() -> Value {
    let Some(address) = endpoint() else {
        return serde_json::json!({"state": "off"});
    };
    match fetch(&address).and_then(|body| newer(&body, env!("CARGO_PKG_VERSION"))) {
        Some(Some((version, url))) => {
            serde_json::json!({"state": "new", "version": version, "url": url})
        }
        Some(None) => serde_json::json!({"state": "current"}),
        None => serde_json::json!({"state": "error"}),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_endpoint_is_valid() {
        assert!(crate::allowed(RELEASES));
    }

    #[test]
    fn compares_versions_from_both_formats() {
        let own = r#"{"version":"0.16.0","url":"https://example.org/a"}"#;
        assert!(newer(own, "0.15.0").unwrap().is_some());
        assert!(newer(own, "0.16.0").unwrap().is_none());
        let github = r#"{"tag_name":"v1.0.0","html_url":"https://example.org/r","url":"https://api.example.org/"}"#;
        assert_eq!(
            newer(github, "0.15.0").unwrap().unwrap().1,
            "https://example.org/r"
        );
        assert!(newer(r#"{"version":"9.0.0","url":"file:///x"}"#, "0.1.0").is_none());
        assert!(newer("no", "0.1.0").is_none());
    }
}
