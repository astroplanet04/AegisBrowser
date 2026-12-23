//! Read-only snapshots. The toolbar receives opaque indices, never filesystem paths.
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    fs,
    io::Read,
    path::{Path, PathBuf},
    time::UNIX_EPOCH,
};

const LIMIT: usize = 32 * 1024 * 1024;
const INVALID: &str = "Salvataggio incompleto o formato non riconosciuto.";
const BUSY: &str = "Salvataggio non disponibile. Chiudi il browser di origine e aggiorna l’elenco.";

#[derive(Clone, Serialize)]
pub struct Source {
    browser: &'static str,
    profile: String,
    when: u64,
    label: &'static str,
    #[serde(skip)]
    path: PathBuf,
    #[serde(skip)]
    firefox: bool,
}
fn regular(path: &Path, dir: bool) -> bool {
    fs::symlink_metadata(path).is_ok_and(|m| {
        #[cfg(windows)]
        {
            use std::os::windows::fs::MetadataExt;
            if m.file_attributes() & 0x400 != 0 {
                return false;
            }
        }
        if dir { m.is_dir() } else { m.is_file() }
    })
}
fn children(p: &Path) -> impl Iterator<Item = PathBuf> {
    regular(p, true)
        .then(|| fs::read_dir(p).ok())
        .flatten()
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
}
fn leaf(p: &Path) -> &str {
    p.file_name().and_then(|s| s.to_str()).unwrap_or_default()
}
fn numeric(s: &str, prefix: &str) -> bool {
    s.strip_prefix(prefix)
        .is_some_and(|id| !id.is_empty() && id.bytes().all(|n| n.is_ascii_digit()))
}
pub fn discover() -> Vec<Source> {
    let mut list = Vec::new();
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        for (browser, base) in [
            ("Chrome", "Google/Chrome"),
            ("Thorium", "Thorium"),
            ("Edge", "Microsoft/Edge"),
            ("Brave", "BraveSoftware/Brave-Browser"),
            ("Vivaldi", "Vivaldi"),
            ("Chromium", "Chromium"),
            ("Chrome Beta", "Google/Chrome Beta"),
            ("Chrome Canary", "Google/Chrome SxS"),
            ("Edge Beta", "Microsoft/Edge Beta"),
        ] {
            scan(
                &mut list,
                browser,
                &Path::new(&local).join(base).join("User Data"),
                false,
                false,
            );
        }
    }
    if let Some(roaming) = std::env::var_os("APPDATA") {
        for (browser, base, ff) in [
            ("Firefox", "Mozilla/Firefox/Profiles", true),
            ("Waterfox", "Waterfox/Profiles", true),
            ("LibreWolf", "librewolf/Profiles", true),
            ("Zen", "zen/Profiles", true),
            ("Opera", "Opera Software/Opera Stable", false),
            ("Opera GX", "Opera Software/Opera GX Stable", false),
        ] {
            scan(&mut list, browser, &Path::new(&roaming).join(base), ff, !ff);
        }
    }
    list.sort_by(|a, b| {
        (&a.browser, &a.profile, std::cmp::Reverse(a.when)).cmp(&(
            &b.browser,
            &b.profile,
            std::cmp::Reverse(b.when),
        ))
    });
    list
}
fn scan(list: &mut Vec<Source>, browser: &'static str, base: &Path, firefox: bool, direct: bool) {
    for p in children(base)
        .filter(|p| firefox || leaf(p) == "Default" || numeric(leaf(p), "Profile "))
        .chain(direct.then(|| base.to_owned()))
    {
        if !regular(&p, true) {
            continue;
        }
        let profile = if p == base { "Principale" } else { leaf(&p) };
        let mut add = |path: PathBuf, label: &'static str| {
            if !regular(&path, false) {
                return;
            }
            let when = path
                .metadata()
                .ok()
                .and_then(|m| m.modified().ok())
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map_or(0, |t| t.as_millis() as u64);
            list.push(Source {
                path,
                browser,
                profile: profile.to_owned(),
                label,
                when,
                firefox,
            });
        };
        if firefox {
            add(p.join("sessionstore.jsonlz4"), "Ultima chiusura");
            for file in children(&p.join("sessionstore-backups")) {
                let label = match leaf(&file) {
                    "recovery.jsonlz4" => "Recupero",
                    "recovery.baklz4" => "Backup",
                    "previous.jsonlz4" => "Precedente",
                    n if numeric(n, "upgrade.jsonlz4-") => "Prima di un aggiornamento",
                    _ => continue,
                };
                add(file, label)
            }
        } else {
            for file in children(&p.join("Sessions")) {
                if numeric(leaf(&file), "Session_") {
                    add(file, "Sessione")
                }
            }
            add(p.join("Current Session"), "Corrente");
            add(p.join("Last Session"), "Precedente");
        }
    }
}

#[derive(Serialize)]
struct Card {
    url: String,
    title: String,
    pin: bool,
    window: usize,
    selected: bool,
    active: bool,
}
#[derive(Default, Serialize)]
struct Snapshot {
    tabs: Vec<Card>,
    skipped: usize,
}
fn importable(url: &str) -> bool {
    if url.len() > 8192 || !super::allowed(url) {
        return false;
    }
    let Ok(u) = url::Url::parse(url) else {
        return false;
    };
    let sensitive = |key: &str| {
        let k = key.to_ascii_lowercase();
        matches!(
            k.as_str(),
            "code" | "key" | "sid" | "auth" | "sig" | "ticket" | "sso" | "jwt" | "samlresponse"
        ) || [
            "token",
            "password",
            "secret",
            "session",
            "signature",
            "api_key",
            "apikey",
        ]
        .iter()
        .any(|term| k.contains(term))
    };
    !u.query_pairs().any(|(key, _)| sensitive(&key))
        && !u.fragment().is_some_and(|s| {
            s.split(['?', '&', '/'])
                .any(|x| x.split_once('=').is_some_and(|(k, _)| sensitive(k)))
        })
}
impl Snapshot {
    fn push(
        &mut self,
        entry: Option<&Entry>,
        window: usize,
        selected: bool,
        active: bool,
        pin: bool,
    ) {
        if let Some(e) = entry.filter(|v| importable(&v.url)) {
            self.tabs.push(Card {
                window,
                selected,
                active,
                pin,
                url: e.url.clone(),
                title: e
                    .title
                    .chars()
                    .filter(|c| !c.is_control())
                    .take(256)
                    .collect(),
            });
        } else {
            self.skipped += 1
        }
    }
}
#[derive(Deserialize, Default)]
struct Entry {
    #[serde(default)]
    url: String,
    #[serde(default)]
    title: String,
}
#[derive(Deserialize, Default)]
#[serde(default)]
struct FirefoxTab {
    entries: Vec<Entry>,
    index: Option<usize>,
    pinned: bool,
    #[serde(rename = "isPrivate")]
    private: bool,
}
#[derive(Deserialize, Default)]
#[serde(default)]
struct FirefoxWindow {
    tabs: Vec<FirefoxTab>,
    selected: usize,
    #[serde(rename = "isPrivate")]
    private: bool,
}
#[derive(Deserialize)]
struct FirefoxSession {
    windows: Vec<FirefoxWindow>,
    #[serde(rename = "selectedWindow", default)]
    selected: usize,
}
fn firefox(data: &[u8]) -> Result<Snapshot, &'static str> {
    if !data.starts_with(b"mozLz40\0") || data.len() < 12 {
        return Err(INVALID);
    }
    let n = u32::from_le_bytes(data[8..12].try_into().unwrap()) as usize;
    if n > LIMIT * 2 {
        return Err("Sessione Firefox troppo grande.");
    }
    let buf = lz4_flex::block::decompress(&data[12..], n).map_err(|_| INVALID)?;
    if buf.len() != n {
        return Err(INVALID);
    }
    let session: FirefoxSession = serde_json::from_slice(&buf).map_err(|_| INVALID)?;
    let mut result = Snapshot::default();
    for (i, w) in session.windows.iter().enumerate() {
        if w.private {
            continue;
        }
        for (j, t) in w.tabs.iter().enumerate() {
            if t.private {
                continue;
            }
            let current = t
                .index
                .unwrap_or(t.entries.len())
                .checked_sub(1)
                .and_then(|k| t.entries.get(k));
            result.push(
                current,
                i + 1,
                j + 1 == w.selected,
                i + 1 == session.selected,
                t.pinned,
            )
        }
    }
    Ok(result)
}
fn number(data: &[u8], pos: usize) -> Option<i32> {
    Some(i32::from_le_bytes(data.get(pos..pos + 4)?.try_into().ok()?))
}
fn navigation(data: &[u8]) -> Option<(i32, i32, Entry)> {
    // Four-byte Pickle header, tab id, navigation index, aligned URL, UTF-16 title.
    let tab = number(data, 4)?;
    let idx = number(data, 8)?;
    let len = usize::try_from(number(data, 12)?).ok()?;
    let url = std::str::from_utf8(data.get(16..16 + len)?).ok()?;
    let pos = 16 + len.next_multiple_of(4);
    let chars = usize::try_from(number(data, pos)?).ok()?.min(512);
    let raw = data.get(pos + 4..pos + 4 + chars * 2)?;
    let title = String::from_utf16_lossy(
        &raw.as_chunks::<2>()
            .0
            .iter()
            .map(|p| u16::from_le_bytes([p[0], p[1]]))
            .collect::<Vec<_>>(),
    );
    Some((
        tab,
        idx,
        Entry {
            url: url.into(),
            title,
        },
    ))
}
#[derive(Default)]
struct ChromiumTab {
    window: Option<i32>,
    position: i32,
    pin: bool,
    current: Option<i32>,
    nav: BTreeMap<i32, Entry>,
}
fn chromium(data: &[u8]) -> Result<Snapshot, &'static str> {
    if !data.starts_with(b"SNSS") {
        return Err(INVALID);
    }
    match number(data, 4) {
        Some(1 | 3) => {}
        Some(2 | 4 | 5) => {
            return Err("Sessione cifrata. Usa la scheda Incolla per copiare gli indirizzi.");
        }
        _ => return Err(INVALID),
    }
    let mut rest = &data[8..];
    let mut tabs = BTreeMap::<i32, ChromiumTab>::new();
    let mut selection = BTreeMap::new();
    let mut active = None;
    let mut closed = std::collections::BTreeSet::new();
    while !rest.is_empty() {
        let len = usize::from(u16::from_le_bytes(
            rest.get(..2).ok_or(INVALID)?.try_into().unwrap(),
        ));
        let record = rest.get(2..2 + len).ok_or(INVALID)?;
        rest = &rest[2 + len..];
        let (&op, d) = record.split_first().ok_or(INVALID)?;
        if op == 255 {
            continue;
        }
        let Some(id) = number(d, 0) else { continue };
        let second = || number(d, 4).ok_or(INVALID);
        match op {
            0 => tabs.entry(second()?).or_default().window = Some(id),
            2 => tabs.entry(id).or_default().position = second()?,
            6 => {
                let (tab, i, e) = navigation(d).ok_or(INVALID)?;
                tabs.entry(tab).or_default().nav.insert(i, e);
            }
            7 => tabs.entry(id).or_default().current = Some(second()?),
            8 => {
                selection.insert(id, second()?);
            }
            12 => tabs.entry(id).or_default().pin = d.get(4) == Some(&1),
            3 | 16 => {
                tabs.remove(&id);
            }
            4 | 17 => {
                closed.insert(id);
            }
            20 => active = Some(id),
            5 | 11 | 24 => {
                let Some(t) = tabs.get_mut(&id) else { continue };
                let (start, n) = match op {
                    5 => (second()?, i32::MAX),
                    11 => (0, second()?),
                    _ => (second()?, number(d, 8).ok_or(INVALID)?),
                };
                if start < 0 || n <= 0 {
                    continue;
                }
                let end = start.saturating_add(n);
                t.nav = std::mem::take(&mut t.nav)
                    .into_iter()
                    .filter_map(|(i, e)| {
                        if i < start {
                            Some((i, e))
                        } else if i >= end {
                            Some((i - n, e))
                        } else {
                            None
                        }
                    })
                    .collect();
                t.current = t.current.map(|i| {
                    if i < start {
                        i
                    } else if i >= end {
                        i - n
                    } else {
                        (start - 1).max(0)
                    }
                });
            }
            _ => {}
        }
    }
    let mut ordered: Vec<_> = tabs
        .into_values()
        .filter(|t| t.window.is_some_and(|w| !closed.contains(&w)))
        .collect();
    ordered.sort_by_key(|t| (t.window, t.position));
    let (mut result, mut window, mut previous) = (Snapshot::default(), 0, None);
    for t in ordered {
        if previous != t.window {
            window += 1;
            previous = t.window;
        }
        let entry = match t.current {
            Some(i) => t.nav.get(&i),
            None => t.nav.last_key_value().map(|v| v.1),
        };
        result.push(
            entry,
            window,
            selection.get(&t.window.unwrap()) == Some(&t.position),
            t.window == active,
            t.pin,
        )
    }
    Ok(result)
}
impl Source {
    pub fn preview(&self) -> Value {
        match self.parse() {
            Ok(s) if s.tabs.len() > 5000 => {
                json!({"error":"Salvataggio con più di 5.000 schede. Scegli un’altra sessione."})
            }
            Ok(s) => json!(s),
            Err(error) => json!({"error":error}),
        }
    }
    fn parse(&self) -> Result<Snapshot, &'static str> {
        if !regular(&self.path, false) {
            return Err(BUSY);
        }
        let mut data = Vec::new();
        fs::File::open(&self.path)
            .map_err(|_| BUSY)?
            .take(1 + LIMIT as u64)
            .read_to_end(&mut data)
            .map_err(|_| BUSY)?;
        if data.len() > LIMIT {
            return Err("Il salvataggio supera 32 MiB.");
        }
        if self.firefox {
            firefox(&data)
        } else {
            chromium(&data)
        }
    }
}

#[cfg(feature = "qa")]
pub fn fixture() -> Vec<Source> {
    let mut files = Vec::new();
    if let Some(base) = std::env::var_os("AEGIS_FIXTURE_DIR") {
        scan(&mut files, "Chrome", Path::new(&base), false, false);
    }
    files
}
#[cfg(test)]
mod tests {
    use super::*;
    fn pack(v: &[i32]) -> Vec<u8> {
        v.iter().flat_map(|x| x.to_le_bytes()).collect()
    }
    fn record(buf: &mut Vec<u8>, op: u8, data: Vec<u8>) {
        buf.extend(((data.len() + 1) as u16).to_le_bytes());
        buf.push(op);
        buf.extend(data)
    }
    fn nav(tab: i32, i: i32, url: &str) -> Vec<u8> {
        let mut v = pack(&[0, tab, i, url.len() as i32]);
        v.extend(url.as_bytes());
        v.resize(v.len().next_multiple_of(4), 0);
        let name = "Città 🚲".encode_utf16().collect::<Vec<_>>();
        v.extend((name.len() as i32).to_le_bytes());
        v.extend(name.iter().flat_map(|x| x.to_le_bytes()));
        v
    }
    #[test]
    fn chromium_recovers_pins_order_and_active_only() {
        let mut b = b"SNSS\x03\0\0\0".to_vec();
        for i in [3, 5, 7, 9, 10] {
            record(&mut b, 0, pack(&[if i == 9 { 2 } else { 1 }, i]));
            record(&mut b, 2, pack(&[i, 10 - i]));
            record(&mut b, 6, nav(i, 0, "https://old.example.org/"));
            record(&mut b, 6, nav(i, 1, &format!("https://example.org/{i}")));
            record(&mut b, 7, pack(&[i, 1]));
        }
        for (op, data) in [
            (12, vec![10, 1]),
            (16, vec![7]),
            (17, vec![2]),
            (8, vec![1, 0]),
            (20, vec![1]),
            (24, vec![5, 0, 1]),
            (7, vec![3, 0]),
        ] {
            record(&mut b, op, pack(&data));
        }
        let res = chromium(&b).unwrap();
        assert_eq!(res.tabs.len(), 3);
        let first = &res.tabs[0];
        assert!(first.active && first.selected && first.pin);
        assert_eq!(first.title, "Città 🚲");
        assert_eq!(first.url, "https://example.org/10");
        assert_eq!(res.tabs[1].url, "https://example.org/5");
        assert_eq!(res.tabs[2].url, "https://old.example.org/");
        b.push(1);
        assert!(chromium(&b).is_err());
        assert!(chromium(b"SNSS\x05\0\0\0").is_err());
    }
    #[test]
    fn firefox_decodes_selected_and_ignores_private() {
        let s = json!({"windows":[{"selected":1,"tabs":[{"entries":[{"url":"https://example.org/","title":"Test"},{"url":"https://example.com/"}],"pinned":true,"index":1},{"entries":[{"url":"about:config"}]}]},{"isPrivate":true,"tabs":[{"entries":[{"url":"https://private.example.org/"}]}]}],"selectedWindow":1});
        let mut buf = b"mozLz40\0".to_vec();
        buf.extend(lz4_flex::block::compress_prepend_size(
            s.to_string().as_bytes(),
        ));
        let result = firefox(&buf).unwrap();
        assert_eq!(result.skipped, 1);
        assert_eq!(result.tabs.len(), 1);
        let e = &result.tabs[0];
        assert!(e.pin && e.selected && e.active);
        assert_eq!(e.title, "Test");
        assert!(firefox(&buf[..10]).is_err());
    }
    #[test]
    fn filters_sensitive_and_local_schemes() {
        for u in [
            "file:///C:/test",
            "about:blank",
            "http://example.org",
            "https://user@example.org/",
            "https://example.org/#access_token=x",
            "https://example.org/?%63ode=a",
            "https://example.org/?sessionId=x",
        ] {
            assert!(!importable(u));
        }
        assert!(importable("https://example.org/test?q=abc#here"));
    }
}
