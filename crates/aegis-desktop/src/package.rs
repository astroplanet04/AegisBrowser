//! User-selected unpacked MV3 packages. Metadata is never interpreted as HTML or code.
use base64::{Engine, engine::general_purpose::STANDARD};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    fs,
    os::windows::fs::MetadataExt,
    path::{Path, PathBuf},
};
type Checked<T> = Result<T, &'static str>;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Package {
    pub folder: PathBuf,
    pub name: String,
    pub version: String,
    pub access: Vec<String>,
    pub popup: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub side: Option<String>,
    pub options: Option<String>,
    pub icon: Option<String>,
    pub keyed: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub store_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub key_id: Option<String>,
}

fn regular(path: &Path, dir: bool) -> bool {
    fs::symlink_metadata(path).is_ok_and(|m| {
        m.file_attributes() & 0x400 == 0 && if dir { m.is_dir() } else { m.is_file() }
    })
}

fn bounded(path: &Path, max: u64) -> Option<Vec<u8>> {
    use std::io::Read;
    if !regular(path, false) {
        return None;
    }
    let mut bytes = Vec::new();
    fs::File::open(path)
        .ok()?
        .take(max + 1)
        .read_to_end(&mut bytes)
        .ok()?;
    (bytes.len() as u64 <= max).then_some(bytes)
}

pub fn resource(s: &str) -> Option<&str> {
    let s = s.strip_prefix('/').unwrap_or(s);
    (!s.is_empty()
        && s.len() <= 512
        && s.split('/').all(|segment| {
            !segment.is_empty()
                && !segment.ends_with('.')
                && segment
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c))
        }))
    .then_some(s)
}

fn icon(dir: &Path, m: &Value) -> Option<String> {
    for obj in [&m["action"]["default_icon"], &m["icons"]] {
        for key in ["32", "38", "48", "24", "19", "16", "64", "128"] {
            let Some(name) = obj
                .as_str()
                .or_else(|| obj[key].as_str())
                .and_then(resource)
            else {
                continue;
            };
            let mut path = dir.to_owned();
            let mut parts = name.split('/').peekable();
            while let Some(part) = parts.next() {
                path.push(part);
                if parts.peek().is_some() && !regular(&path, true) {
                    return None;
                }
            }
            if let Some(data) = bounded(&path, 12288)
                && data.starts_with(b"\x89PNG\r\n\x1a\n")
                && data.len() > 24
                && data[16..24]
                    .as_chunks::<4>()
                    .0
                    .iter()
                    .all(|d| d[0..3] == [0, 0, 0] && (1..=192).contains(&d[3]))
            {
                return Some(format!("data:image/png;base64,{}", STANDARD.encode(data)));
            }
        }
    }
    None
}

fn label(s: &str) -> bool {
    !s.trim().is_empty()
        && s.len() <= 512
        && !s
            .chars()
            .any(|c| c.is_control() || matches!(c,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}'))
}

pub fn encode_id(bytes: &[u8]) -> String {
    bytes
        .iter()
        .flat_map(|b| [char::from(b'a' + (b >> 4)), char::from(b'a' + (b & 15))])
        .collect()
}
fn localized(dir: &Path, m: &Value, raw: &str) -> Option<String> {
    let key = raw.strip_prefix("__MSG_")?.strip_suffix("__")?;
    let root = dir.join("_locales");
    if !regular(&root, true) {
        return None;
    }
    for locale in ["it", m["default_locale"].as_str().unwrap_or("en"), "en"] {
        if locale.len() > 16
            || !locale
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_')
        {
            continue;
        }
        let folder = root.join(locale);
        if !regular(&folder, true) {
            continue;
        }
        let Some(bytes) = bounded(&folder.join("messages.json"), 2_097_152) else {
            continue;
        };
        if let Ok(messages) =
            serde_json::from_slice::<Value>(bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(&bytes))
            && let Some(s) = messages[key]["message"].as_str().filter(|s| label(s))
        {
            return Some(s.to_owned());
        }
    }
    None
}
impl Package {
    pub fn read(folder: PathBuf) -> Checked<Self> {
        if !folder.is_absolute()
            || folder.to_string_lossy().starts_with(r"\\")
            || !regular(&folder, true)
        {
            return Err("Scegli una cartella locale senza collegamenti.");
        }
        let bytes = bounded(&folder.join("manifest.json"), 1_048_576)
            .ok_or("Seleziona la cartella che contiene manifest.json (massimo 1 MB).")?;
        let m: Value =
            serde_json::from_slice(bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(&bytes))
                .map_err(|_| "Il file manifest.json non è valido.")?;
        if m["manifest_version"] != 3 {
            return Err("Aegis supporta le estensioni Manifest V3.");
        }
        let name = m["name"]
            .as_str()
            .filter(|s| label(s))
            .ok_or("Nome non valido.")?;
        let localized_name = localized(&folder, &m, name);
        let name = if let Some(local) = localized_name.as_deref() {
            local
        } else if name.starts_with("__MSG_") {
            m["action"]["default_title"]
                .as_str()
                .filter(|s| label(s))
                .unwrap_or(name)
        } else {
            name
        };
        let version = m["version"]
            .as_str()
            .filter(|s| {
                s.len() <= 32 && !s.is_empty() && s.bytes().all(|c| c.is_ascii_digit() || c == b'.')
            })
            .ok_or("Versione mancante o non valida.")?;
        let mut access = std::collections::BTreeSet::new();
        let bad = "L’elenco dei permessi è incompleto o troppo lungo.";
        let mut add = |value: &Value, group: &str| -> Checked<()> {
            if !value.is_null() {
                for item in value.as_array().ok_or(bad)? {
                    let text = item.as_str().filter(|s| label(s)).ok_or(bad)?;
                    access.insert(format!("{group} · {text}"));
                    if access.len() > 256 {
                        return Err(bad);
                    }
                }
            }
            Ok(())
        };
        add(&m["permissions"], "Permesso")?;
        add(&m["host_permissions"], "Siti")?;
        add(&m["optional_permissions"], "Facoltativo")?;
        add(&m["optional_host_permissions"], "Siti facoltativi")?;
        if let Some(scripts) = m["content_scripts"].as_array() {
            for script in scripts {
                add(&script["matches"], "Contenuti")?;
            }
        }
        if m.get("devtools_page").is_some()
            && m.get("action").is_none()
            && m.get("content_scripts").is_none()
        {
            return Err("WebView2 non supporta i pannelli DevTools di questa estensione.");
        }
        let page = |v: &Value| v.as_str().and_then(resource).map(str::to_owned);
        use sha2::{Digest, Sha256};
        let key_id = if let Some(value) = m.get("key") {
            let text = value
                .as_str()
                .ok_or("Chiave non valida.")?
                .split_whitespace()
                .collect::<String>();
            let key = STANDARD.decode(text).map_err(|_| "Chiave non valida.")?;
            Some(encode_id(&Sha256::digest(key)[..16]))
        } else {
            None
        };
        Ok(Self {
            key_id,
            store_id: None,
            name: name.into(),
            version: version.into(),
            access: access.into_iter().collect(),
            popup: page(&m["action"]["default_popup"]),
            side: page(&m["side_panel"]["default_path"]),
            options: page(&m["options_ui"]["page"]).or_else(|| page(&m["options_page"])),
            icon: icon(&folder, &m),
            folder,
            keyed: m.get("key").is_some(),
        })
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn internal_pages_only() {
        for value in [
            "//evil.org/p",
            "https://evil.org/",
            "data:bad",
            "a//b",
            "../s",
            "a/../s",
            r"a\s",
            "a%2fb",
            "x?y",
            "x#y",
            "..",
            "/",
        ] {
            assert!(resource(value).is_none(), "{value}")
        }
        assert_eq!(resource("/popup/index.html"), Some("popup/index.html"));
    }
    #[test]
    fn read_permissions() {
        let dir = std::env::temp_dir().join(format!("aegis-perm-{}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        let path = dir.join("manifest.json");
        for bad in [
            "{}",
            r#"{"manifest_version":2}"#,
            r#"{"manifest_version":3,"name":"Bad","version":"1","permissions":"storage"}"#,
        ] {
            fs::write(&path, bad).unwrap();
            assert!(Package::read(dir.clone()).is_err())
        }
        fs::write(&path,r#"{"manifest_version":3,"name":"Pass","version":"2.0","content_scripts":[{"matches":["https://example.org/*"]}],"permissions":["storage"],"host_permissions":["<all_urls>"],"action":{"default_popup":"popup.html"},"side_panel":{"default_path":"sidebar/panel.html"},"options_ui":{"page":"https://evil.org/"}}"#).unwrap();
        let package = Package::read(dir.clone()).unwrap();
        assert_eq!(package.access.len(), 3);
        assert!(package.options.is_none());
        assert_eq!(package.side.as_deref(), Some("sidebar/panel.html"));
        assert_eq!(package.popup.as_deref(), Some("popup.html"));
        fs::remove_file(path).unwrap();
        fs::remove_dir(dir).unwrap();
    }
}
