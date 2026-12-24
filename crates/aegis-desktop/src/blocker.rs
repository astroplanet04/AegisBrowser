//! Blocco di pubblicità e tracciatori di terze parti, per dominio.
//!
//! Alla lista interna si aggiungono EasyList ed EasyPrivacy, scritte dagli autori
//! di EasyList (<https://easylist.to/>) e distribuite con doppia licenza GPLv3
//! oppure CC BY-SA 3.0. Non sono incluse nel programma: si scaricano nel profilo.
use std::{
    collections::{HashMap, HashSet},
    hash::{DefaultHasher, Hash, Hasher},
    io::{Read, Write},
    path::Path,
    sync::{Arc, Mutex, RwLock},
    time::{Duration, SystemTime},
};
use url::Url;

/// Nome del file nel profilo e indirizzo di origine.
const SOURCES: [(&str, &str); 2] = [
    ("easylist.txt", "https://easylist.to/easylist/easylist.txt"),
    (
        "easyprivacy.txt",
        "https://easylist.to/easylist/easyprivacy.txt",
    ),
];
const MAX_LIST_BYTES: u64 = 16 * 1024 * 1024;
const MAX_AGE: Duration = Duration::from_secs(7 * 24 * 60 * 60);
// Limiti dei contatori, per non crescere senza fine.
const MAX_PAGES: usize = 512;
const MAX_DOMAINS: usize = 2048;

#[derive(Default)]
struct Settings {
    off: bool,
    lists_off: bool,
    allowed_sites: HashSet<String>,
    blocked: u64,
    /// Host della pagina -> (richieste bloccate, momento dell'ultimo blocco).
    pages: HashMap<String, (u64, u64)>,
    domains: HashMap<String, u64>,
}

impl Settings {
    fn record(&mut self, page: &str, domain: &str) {
        self.blocked += 1;
        let now = self.blocked;
        if !page.is_empty() {
            if let Some(entry) = self.pages.get_mut(page) {
                *entry = (entry.0 + 1, now);
            } else {
                // Esce la pagina ferma da più tempo.
                if self.pages.len() >= MAX_PAGES
                    && let Some(old) = self
                        .pages
                        .iter()
                        .min_by_key(|(_, entry)| entry.1)
                        .map(|(host, _)| host.clone())
                {
                    self.pages.remove(&old);
                }
                self.pages.insert(page.to_owned(), (1, now));
            }
        }
        if let Some(count) = self.domains.get_mut(domain) {
            *count += 1;
        } else {
            // Si scarta in blocco la metà meno frequente: succede di rado.
            if self.domains.len() >= MAX_DOMAINS {
                let mut all: Vec<_> = self.domains.drain().collect();
                all.sort_unstable_by_key(|entry| std::cmp::Reverse(entry.1));
                all.truncate(MAX_DOMAINS / 2);
                self.domains.extend(all);
            }
            self.domains.insert(domain.to_owned(), 1);
        }
    }
}

/// Regole ricavate dalle liste estese.
#[derive(Default)]
struct Rules {
    block: Compact,
    allow: Compact,
}

/// Solo le impronte a 64 bit, ordinate: 8 byte per regola invece di una stringa
/// in tabella. Con centomila regole una collisione è praticamente impossibile.
#[derive(Default)]
struct Compact(Box<[u64]>);

impl Compact {
    fn new(names: HashSet<String>) -> Self {
        let mut all: Vec<u64> = names.iter().map(|name| Self::print(name)).collect();
        all.sort_unstable();
        Self(all.into_boxed_slice())
    }

    fn print(name: &str) -> u64 {
        let mut hasher = DefaultHasher::new();
        name.hash(&mut hasher);
        hasher.finish()
    }

    fn contains(&self, name: &str) -> bool {
        self.0.binary_search(&Self::print(name)).is_ok()
    }

    #[cfg(test)]
    fn len(&self) -> usize {
        self.0.len()
    }
}

impl Rules {
    fn matches(&self, name: &str) -> bool {
        suffix(name, |n| self.block.contains(n)) && !suffix(name, |n| self.allow.contains(n))
    }

    /// Legge le liste salvate nel profilo; quelle mancanti non contano.
    fn read(profile: &Path) -> Self {
        let text: Vec<String> = SOURCES
            .iter()
            .filter_map(|(name, _)| std::fs::read_to_string(profile.join("lists").join(name)).ok())
            .collect();
        Self::parse(text.iter().flat_map(|t| t.lines()))
    }

    /// Solo `||dominio^` e `@@||dominio^`, al più con `$third-party`. Tutto il resto
    /// si ignora: interpretarlo a metà bloccherebbe più di quanto chiede la lista.
    fn parse<'a>(lines: impl Iterator<Item = &'a str>) -> Self {
        let (block, allow) = Self::names(lines);
        Self {
            block: Compact::new(block),
            allow: Compact::new(allow),
        }
    }

    /// Domini da bloccare e eccezioni, ancora come testo.
    fn names<'a>(lines: impl Iterator<Item = &'a str>) -> (HashSet<String>, HashSet<String>) {
        let mut block = HashSet::new();
        let mut allow = HashSet::new();
        let mut cancelled = Vec::new();
        for line in lines {
            let line = line.trim();
            let (exception, line) = match line.strip_prefix("@@") {
                Some(rest) => (true, rest),
                None => (false, line),
            };
            let Some((domain, tail)) = line.strip_prefix("||").and_then(|l| l.split_once('^'))
            else {
                continue;
            };
            let valid = domain.contains('.')
                && !domain.starts_with('.')
                && !domain.ends_with('.')
                && domain
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-' | b'_'));
            if !valid {
                continue;
            }
            let options = match tail.strip_prefix('$') {
                Some(options) => options,
                None if tail.is_empty() => "",
                None => continue,
            };
            let mut badfilter = false;
            let known = options.split(',').all(|option| {
                badfilter |= option == "badfilter";
                matches!(option, "" | "third-party" | "badfilter")
            });
            if !known {
                continue;
            }
            let domain = domain.to_ascii_lowercase();
            match (exception, badfilter) {
                (false, false) => drop(block.insert(domain)),
                (true, false) => drop(allow.insert(domain)),
                // `$badfilter` annulla la regola di blocco corrispondente.
                (false, true) => cancelled.push(domain),
                (true, true) => {}
            }
        }
        for domain in cancelled {
            block.remove(&domain);
        }
        (block, allow)
    }
}

/// Regole in chiaro per chi non può chiedere richiesta per richiesta (WebKit).
#[allow(dead_code)]
pub struct Plain {
    pub listed: Vec<String>,
    pub exceptions: Vec<String>,
    pub builtin: Vec<String>,
    pub off_sites: Vec<String>,
}

#[derive(Clone)]
pub struct Blocker {
    domains: Arc<HashSet<String>>,
    /// Liste estese, sostituite per intero dopo un aggiornamento.
    extended: Arc<RwLock<Rules>>,
    settings: Arc<Mutex<Settings>>,
}

fn parse(list: &str) -> impl Iterator<Item = String> + '_ {
    list.lines()
        .map(|line| line.split('#').next().unwrap_or_default())
        // Accetta anche il formato hosts: "0.0.0.0 dominio".
        .filter_map(|line| line.split_whitespace().last())
        .filter(|name| name.contains('.'))
        .map(str::to_ascii_lowercase)
}

/// Vero se l'insieme contiene il nome o un suo dominio superiore.
fn suffix(mut name: &str, found: impl Fn(&str) -> bool) -> bool {
    loop {
        if found(name) {
            return true;
        }
        match name.split_once('.') {
            Some((_, rest)) => name = rest,
            None => return false,
        }
    }
}

fn host(url: &str) -> Option<String> {
    Url::parse(url)
        .ok()?
        .host_str()
        // "dominio.com." è lo stesso host di "dominio.com".
        .map(|h| h.trim_end_matches('.').to_owned())
}

/// Dominio registrabile: `a.example.co.uk` diventa `example.co.uk`.
fn site(host: &str) -> &str {
    psl::domain_str(host).unwrap_or(host)
}

/// Vero se il file manca o ha più di 7 giorni.
fn stale(file: &Path) -> bool {
    std::fs::metadata(file)
        .and_then(|meta| meta.modified())
        .ok()
        .and_then(|time| SystemTime::now().duration_since(time).ok())
        .is_none_or(|age| age > MAX_AGE)
}

fn download(url: &str) -> Option<Vec<u8>> {
    let client = reqwest::blocking::Client::builder()
        .https_only(true)
        .timeout(Duration::from_secs(60))
        .user_agent("AegisBrowser")
        .build()
        .ok()?;
    let response = client.get(url).send().ok()?.error_for_status().ok()?;
    let mut body = Vec::new();
    response
        .take(MAX_LIST_BYTES + 1)
        .read_to_end(&mut body)
        .ok()?;
    // Scarta i file troppo grandi e le pagine che non sono una lista.
    (body.len() as u64 <= MAX_LIST_BYTES && body.starts_with(b"[Adblock")).then_some(body)
}

/// Scrittura atomica: file temporaneo nella stessa cartella, poi rinomina.
fn save(file: &Path, body: &[u8]) -> std::io::Result<()> {
    let folder = file.parent().unwrap_or(Path::new("."));
    std::fs::create_dir_all(folder)?;
    let mut temp = tempfile::NamedTempFile::new_in(folder)?;
    temp.write_all(body)?;
    temp.as_file().sync_all()?;
    temp.persist(file)?;
    Ok(())
}

impl Blocker {
    pub fn load(profile: &Path) -> Self {
        let mut domains: HashSet<String> = parse(include_str!("blocklist.txt")).collect();
        if let Ok(own) = std::fs::read_to_string(profile.join("blocklist.txt")) {
            domains.extend(parse(&own));
        }
        Self {
            domains: Arc::new(domains),
            extended: Arc::new(RwLock::new(Rules::read(profile))),
            settings: Arc::default(),
        }
    }

    /// Scarica le liste vecchie o mancanti e ricarica le regole.
    /// Blocca il chiamante: va eseguita in un thread a parte.
    #[allow(dead_code)]
    pub fn update_lists(&self, profile: &Path) {
        let mut changed = false;
        for (name, url) in SOURCES {
            // Ricontrollato a ogni giro: la scelta può cambiare durante il download.
            if self.settings.lock().is_ok_and(|s| s.lists_off) {
                break;
            }
            let file = profile.join("lists").join(name);
            if stale(&file)
                && let Some(body) = download(url)
            {
                changed |= save(&file, &body).is_ok();
            }
        }
        if changed {
            // La lettura avviene fuori dal blocco, per non fermare l'interfaccia.
            let rules = Rules::read(profile);
            if let Ok(mut extended) = self.extended.write() {
                *extended = rules;
            }
        }
    }

    /// Stato scelto dalla barra: `{"on": bool, "off": ["sito", …], "lists"?: bool}`.
    pub fn configure(&self, raw: &str) {
        #[derive(serde::Deserialize)]
        struct Choice {
            on: bool,
            off: Vec<String>,
            lists: Option<bool>,
        }
        if let Ok(choice) = serde_json::from_str::<Choice>(raw)
            && let Ok(mut settings) = self.settings.lock()
        {
            settings.off = !choice.on;
            settings.lists_off = !choice.lists.unwrap_or(true);
            settings.allowed_sites = choice.off.iter().map(|h| site(h).to_owned()).collect();
        }
    }

    #[cfg(test)]
    pub fn count(&self) -> u64 {
        self.settings.lock().map_or(0, |s| s.blocked)
    }

    /// Richieste bloccate per le pagine con lo stesso host di `page`.
    #[allow(dead_code)]
    pub fn page_count(&self, page: &str) -> u64 {
        let Some(name) = host(page) else {
            return 0;
        };
        self.settings
            .lock()
            .map_or(0, |s| s.pages.get(&name).map_or(0, |entry| entry.0))
    }

    #[allow(dead_code)]
    pub fn reset_page(&self, page: &str) {
        if let Some(name) = host(page)
            && let Ok(mut settings) = self.settings.lock()
        {
            settings.pages.remove(&name);
        }
    }

    /// Totale dall'avvio e i 20 domini più bloccati.
    #[allow(dead_code)]
    pub fn stats(&self) -> (u64, Vec<(String, u64)>) {
        let Ok(settings) = self.settings.lock() else {
            return (0, Vec::new());
        };
        let mut top: Vec<_> = settings
            .domains
            .iter()
            .map(|(domain, count)| (domain.clone(), *count))
            .collect();
        top.sort_unstable_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
        top.truncate(20);
        (settings.blocked, top)
    }

    /// `None` se il blocco è spento.
    #[allow(dead_code)]
    pub fn plain(&self, profile: &Path) -> Option<Plain> {
        let (lists_off, off_sites) = {
            let settings = self.settings.lock().ok()?;
            if settings.off {
                return None;
            }
            (settings.lists_off, settings.allowed_sites.clone())
        };
        let text: Vec<String> = SOURCES
            .iter()
            .filter(|_| !lists_off)
            .filter_map(|(name, _)| std::fs::read_to_string(profile.join("lists").join(name)).ok())
            .collect();
        let (listed, exceptions) = Rules::names(text.iter().flat_map(|t| t.lines()));
        let sorted = |names: HashSet<String>| {
            let mut names: Vec<_> = names.into_iter().collect();
            names.sort_unstable();
            names
        };
        Some(Plain {
            listed: sorted(listed),
            exceptions: sorted(exceptions),
            builtin: sorted(self.domains.as_ref().clone()),
            off_sites: sorted(off_sites),
        })
    }

    pub fn blocks(&self, request: &str, page: &str) -> bool {
        let Some(target) = host(request) else {
            return false;
        };
        let origin = host(page).unwrap_or_default();
        // Il sito visitato direttamente non viene mai bloccato su se stesso.
        if site(&target) == site(&origin) {
            return false;
        }
        let builtin = suffix(&target, |n| self.domains.contains(n));
        let Ok(mut settings) = self.settings.lock() else {
            return false;
        };
        if settings.off || settings.allowed_sites.contains(site(&origin)) {
            return false;
        }
        // Le eccezioni delle liste estese non annullano la lista interna e la propria.
        if !builtin
            && (settings.lists_off || !self.extended.read().is_ok_and(|r| r.matches(&target)))
        {
            return false;
        }
        settings.record(&origin, site(&target));
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const PAGE: &str = "https://news.example.org/";

    #[test]
    fn blocks_listed_third_parties_only() {
        let temp = tempfile::tempdir().unwrap();
        std::fs::write(
            temp.path().join("blocklist.txt"),
            "0.0.0.0 ads.test # mio\n",
        )
        .unwrap();
        let blocker = Blocker::load(temp.path());
        assert!(blocker.blocks("https://stats.g.doubleclick.net/x", PAGE));
        assert!(blocker.blocks("https://ads.test/x", PAGE));
        assert!(!blocker.blocks("https://cdn.example.org/x", PAGE));
        assert!(!blocker.blocks("https://notdoubleclick.net/x", PAGE));
        assert!(!blocker.blocks(
            "https://www.hotjar.com/app.js",
            "https://insights.hotjar.com/"
        ));
        blocker.configure(r#"{"on":true,"off":["www.example.org"]}"#);
        assert!(!blocker.blocks("https://doubleclick.net/x", PAGE));
        blocker.configure(r#"{"on":false,"off":[]}"#);
        assert!(!blocker.blocks("https://doubleclick.net/x", PAGE));
        assert_eq!(blocker.count(), 2);
    }

    #[test]
    fn reads_only_the_safe_subset() {
        let list = "[Adblock Plus 2.0]\n! commento\n||Uno.test^\n||due.test^$third-party\n\
            @@||ok.uno.test^\n||tre.test^$script\n||quattro.test^$third-party,domain=a.com\n\
            ||cinque.test/banner^\n||sei.test^/x\n||sette.test\nexample.com##.ad\n\
            ||otto.*^\n/nove.test/\n||dieci.test^\n||dieci.test^$badfilter\n\
            @@||due.test^$script\n";
        let rules = Rules::parse(list.lines());
        assert_eq!(rules.block.len(), 2);
        assert_eq!(rules.allow.len(), 1);
        assert!(rules.matches("a.uno.test"));
        assert!(!rules.matches("x.ok.uno.test"));
        assert!(rules.matches("due.test"));
    }

    #[test]
    fn uses_saved_lists_unless_disabled() {
        let temp = tempfile::tempdir().unwrap();
        let file = temp.path().join("lists").join("easylist.txt");
        save(&file, b"[Adblock]\n||extra.test^\n@@||doubleclick.net^\n").unwrap();
        assert!(!stale(&file));
        let blocker = Blocker::load(temp.path());
        assert!(blocker.blocks("https://a.extra.test./x", PAGE));
        // L'eccezione non tocca la lista interna.
        assert!(blocker.blocks("https://doubleclick.net/x", PAGE));
        blocker.configure(r#"{"on":true,"off":[],"lists":false}"#);
        assert!(!blocker.blocks("https://extra.test/x", PAGE));
        assert!(blocker.blocks("https://doubleclick.net/x", PAGE));
        // Con le liste spente non si scarica nulla: il file mancante resta mancante.
        blocker.update_lists(temp.path());
        assert!(!temp.path().join("lists").join("easyprivacy.txt").exists());
        blocker.configure(r#"{"on":true,"off":[]}"#);
        assert!(blocker.blocks("https://extra.test/x", PAGE));
    }

    #[test]
    fn counts_per_page_and_domain() {
        let temp = tempfile::tempdir().unwrap();
        let blocker = Blocker::load(temp.path());
        blocker.blocks("https://a.doubleclick.net/x", PAGE);
        blocker.blocks("https://b.doubleclick.net/x", PAGE);
        blocker.blocks("https://hotjar.com/x", "https://other.example.com/");
        assert_eq!(blocker.page_count("https://news.example.org/altra"), 2);
        let (total, top) = blocker.stats();
        assert_eq!(total, 3);
        assert_eq!(top[0], ("doubleclick.net".to_owned(), 2));
        blocker.reset_page(PAGE);
        assert_eq!(blocker.page_count(PAGE), 0);
        assert_eq!(blocker.stats().0, 3);
    }

    #[test]
    fn keeps_counters_bounded() {
        let mut settings = Settings::default();
        for n in 0..5000 {
            settings.record(&format!("p{n}.test"), &format!("d{n}.test"));
        }
        assert_eq!(settings.pages.len(), MAX_PAGES);
        assert!(settings.pages.contains_key("p4999.test"));
        assert!(settings.domains.len() <= MAX_DOMAINS);
    }

    #[test]
    #[ignore = "scarica le liste vere dalla rete"]
    fn downloads_real_lists() {
        let temp = tempfile::tempdir().unwrap();
        let blocker = Blocker::load(temp.path());
        blocker.update_lists(temp.path());
        for (name, _) in SOURCES {
            assert!(temp.path().join("lists").join(name).exists(), "{name}");
        }
        let rules = blocker.extended.read().unwrap();
        println!(
            "regole: {} blocchi, {} eccezioni",
            rules.block.len(),
            rules.allow.len()
        );
        assert!(rules.block.len() > 1000);
    }
}
