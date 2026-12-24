//! Sincronizzazione cifrata tra PC tramite il servizio in `server/sync/`.
//!
//! Dalla passphrase si ricava una chiave principale (PBKDF2) e da questa, con
//! HKDF, tre valori indipendenti: account, token e chiave di cifratura. Il
//! server vede solo i primi due, dai quali la chiave non si può calcolare.
//! L'indirizzo può finire con `#chiave-di-registrazione`: serve soltanto a
//! creare un account nuovo e non viene restituita da `address`.
#![allow(dead_code)]
use base64::{Engine, engine::general_purpose::STANDARD};
use reqwest::{StatusCode, blocking::Client, redirect::Policy};
use ring::{
    aead, hkdf, pbkdf2,
    rand::{SecureRandom, SystemRandom},
};
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    fs,
    io::{Read, Write},
    num::NonZeroU32,
    path::Path,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use url::Url;

const FILE: &str = "sync.json";
const ITERATIONS: NonZeroU32 = NonZeroU32::new(1_000_000).unwrap();
const MIN_PASSPHRASE: usize = 12;
/// Deve coincidere con `MAX_BYTES` in `server/sync/index.php`.
const MAX_BLOB: usize = 6 * 1024 * 1024;
const MAGIC: &[u8] = b"AEGS1";
const OVERHEAD: usize = MAGIC.len() + aead::NONCE_LEN + 16;
const TOMBSTONE_MS: f64 = 90.0 * 24.0 * 3600.0 * 1000.0;
const ATTEMPTS: u32 = 8;

struct Keys {
    account: String,
    token: String,
    cipher: aead::LessSafeKey,
}

struct Config {
    url: Url,
    keys: Keys,
    registration: String,
}

struct Remote {
    version: u64,
    data: Value,
}

enum Upload {
    Done,
    Conflict,
}

/// Salva indirizzo e chiave derivata; la passphrase non viene mai scritta.
/// Il calcolo della chiave è lento di proposito: va chiamata fuori dalla UI.
pub fn configure(dir: &Path, url: &str, passphrase: &str) -> Result<(), String> {
    let (url, registration) = parse_address(url)?;
    let master = master_key(&url, passphrase)?;
    let mut secret = master.to_vec();
    secret.extend_from_slice(registration.as_bytes());
    let sealed = crate::runtime::protect(&secret)
        .map_err(|_| "Il sistema non è riuscito a proteggere la chiave.".to_owned())?;
    let body = json!({"url": url.as_str(), "key": STANDARD.encode(sealed)});
    let save = || -> std::io::Result<()> {
        fs::create_dir_all(dir)?;
        let mut file = tempfile::NamedTempFile::new_in(dir)?;
        file.write_all(body.to_string().as_bytes())?;
        file.as_file().sync_all()?;
        file.persist(dir.join(FILE)).map_err(|e| e.error)?;
        Ok(())
    };
    save().map_err(|e| format!("Impossibile salvare la configurazione: {e}"))
}

/// Dimentica indirizzo e chiave su questo PC. I dati sul server restano.
pub fn disable(dir: &Path) {
    let path = dir.join(FILE);
    if fs::remove_file(&path).is_err() && path.exists() {
        // File bloccato: almeno lo si svuota.
        let _ = fs::write(&path, "{}");
    }
}

/// Indirizzo configurato, senza la chiave di registrazione.
pub fn address(dir: &Path) -> Option<String> {
    stored(dir)?["url"].as_str().map(str::to_owned)
}

/// Scarica, unisce e ricarica. Bloccante: va chiamata fuori dalla UI.
/// I record restituiti sono ordinati per `id` in ogni raccolta.
pub fn sync(dir: &Path, local: Value) -> Result<Value, String> {
    let config = load(dir)?;
    let client = client()?;
    for attempt in 0..ATTEMPTS {
        if attempt > 0 {
            pause(attempt);
        }
        let remote = download(&client, &config)?;
        let merged = merge(&local, &remote.data, now_ms())?;
        // Niente di nuovo per il server: si evita una scrittura inutile.
        if remote.version > 0 && merged == remote.data {
            return Ok(merged);
        }
        let blob = seal(&config.keys, &merged)?;
        if let Upload::Done = upload(&client, &config, remote.version, blob)? {
            return Ok(merged);
        }
    }
    Err("Un altro PC sta sincronizzando in questo momento. Riprova tra poco.".to_owned())
}

// ---------------------------------------------------------------- Configurazione

fn stored(dir: &Path) -> Option<Value> {
    serde_json::from_slice(&fs::read(dir.join(FILE)).ok()?).ok()
}

fn load(dir: &Path) -> Result<Config, String> {
    let broken = || "Configurazione illeggibile: imposta di nuovo la sincronizzazione.".to_owned();
    let data = stored(dir).ok_or("La sincronizzazione non è configurata.")?;
    let raw = data["url"]
        .as_str()
        .ok_or("La sincronizzazione non è configurata.")?;
    let (url, _) = parse_address(raw)?;
    let sealed = data["key"]
        .as_str()
        .and_then(|s| STANDARD.decode(s).ok())
        .ok_or_else(broken)?;
    let secret = crate::runtime::unprotect(&sealed).map_err(|_| broken())?;
    let (master, registration) = secret.split_first_chunk::<32>().ok_or_else(broken)?;
    Ok(Config {
        url,
        keys: derive(master)?,
        registration: String::from_utf8(registration.to_vec()).map_err(|_| broken())?,
    })
}

/// Controlla l'indirizzo e separa la chiave di registrazione dopo `#`.
fn parse_address(raw: &str) -> Result<(Url, String), String> {
    let mut url =
        Url::parse(raw.trim()).map_err(|_| "Indirizzo del server non valido.".to_owned())?;
    let local = cfg!(test) && matches!(url.host_str(), Some("127.0.0.1" | "localhost"));
    if url.scheme() != "https" && !(url.scheme() == "http" && local) {
        return Err("L'indirizzo del server deve iniziare con https://".to_owned());
    }
    if url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
    {
        return Err("L'indirizzo del server non può contenere credenziali o parametri.".to_owned());
    }
    let registration = url.fragment().unwrap_or_default().to_owned();
    let valid = registration
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_');
    if !valid || registration.len() > 128 {
        return Err("La chiave di registrazione dopo # non è valida.".to_owned());
    }
    url.set_fragment(None);
    // «/sync» è quasi sempre una cartella: la barra finale evita un redirect.
    let path = url.path().to_owned();
    if !path.ends_with('/') && !path.rsplit('/').next().unwrap_or_default().contains('.') {
        url.set_path(&format!("{path}/"));
    }
    Ok((url, registration))
}

// ------------------------------------------------------------------------ Chiavi

fn master_key(url: &Url, passphrase: &str) -> Result<[u8; 32], String> {
    let passphrase = passphrase.trim();
    if passphrase.chars().count() < MIN_PASSPHRASE {
        return Err(format!(
            "La passphrase deve avere almeno {MIN_PASSPHRASE} caratteri."
        ));
    }
    // I PC non hanno altro da condividere, quindi il sale non può essere
    // casuale: contiene l'host, così ogni server richiede un attacco separato.
    let salt = format!("aegis-sync-v1\n{}", url.host_str().unwrap_or_default());
    let mut master = [0; 32];
    pbkdf2::derive(
        pbkdf2::PBKDF2_HMAC_SHA256,
        ITERATIONS,
        salt.as_bytes(),
        passphrase.as_bytes(),
        &mut master,
    );
    Ok(master)
}

fn derive(master: &[u8; 32]) -> Result<Keys, String> {
    let error = |_| "Errore nel calcolo delle chiavi.".to_owned();
    let root = hkdf::Prk::new_less_safe(hkdf::HKDF_SHA256, master);
    let expand = |label: &[u8]| -> Result<[u8; 32], String> {
        let mut out = [0; 32];
        root.expand(&[label], hkdf::HKDF_SHA256)
            .and_then(|okm| okm.fill(&mut out))
            .map_err(error)?;
        Ok(out)
    };
    let cipher = aead::UnboundKey::new(&aead::AES_256_GCM, &expand(b"aegis-sync-v1 cifratura")?)
        .map_err(error)?;
    Ok(Keys {
        account: hex(&expand(b"aegis-sync-v1 account")?[..16]),
        token: hex(&expand(b"aegis-sync-v1 token")?),
        cipher: aead::LessSafeKey::new(cipher),
    })
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

// --------------------------------------------------------------------- Cifratura

fn aad(keys: &Keys) -> aead::Aad<Vec<u8>> {
    aead::Aad::from([MAGIC, keys.account.as_bytes()].concat())
}

/// Formato: firma, nonce casuale, testo cifrato con il suo codice di controllo.
fn seal(keys: &Keys, data: &Value) -> Result<Vec<u8>, String> {
    let error = |_| "Errore durante la cifratura.".to_owned();
    let mut body = data.to_string().into_bytes();
    if body.len() + OVERHEAD > MAX_BLOB {
        return Err("Ci sono troppi dati da sincronizzare (massimo 6 MB).".to_owned());
    }
    let mut nonce = [0; aead::NONCE_LEN];
    SystemRandom::new().fill(&mut nonce).map_err(error)?;
    keys.cipher
        .seal_in_place_append_tag(
            aead::Nonce::assume_unique_for_key(nonce),
            aad(keys),
            &mut body,
        )
        .map_err(error)?;
    Ok([MAGIC, &nonce, &body].concat())
}

fn open(keys: &Keys, blob: &[u8]) -> Result<Value, String> {
    let error = || "I dati sul server sono danneggiati o non decifrabili.".to_owned();
    let (nonce, body) = blob
        .strip_prefix(MAGIC)
        .and_then(|rest| rest.split_first_chunk::<{ aead::NONCE_LEN }>())
        .ok_or_else(error)?;
    let mut body = body.to_vec();
    let plain = keys
        .cipher
        .open_in_place(
            aead::Nonce::assume_unique_for_key(*nonce),
            aad(keys),
            &mut body,
        )
        .map_err(|_| error())?;
    serde_json::from_slice(plain).map_err(|_| error())
}

// ------------------------------------------------------------------------- Unione

fn now_ms() -> f64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0.0, |d| d.as_millis() as f64)
}

fn updated(record: &Value) -> f64 {
    record["updated"].as_f64().unwrap_or_default()
}

fn deleted(record: &Value) -> bool {
    record["deleted"] == true
}

/// A parità di data la scelta non dipende da quale PC sta unendo: prima le
/// lapidi, poi un confronto fisso sul contenuto.
fn wins(new: &Value, old: &Value) -> bool {
    updated(new)
        .total_cmp(&updated(old))
        .then_with(|| deleted(new).cmp(&deleted(old)))
        .then_with(|| new.to_string().cmp(&old.to_string()))
        .is_gt()
}

/// Un record non valido ferma tutto: scartarlo in silenzio farebbe perdere dati.
fn merge(local: &Value, remote: &Value, now: f64) -> Result<Value, String> {
    let mut all: BTreeMap<&str, BTreeMap<&str, &Value>> = BTreeMap::new();
    for (side, origin) in [(local, "di questo PC"), (remote, "del server")] {
        let invalid = |name: &str| format!("Dati {origin} non validi nella raccolta «{name}».");
        let collections = side
            .as_object()
            .ok_or_else(|| format!("Dati {origin} non validi."))?;
        for (name, records) in collections {
            let target = all.entry(name).or_default();
            for record in records.as_array().ok_or_else(|| invalid(name))? {
                let id = record["id"].as_str().filter(|id| !id.is_empty());
                let (Some(id), true) = (id, record["updated"].is_number()) else {
                    return Err(invalid(name));
                };
                let slot = target.entry(id).or_insert(record);
                if wins(record, slot) {
                    *slot = record;
                }
            }
        }
    }
    let merged: Map<String, Value> = all
        .into_iter()
        .map(|(name, records)| {
            let kept = records
                .into_values()
                .filter(|r| !deleted(r) || now - updated(r) <= TOMBSTONE_MS)
                .cloned()
                .collect();
            (name.to_owned(), Value::Array(kept))
        })
        .collect();
    Ok(Value::Object(merged))
}

// --------------------------------------------------------------------------- Rete

fn client() -> Result<Client, String> {
    Client::builder()
        .https_only(!cfg!(test))
        // Nessun redirect: il token non deve mai arrivare a un altro indirizzo.
        .redirect(Policy::none())
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(60))
        .user_agent("AegisBrowser")
        .build()
        .map_err(|_| "Impossibile preparare la connessione.".to_owned())
}

/// Attesa casuale e crescente, per non far scontrare di nuovo gli stessi PC.
fn pause(attempt: u32) {
    let mut byte = [0];
    let _ = SystemRandom::new().fill(&mut byte);
    std::thread::sleep(Duration::from_millis(
        u64::from(attempt) * (50 + u64::from(byte[0])),
    ));
}

fn network(error: reqwest::Error) -> String {
    if error.is_timeout() {
        "Il server di sincronizzazione non risponde in tempo."
    } else if error.is_connect() {
        "Impossibile collegarsi al server di sincronizzazione."
    } else {
        "Connessione al server di sincronizzazione interrotta."
    }
    .to_owned()
}

struct Reply {
    status: StatusCode,
    version: Option<u64>,
    body: Vec<u8>,
}

fn send(request: reqwest::blocking::RequestBuilder, keys: &Keys) -> Result<Reply, String> {
    let response = request
        .header("X-Aegis-Account", &keys.account)
        .header("X-Aegis-Token", &keys.token)
        .send()
        .map_err(network)?;
    let status = response.status();
    if status.is_redirection() {
        return Err("Il server rimanda a un altro indirizzo: inserisci quello finale.".to_owned());
    }
    if status == StatusCode::PAYLOAD_TOO_LARGE {
        return Err("Il server rifiuta i dati perché troppo grandi.".to_owned());
    }
    // Distingue il nostro servizio da una pagina qualsiasi, anche nei 404.
    if !response.headers().contains_key("X-Aegis-Sync") {
        return Err(format!(
            "A questo indirizzo non risponde il servizio di sincronizzazione (codice {}).",
            status.as_u16()
        ));
    }
    let version = response
        .headers()
        .get("X-Aegis-Version")
        .and_then(|v| v.to_str().ok()?.parse().ok());
    let mut body = Vec::new();
    response
        .take(MAX_BLOB as u64 + 1)
        .read_to_end(&mut body)
        .map_err(|_| "Connessione al server di sincronizzazione interrotta.".to_owned())?;
    if body.len() > MAX_BLOB {
        return Err("La risposta del server è troppo grande.".to_owned());
    }
    Ok(Reply {
        status,
        version,
        body,
    })
}

fn refused(reply: &Reply) -> String {
    let code = serde_json::from_slice::<Value>(&reply.body).unwrap_or_default();
    match code["error"].as_str().unwrap_or_default() {
        "token" => "Il server ha rifiutato l'accesso a questo account.".to_owned(),
        "registration" => "Nessun account per questa passphrase. Controllala, oppure per crearne \
             uno nuovo aggiungi #chiave-di-registrazione all'indirizzo del server."
            .to_owned(),
        "accounts" => "Il server ha raggiunto il numero massimo di account.".to_owned(),
        "storage" => "Il server non riesce a salvare i dati: controlla la cartella.".to_owned(),
        _ => format!(
            "Errore del server di sincronizzazione (codice {}).",
            reply.status.as_u16()
        ),
    }
}

fn download(client: &Client, config: &Config) -> Result<Remote, String> {
    let reply = send(client.get(config.url.clone()), &config.keys)?;
    match (reply.status, reply.version) {
        (StatusCode::OK, Some(version)) if version > 0 => Ok(Remote {
            version,
            data: open(&config.keys, &reply.body)?,
        }),
        (StatusCode::NOT_FOUND, _) => Ok(Remote {
            version: 0,
            data: json!({}),
        }),
        _ => Err(refused(&reply)),
    }
}

fn upload(client: &Client, config: &Config, base: u64, blob: Vec<u8>) -> Result<Upload, String> {
    let mut request = client
        .post(config.url.clone())
        .header("Content-Type", "application/octet-stream")
        .header("X-Aegis-Version", base)
        .header("X-Aegis-Digest", hex(&Sha256::digest(&blob)));
    if base == 0 && !config.registration.is_empty() {
        request = request.header("X-Aegis-Register", &config.registration);
    }
    let reply = send(request.body(blob), &config.keys)?;
    match reply.status {
        StatusCode::OK => Ok(Upload::Done),
        StatusCode::CONFLICT => Ok(Upload::Conflict),
        _ => Err(refused(&reply)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    const NOW: f64 = 1_800_000_000_000.0;
    const PASS: &str = "cavallo batteria graffetta";

    fn keys(host: &str, passphrase: &str) -> Keys {
        derive(&master_key(&Url::parse(host).unwrap(), passphrase).unwrap()).unwrap()
    }

    #[test]
    fn newest_record_wins_in_any_order() {
        let a = json!({
            "bookmarks": [
                {"id": "1", "updated": 10, "title": "vecchio"},
                {"id": "2", "updated": 30, "title": "resta"}
            ],
            "notes": [{"id": "n", "updated": 1}]
        });
        let b = json!({
            "bookmarks": [
                {"id": "3", "updated": 5},
                {"id": "2", "updated": 20, "title": "perde"},
                {"id": "1", "updated": 20, "title": "nuovo"}
            ],
            "future": [{"id": "x", "updated": 1.5, "libero": [1, 2]}]
        });
        let merged = merge(&a, &b, NOW).unwrap();
        assert_eq!(merged, merge(&b, &a, NOW).unwrap());
        assert_eq!(merged, merge(&merged, &a, NOW).unwrap());
        assert_eq!(
            merged,
            json!({
                "bookmarks": [
                    {"id": "1", "updated": 20, "title": "nuovo"},
                    {"id": "2", "updated": 30, "title": "resta"},
                    {"id": "3", "updated": 5}
                ],
                "notes": [{"id": "n", "updated": 1}],
                "future": [{"id": "x", "updated": 1.5, "libero": [1, 2]}]
            })
        );
    }

    #[test]
    fn ties_do_not_depend_on_the_side() {
        let a = json!({"c": [{"id": "1", "updated": NOW, "t": "a"}, {"id": "2", "updated": NOW}]});
        let b = json!({"c": [
            {"id": "1", "updated": NOW, "t": "b"},
            {"id": "2", "updated": NOW, "deleted": true}
        ]});
        let merged = merge(&a, &b, NOW).unwrap();
        assert_eq!(merged, merge(&b, &a, NOW).unwrap());
        assert_eq!(merged["c"][1]["deleted"], true);
    }

    #[test]
    fn tombstones_last_ninety_days() {
        let day = 86_400_000.0;
        let live = json!({"c": [{"id": "1", "updated": 1}, {"id": "2", "updated": 1}]});
        let dead = json!({"c": [
            {"id": "1", "updated": NOW - 89.0 * day, "deleted": true},
            {"id": "2", "updated": NOW - 91.0 * day, "deleted": true}
        ]});
        let merged = merge(&live, &dead, NOW).unwrap();
        // La lapide scaduta sparisce, ma non fa tornare il record più vecchio.
        assert_eq!(merged["c"].as_array().unwrap().len(), 1);
        assert_eq!(merged["c"][0]["deleted"], true);
        // Una modifica successiva alla cancellazione vince sulla lapide.
        let edited = json!({"c": [{"id": "1", "updated": NOW}]});
        assert!(!deleted(&merge(&dead, &edited, NOW).unwrap()["c"][0]));
    }

    #[test]
    fn invalid_records_are_not_dropped() {
        for bad in [
            json!([]),
            json!({"c": {}}),
            json!({"c": [1]}),
            json!({"c": [{"id": 1, "updated": 1}]}),
            json!({"c": [{"id": "", "updated": 1}]}),
            json!({"c": [{"id": "1", "updated": "ieri"}]}),
        ] {
            assert!(merge(&bad, &json!({}), NOW).is_err());
            assert!(merge(&json!({}), &bad, NOW).is_err());
        }
    }

    #[test]
    fn same_passphrase_opens_the_data() {
        let first = keys("https://example.org/a/", PASS);
        let second = keys("https://EXAMPLE.org/b/", &format!(" {PASS}\n"));
        assert_eq!(
            (&first.account, &first.token),
            (&second.account, &second.token)
        );
        assert_eq!((first.account.len(), first.token.len()), (32, 64));
        let data = json!({"c": [{"id": "1", "updated": 1, "t": "segretissimo"}]});
        let blob = seal(&first, &data).unwrap();
        assert_eq!(open(&second, &blob).unwrap(), data);
        assert!(!blob.windows(12).any(|w| w == b"segretissimo"));
        assert_ne!(blob, seal(&first, &data).unwrap());

        for other in [
            keys("https://example.org/", "un'altra passphrase"),
            keys("https://example.net/", PASS),
        ] {
            assert_ne!(first.account, other.account);
            assert_ne!(first.token, other.token);
            assert!(open(&other, &blob).is_err());
        }
        // Qualsiasi byte alterato o mancante deve essere rifiutato.
        for at in 0..blob.len() {
            let mut bad = blob.clone();
            bad[at] ^= 1;
            assert!(open(&first, &bad).is_err());
            assert!(open(&first, &blob[..at]).is_err());
        }
        let huge = json!({"c": "x".repeat(MAX_BLOB)});
        assert!(seal(&first, &huge).is_err());
    }

    #[test]
    fn address_rules() {
        let (url, key) = parse_address(" https://example.org/sync#abc-DEF_1 ").unwrap();
        assert_eq!(url.as_str(), "https://example.org/sync/");
        assert_eq!(key, "abc-DEF_1");
        let (url, _) = parse_address("https://example.org/s/index.php").unwrap();
        assert_eq!(url.as_str(), "https://example.org/s/index.php");
        assert!(parse_address("http://127.0.0.1:8080/").is_ok());
        for bad in [
            "http://example.org/",
            "http://127.0.0.1.example.org/",
            "ftp://example.org/",
            "file:///c:/x",
            "https://a:b@example.org/",
            "https://example.org/?a=1",
            "https://example.org/#a b",
            "example.org",
        ] {
            assert!(parse_address(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn configuration_never_contains_secrets() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("profilo");
        assert!(address(&root).is_none());
        assert!(sync(&root, json!({})).is_err());
        assert!(configure(&root, "https://example.org/", "corta").is_err());
        configure(&root, "https://example.org/s#registrazione-1", PASS).unwrap();
        assert_eq!(address(&root).as_deref(), Some("https://example.org/s/"));
        let raw = fs::read_to_string(root.join(FILE)).unwrap();
        let url = Url::parse("https://example.org/s/").unwrap();
        let master = master_key(&url, PASS).unwrap();
        for secret in [PASS, "registrazione-1", &STANDARD.encode(master)] {
            assert!(!raw.contains(secret));
        }
        let config = load(&root).unwrap();
        assert_eq!(config.registration, "registrazione-1");
        assert_eq!(config.keys.token, derive(&master).unwrap().token);
        disable(&root);
        assert!(address(&root).is_none());
    }

    #[test]
    fn redirects_are_not_followed() {
        let other = TcpListener::bind("127.0.0.1:0").unwrap();
        other.set_nonblocking(true).unwrap();
        let target = other.local_addr().unwrap();
        let first = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/", first.local_addr().unwrap());
        let server = std::thread::spawn(move || {
            let (mut stream, _) = first.accept().unwrap();
            let _ = stream.read(&mut [0; 4096]).unwrap();
            write!(
                stream,
                "HTTP/1.1 307 X\r\nLocation: http://{target}/\r\nContent-Length: 0\r\n\r\n"
            )
            .unwrap();
        });
        let dir = tempfile::tempdir().unwrap();
        configure(dir.path(), &url, PASS).unwrap();
        let error = sync(dir.path(), json!({})).unwrap_err();
        server.join().unwrap();
        assert!(error.contains("altro indirizzo"), "{error}");
        assert!(other.accept().is_err());
    }

    /// Prova contro il servizio PHP vero. `AEGIS_SYNC_TEST_URL` contiene uno o
    /// più indirizzi separati da virgola (processi diversi, stessa cartella
    /// dati), ognuno con la sua `#chiave-di-registrazione`.
    #[test]
    #[ignore = "richiede il servizio PHP avviato"]
    fn real_server() {
        let urls = std::env::var("AEGIS_SYNC_TEST_URL").expect("AEGIS_SYNC_TEST_URL");
        let urls: Vec<&str> = urls.split(',').collect();
        let mut random = [0; 16];
        SystemRandom::new().fill(&mut random).unwrap();
        let pass = hex(&random);
        let now = now_ms();
        let (a, b) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let (a, b) = (a.path(), b.path());

        // Senza chiave di registrazione l'account non nasce.
        let plain = urls[0].split('#').next().unwrap();
        configure(b, plain, &pass).unwrap();
        let error = sync(b, json!({})).unwrap_err();
        assert!(error.contains("Nessun account"), "{error}");

        // Il primo PC crea l'account, il secondo entra senza chiave.
        configure(a, urls[0], &pass).unwrap();
        let one = json!({"c": [{"id": "1", "updated": now, "t": "perché"}]});
        assert_eq!(sync(a, one.clone()).unwrap(), one);
        assert_eq!(sync(b, json!({})).unwrap(), one);

        // La cancellazione sul secondo arriva al primo.
        let dead = json!({"c": [{"id": "1", "updated": now + 1.0, "deleted": true}]});
        assert_eq!(sync(b, dead.clone()).unwrap(), dead);
        assert_eq!(sync(a, one).unwrap(), dead);

        // Versione vecchia rifiutata; ricaricare gli stessi dati non scrive.
        let config = load(a).unwrap();
        let http = client().unwrap();
        let before = download(&http, &config).unwrap();
        assert_eq!(before.version, 2);
        for base in [0, 1, 3] {
            let blob = seal(&config.keys, &json!({})).unwrap();
            let outcome = upload(&http, &config, base, blob).unwrap();
            assert!(matches!(outcome, Upload::Conflict));
        }

        // Token sbagliato rifiutato in lettura e in scrittura.
        let mut intruder = load(a).unwrap();
        intruder.keys.token = "0".repeat(64);
        assert!(download(&http, &intruder).is_err());
        assert!(upload(&http, &intruder, 2, vec![0; 64]).is_err());

        // Più PC insieme: nessun record deve andare perso.
        std::thread::scope(|scope| {
            for n in 0..5 {
                let (url, pass) = (urls[n % urls.len()], &pass);
                scope.spawn(move || {
                    let dir = tempfile::tempdir().unwrap();
                    configure(dir.path(), url, pass).unwrap();
                    for step in 0..4 {
                        let id = format!("pc{n}-{step}");
                        sync(dir.path(), json!({"c": [{"id": id, "updated": now}]})).unwrap();
                    }
                });
            }
        });
        let end = download(&http, &config).unwrap();
        assert_eq!(end.version, 22);
        assert_eq!(end.data["c"].as_array().unwrap().len(), 21);

        // Dati vicini al limite.
        let big =
            json!({"grande": [{"id": "g", "updated": now, "t": "x".repeat(MAX_BLOB - 5000)}]});
        sync(a, big.clone()).unwrap();
        assert_eq!(sync(b, json!({})).unwrap()["grande"], big["grande"]);
    }
}
