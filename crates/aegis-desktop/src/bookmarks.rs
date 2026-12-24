//! Importazione dei preferiti: browser installati o file HTML esportato.
//! Password e cookie non vengono mai letti.
use serde::Serialize;
use serde_json::Value;
use std::{
    fs,
    path::{Path, PathBuf},
};

const LIMIT: u64 = 32 * 1024 * 1024;
const MOST: usize = 5000;

#[derive(Serialize, Debug, PartialEq)]
pub struct Bookmark {
    pub url: String,
    pub title: String,
    pub folder: String,
}

#[derive(Serialize, Clone)]
pub struct Source {
    pub label: String,
    #[serde(skip)]
    path: PathBuf,
}

fn push(out: &mut Vec<Bookmark>, url: &str, title: &str, folder: &str) {
    if out.len() >= MOST {
        return;
    }
    // Gli indirizzi non web (javascript:, file:, chrome:) vengono scartati.
    let Some(url) = crate::external(url) else {
        return;
    };
    out.push(Bookmark {
        url,
        title: title.trim().chars().take(200).collect(),
        folder: folder.trim().chars().take(60).collect(),
    });
}

fn walk(node: &Value, folder: &str, depth: u8, out: &mut Vec<Bookmark>) {
    if depth > 32 {
        return;
    }
    let name = node["name"]
        .as_str()
        .or(node["title"].as_str())
        .unwrap_or("");
    if let Some(url) = node["url"].as_str().or(node["uri"].as_str()) {
        push(out, url, name, folder);
    }
    if let Some(children) = node["children"].as_array() {
        // Le radici (barra, altri preferiti) non diventano cartelle.
        let inner = if depth == 0 || name.is_empty() {
            folder
        } else {
            name
        };
        for child in children {
            walk(child, inner, depth + 1, out);
        }
    }
}

fn chromium(text: &str) -> Vec<Bookmark> {
    let mut out = Vec::new();
    if let Ok(data) = serde_json::from_str::<Value>(text)
        && let Some(roots) = data["roots"].as_object()
    {
        for root in roots.values() {
            walk(root, "", 0, &mut out);
        }
    }
    out
}

/// Copia di sicurezza di Firefox: JSON compresso `mozLz40`.
fn firefox(data: &[u8]) -> Vec<Bookmark> {
    let mut out = Vec::new();
    let Some(body) = data.strip_prefix(b"mozLz40\0").filter(|b| b.len() >= 4) else {
        return out;
    };
    let size = u32::from_le_bytes([body[0], body[1], body[2], body[3]]) as usize;
    if size > LIMIT as usize * 2 {
        return out;
    }
    if let Ok(plain) = lz4_flex::block::decompress(&body[4..], size)
        && let Ok(tree) = serde_json::from_slice::<Value>(&plain)
        && let Some(roots) = tree["children"].as_array()
    {
        for root in roots {
            walk(root, "", 0, &mut out);
        }
    }
    out
}

fn unescape(text: &str) -> String {
    text.replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&amp;", "&")
}

/// Formato «Netscape» che tutti i browser sanno esportare.
pub fn html(text: &str) -> Vec<Bookmark> {
    let mut out = Vec::new();
    let mut folders: Vec<String> = Vec::new();
    let mut pending = String::new();
    let lower = text.to_ascii_lowercase();
    let mut at = 0;
    while let Some(found) = lower[at..].find('<') {
        let start = at + found;
        let Some(end) = lower[start..].find('>').map(|e| start + e) else {
            break;
        };
        let tag = &lower[start + 1..end];
        let content = || {
            let rest = &text[end + 1..];
            unescape(&rest[..rest.find('<').unwrap_or(rest.len())])
        };
        if tag.starts_with("h3") {
            // La barra dei preferiti stessa non diventa una cartella.
            pending = if tag.contains("personal_toolbar_folder") {
                String::new()
            } else {
                content()
            };
        } else if tag == "dl" {
            folders.push(std::mem::take(&mut pending));
        } else if tag == "/dl" {
            folders.pop();
        } else if tag.starts_with("a ")
            && let Some(href) = tag.find("href=\"")
        {
            let from = start + 1 + href + 6;
            if let Some(length) = text[from..end].find('"') {
                let folder = folders.iter().rev().find(|f| !f.is_empty());
                push(
                    &mut out,
                    &unescape(&text[from..from + length]),
                    &content(),
                    folder.map_or("", String::as_str),
                );
            }
        }
        at = end + 1;
    }
    out
}

fn profiles(base: &Path) -> impl Iterator<Item = PathBuf> {
    fs::read_dir(base)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.is_dir())
}

fn name(path: &Path) -> String {
    path.file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default()
}

pub fn discover() -> Vec<Source> {
    let mut found = Vec::new();
    let mut add = |label: String, path: PathBuf| {
        if path.is_file() {
            found.push(Source { label, path });
        }
    };
    let (chromium, opera, firefox) = places();
    for (browser, folder) in chromium {
        for profile in profiles(&folder) {
            add(
                format!("{browser} · {}", name(&profile)),
                profile.join("Bookmarks"),
            );
        }
    }
    for file in opera {
        add("Opera".into(), file);
    }
    for folder in firefox {
        for profile in profiles(&folder) {
            let latest = fs::read_dir(profile.join("bookmarkbackups"))
                .into_iter()
                .flatten()
                .flatten()
                .map(|e| e.path())
                .filter(|p| p.extension().is_some_and(|e| e == "jsonlz4"))
                .max();
            if let Some(latest) = latest {
                add(format!("Firefox · {}", name(&profile)), latest);
            }
        }
    }
    found
}

/// Cartelle Chromium, file di Opera e cartelle dei profili Firefox.
type Places = (Vec<(&'static str, PathBuf)>, Vec<PathBuf>, Vec<PathBuf>);

#[cfg(windows)]
fn places() -> Places {
    let mut out: Places = Default::default();
    if let Some(local) = std::env::var_os("LOCALAPPDATA").map(PathBuf::from) {
        for (browser, folder) in [
            ("Chrome", "Google\\Chrome\\User Data"),
            ("Edge", "Microsoft\\Edge\\User Data"),
            ("Brave", "BraveSoftware\\Brave-Browser\\User Data"),
            ("Vivaldi", "Vivaldi\\User Data"),
        ] {
            out.0.push((browser, local.join(folder)));
        }
    }
    if let Some(roaming) = std::env::var_os("APPDATA").map(PathBuf::from) {
        out.1
            .push(roaming.join("Opera Software\\Opera Stable\\Bookmarks"));
        out.2.push(roaming.join("Mozilla\\Firefox\\Profiles"));
    }
    out
}

#[cfg(not(windows))]
fn places() -> Places {
    let mut out: Places = Default::default();
    let Some(home) = std::env::var_os("HOME").map(PathBuf::from) else {
        return out;
    };
    let mac = cfg!(target_os = "macos");
    let base = home.join(if mac {
        "Library/Application Support"
    } else {
        ".config"
    });
    for (browser, on_mac, on_linux) in [
        ("Chrome", "Google/Chrome", "google-chrome"),
        ("Chromium", "Chromium", "chromium"),
        ("Edge", "Microsoft Edge", "microsoft-edge"),
        (
            "Brave",
            "BraveSoftware/Brave-Browser",
            "BraveSoftware/Brave-Browser",
        ),
        ("Vivaldi", "Vivaldi", "vivaldi"),
    ] {
        out.0
            .push((browser, base.join(if mac { on_mac } else { on_linux })));
    }
    let opera = if mac {
        "com.operasoftware.Opera"
    } else {
        "opera"
    };
    out.1.push(base.join(opera).join("Bookmarks"));
    if mac {
        out.2.push(base.join("Firefox/Profiles"));
    } else {
        out.2.push(home.join(".mozilla/firefox"));
        out.2
            .push(home.join("snap/firefox/common/.mozilla/firefox"));
    }
    out
}

fn bytes(path: &Path) -> Option<Vec<u8>> {
    let size = fs::metadata(path).ok()?.len();
    (size <= LIMIT).then(|| fs::read(path).ok()).flatten()
}

impl Source {
    pub fn read(&self) -> Vec<Bookmark> {
        let Some(data) = bytes(&self.path) else {
            return Vec::new();
        };
        if data.starts_with(b"mozLz40\0") {
            firefox(&data)
        } else {
            chromium(&String::from_utf8_lossy(&data))
        }
    }
}

/// Chiede un file esportato. `None` se la scelta viene annullata.
pub fn pick() -> Option<Vec<Bookmark>> {
    let path = rfd::FileDialog::new()
        .set_title("Scegli il file dei preferiti esportato")
        .add_filter("Preferiti HTML", &["html", "htm"])
        .pick_file()?;
    Some(bytes(&path).map_or_else(Vec::new, |d| html(&String::from_utf8_lossy(&d))))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_chromium_folders_and_skips_local_addresses() {
        let found = chromium(
            r#"{"roots":{"bookmark_bar":{"name":"Barra","children":[
                {"name":"A","url":"http://example.org/"},
                {"name":"Studio","children":[{"name":"B","url":"https://example.com/"}]},
                {"name":"X","url":"javascript:alert(1)"}]}}}"#,
        );
        assert_eq!(found.len(), 2);
        assert_eq!(found[0].url, "https://example.org/");
        assert_eq!(found[1].folder, "Studio");
    }

    #[test]
    fn reads_exported_html() {
        let found = html(
            "<DL><p><DT><H3>Scuola &amp; co</H3><DL><p>\
             <DT><A HREF=\"https://example.org/?a=1&amp;b=2\">Uno</A></DL><p>\
             <DT><A HREF=\"https://example.com/\">Due</A></DL>",
        );
        assert_eq!(found[0].folder, "Scuola & co");
        assert_eq!(found[0].url, "https://example.org/?a=1&b=2");
        assert_eq!(found[1].folder, "");
    }
}
