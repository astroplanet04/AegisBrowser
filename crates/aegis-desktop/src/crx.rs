//! Public Chrome Web Store CRX3 downloads. Follow Chromium's crx3.proto and
//! components/crx_file/crx_verifier.cc. The publisher and developer must both
//! sign the same archive, and the developer's key must match the requested ID.
use crate::package::Package;
use base64::{Engine, engine::general_purpose::STANDARD};
use prost::Message;
use ring::signature;
use sha2::{Digest, Sha256};
use spki::{SubjectPublicKeyInfoRef, der::Decode};
use std::{
    collections::{BTreeMap, HashSet},
    fs,
    io::{Cursor, Read, Write},
    os::windows::fs::MetadataExt,
    path::{Path, PathBuf},
    time::Duration,
};
use url::Url;
type Reply<T> = Result<T, &'static str>;
const INVALID: &str = "Firma o identità del pacchetto non valida. Installazione bloccata.";
const LOCAL: &str = "Verifica dei file non riuscita. Controlla lo spazio disponibile e riprova.";
const NET: &str = "Il Web Store non ha restituito un pacchetto utilizzabile. Controlla il link e la connessione o apri la scheda in Chrome.";
const BADZIP: &str = "Archivio non valido o non compatibile con Windows.";
const LIMIT: &str = "Il pacchetto supera i limiti di dimensione di Aegis.";
const MAX: u64 = 128 * 1024 * 1024;
// Production publisher key, never the test key.
const PUBLISHER: &str = "61f7f2a6bfcf74cd0bc1fe2497cc9b04254c658f79f2145392867ea8366367cf";
#[derive(Clone, PartialEq, Message)]
struct Header {
    #[prost(message, repeated, tag = "2")]
    rsa: Vec<Proof>,
    #[prost(message, repeated, tag = "3")]
    ec: Vec<Proof>,
    #[prost(bytes = "vec", tag = "10000")]
    signed: Vec<u8>,
}
#[derive(Clone, PartialEq, Message)]
struct Proof {
    #[prost(bytes = "vec", tag = "1")]
    key: Vec<u8>,
    #[prost(bytes = "vec", tag = "2")]
    signature: Vec<u8>,
}
#[derive(Clone, PartialEq, Message)]
struct Signed {
    #[prost(bytes = "vec", tag = "1")]
    id: Vec<u8>,
}

fn verify<'a>(bytes: &'a [u8], id: &str) -> Reply<(&'a [u8], Vec<u8>)> {
    if !bytes.starts_with(b"Cr24\x03\0\0\0") || bytes.len() < 12 {
        return Err(INVALID);
    }
    let n = u32::from_le_bytes(bytes[8..12].try_into().map_err(|_| INVALID)?) as usize;
    if n == 0 || n > 1024 * 1024 || bytes.len() < 12 + n {
        return Err(INVALID);
    }
    let (header, zip) = bytes[12..].split_at(n);
    if !zip.starts_with(b"PK\x03\x04")
        || header
            .windows(4)
            .any(|s| s == b"PK\x05\x06" || s == b"PK\x06\x07")
    {
        return Err(INVALID);
    }
    let header = Header::decode(header).map_err(|_| INVALID)?;
    if header.rsa.len() + header.ec.len() > 16 {
        return Err(INVALID);
    }
    let signed = Signed::decode(header.signed.as_slice()).map_err(|_| INVALID)?;
    if signed.id.len() != 16 || crate::package::encode_id(&signed.id) != id {
        return Err(INVALID);
    }
    let mut msg = Vec::with_capacity(zip.len() + 20 + header.signed.len());
    msg.extend_from_slice(b"CRX3 SignedData\0");
    msg.extend_from_slice(&(header.signed.len() as u32).to_le_bytes());
    msg.extend_from_slice(&header.signed);
    msg.extend_from_slice(zip);
    let mut publisher = false;
    let mut developer = None;
    for (proof, rsa) in header
        .rsa
        .iter()
        .map(|p| (p, true))
        .chain(header.ec.iter().map(|p| (p, false)))
    {
        let hash = Sha256::digest(&proof.key);
        let store = format!("{hash:x}") == PUBLISHER;
        let key = SubjectPublicKeyInfoRef::from_der(&proof.key).map_err(|_| INVALID)?;
        let raw = key.subject_public_key.as_bytes().ok_or(INVALID)?;
        let algorithm: &dyn signature::VerificationAlgorithm = if rsa {
            if key.algorithm.oid.to_string() != "1.2.840.113549.1.1.1" {
                return Err(INVALID);
            }
            // Old listings can have 1024-bit developer keys. They must still
            // have the separate, pinned, modern Web Store publisher proof.
            &signature::RSA_PKCS1_1024_8192_SHA256_FOR_LEGACY_USE_ONLY
        } else {
            if key.algorithm.oid.to_string() != "1.2.840.10045.2.1"
                || key
                    .algorithm
                    .parameters_oid()
                    .map_err(|_| INVALID)?
                    .to_string()
                    != "1.2.840.10045.3.1.7"
            {
                return Err(INVALID);
            }
            &signature::ECDSA_P256_SHA256_ASN1
        };
        signature::UnparsedPublicKey::new(algorithm, raw)
            .verify(&msg, &proof.signature)
            .map_err(|_| INVALID)?;
        if store {
            publisher = true
        } else if hash[..16] == signed.id {
            developer = Some(proof.key.clone())
        }
    }
    if !publisher {
        return Err(INVALID);
    }
    Ok((zip, developer.ok_or(INVALID)?))
}

fn trusted(url: &Url) -> bool {
    url.scheme() == "https"
        && url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none()
        && matches!(
            url.host_str(),
            Some(
                "clients2.google.com"
                    | "clients2.googleusercontent.com"
                    | "chromewebstore.google.com"
            )
        )
}

fn fetch(id: &str) -> Reply<Vec<u8>> {
    if !crate::store::valid_id(id) {
        return Err(INVALID);
    }
    let version = wry::webview_version().map_err(|_| NET)?;
    let version = version.split_ascii_whitespace().next().ok_or(NET)?;
    if !version.split('.').all(|v| v.parse::<u32>().is_ok()) {
        return Err(NET);
    }
    let mut url = Url::parse("https://clients2.google.com/service/update2/crx").map_err(|_| NET)?;
    url.query_pairs_mut()
        .append_pair("response", "redirect")
        .append_pair("prodversion", version)
        .append_pair("acceptformat", "crx3")
        .append_pair("x", &format!("id={id}&installsource=ondemand&uc"));
    let client = reqwest::blocking::Client::builder()
        .https_only(true)
        .referer(false)
        .timeout(Duration::from_secs(120))
        .connect_timeout(Duration::from_secs(15))
        .redirect(reqwest::redirect::Policy::custom(|a| {
            if a.previous().len() < 5 && trusted(a.url()) {
                a.follow()
            } else {
                a.stop()
            }
        }))
        .user_agent(concat!("AegisBrowser/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|_| NET)?;
    let response = client.get(url).send().map_err(|_| NET)?;
    if response.status() != reqwest::StatusCode::OK || !trusted(response.url()) {
        return Err(NET);
    }
    if response.content_length().is_some_and(|s| s > MAX) {
        return Err(LIMIT);
    }
    let mut data = Vec::new();
    response
        .take(MAX + 1)
        .read_to_end(&mut data)
        .map_err(|_| NET)?;
    if data.len() as u64 > MAX {
        return Err(LIMIT);
    }
    Ok(data)
}

fn safe_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 512
        && name.split('/').count() <= 40
        && name.split('/').all(|segment| {
            let base = segment
                .split('.')
                .next()
                .unwrap_or("")
                .trim_end()
                .to_ascii_uppercase();
            !segment.is_empty()
                && !segment.ends_with(['.', ' '])
                && !segment
                    .chars()
                    .any(|c| c.is_control() || r#"\:*?"<>|"#.contains(c))
                && !matches!(
                    base.as_str(),
                    "CON" | "AUX" | "NUL" | "PRN" | "CONIN$" | "CONOUT$"
                )
                && !base
                    .strip_prefix("COM")
                    .or_else(|| base.strip_prefix("LPT"))
                    .is_some_and(|s| s.chars().count() == 1 && "0123456789¹²³".contains(s))
        })
}

// Chrome supplies this identity to its own installer. WebView2 loads unpacked
// folders and would otherwise derive a new, path-dependent ID instead.
fn manifest(data: &[u8], key: &[u8]) -> Reply<Vec<u8>> {
    if data.len() > 1_048_576 {
        return Err(LIMIT);
    }
    let mut m: serde_json::Value =
        serde_json::from_slice(data.strip_prefix(b"\xef\xbb\xbf").unwrap_or(data))
            .map_err(|_| BADZIP)?;
    if !m.is_object() || m.get("theme").is_some() || m.get("app").is_some() {
        return Err(
            "Aegis supporta estensioni Manifest V3. Temi e app richiedono un altro browser.",
        );
    }
    if let Some(existing) = m.get("key") {
        let compact = existing
            .as_str()
            .ok_or(INVALID)?
            .split_whitespace()
            .collect::<String>();
        if STANDARD.decode(compact).map_err(|_| INVALID)? != key {
            return Err(INVALID);
        }
    }
    m["key"] = STANDARD.encode(key).into();
    serde_json::to_vec(&m).map_err(|_| BADZIP)
}
type Inventory = BTreeMap<PathBuf, (u64, [u8; 32])>;
fn extract(dir: &Path, zip: &[u8], key: &[u8]) -> Reply<Inventory> {
    let mut archive = zip::ZipArchive::new(Cursor::new(zip)).map_err(|_| BADZIP)?;
    if archive.len() > 15000 {
        return Err(LIMIT);
    }
    let mut files = Inventory::new();
    let mut seen = HashSet::new();
    let mut left = 384 * 1024 * 1024u64;
    for i in 0..archive.len() {
        let mut item = archive.by_index(i).map_err(|_| BADZIP)?;
        let name = item.name().strip_suffix('/').unwrap_or(item.name());
        if !safe_name(name)
            || item.enclosed_name().is_none()
            || item.is_symlink()
            || !seen.insert(name.to_lowercase())
        {
            return Err(BADZIP);
        }
        // Reserved metadata is generated by Chrome, not extension code.
        if item.is_dir()
            || name
                .split('/')
                .next()
                .is_some_and(|v| v.eq_ignore_ascii_case("_metadata"))
        {
            continue;
        }
        let relative = PathBuf::from(name.replace('/', r"\"));
        let target = dir.join(&relative);
        if !target.starts_with(dir) {
            return Err(BADZIP);
        }
        let size = item.size();
        if size > MAX || size > left {
            return Err(LIMIT);
        }
        left -= size;
        let mut data = Vec::new();
        (&mut item)
            .take(size + 1)
            .read_to_end(&mut data)
            .map_err(|_| BADZIP)?;
        if data.len() as u64 != size {
            return Err(BADZIP);
        }
        if relative == Path::new("manifest.json") {
            data = manifest(&data, key)?
        }
        fs::create_dir_all(target.parent().ok_or(BADZIP)?).map_err(|_| LOCAL)?;
        fs::File::create_new(&target)
            .and_then(|mut f| f.write_all(&data))
            .map_err(|_| LOCAL)?;
        files.insert(relative, (data.len() as u64, Sha256::digest(&data).into()));
    }
    if !files.contains_key(Path::new("manifest.json")) {
        return Err(BADZIP);
    }
    Ok(files)
}

pub struct Verified {
    stage: tempfile::TempDir,
    target: PathBuf,
    files: Inventory,
}
impl Verified {
    pub fn download(root: &Path, id: &str) -> Reply<(Self, Package)> {
        Self::prepare(root, id, &fetch(id)?)
    }
    fn prepare(root: &Path, id: &str, data: &[u8]) -> Reply<(Self, Package)> {
        let (zip, key) = verify(data, id)?;
        let stage = tempfile::Builder::new()
            .prefix("store-review-")
            .tempdir_in(root)
            .map_err(|_| LOCAL)?;
        let files = extract(stage.path(), zip, &key)?;
        let digest = format!("{:x}", Sha256::digest(zip));
        let target = root.join(format!("Store-{id}-{}", &digest[..16]));
        let mut package = Package::read(stage.path().to_owned())?;
        if package.key_id.as_deref() != Some(id) {
            return Err(INVALID);
        }
        package.store_id = Some(id.to_owned());
        package.folder = target.clone();
        Ok((
            Self {
                stage,
                target,
                files,
            },
            package,
        ))
    }
    pub fn commit(self) -> bool {
        if self.check(self.stage.path()) != Some(true) {
            return false;
        }
        if matches!(self.target.try_exists(), Ok(false))
            && fs::rename(self.stage.path(), &self.target).is_err()
        {
            return false;
        }
        self.check(&self.target) == Some(true)
    }
    fn check(&self, dir: &Path) -> Option<bool> {
        let mut stack = vec![dir.to_owned()];
        let mut count = 0;
        while let Some(path) = stack.pop() {
            let info = fs::symlink_metadata(&path).ok()?;
            if info.file_attributes() & 0x400 != 0 {
                return None;
            }
            if info.is_dir() {
                for entry in fs::read_dir(path).ok()? {
                    stack.push(entry.ok()?.path())
                }
            } else {
                let (size, digest) = self.files.get(path.strip_prefix(dir).ok()?)?;
                if !info.is_file() || info.len() != *size {
                    return None;
                }
                let mut sha = Sha256::new();
                if std::io::copy(&mut fs::File::open(path).ok()?.take(*size + 1), &mut sha).ok()?
                    != *size
                    || sha.finalize()[..] != digest[..]
                {
                    return None;
                }
                count += 1;
            }
        }
        Some(count == self.files.len())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn windows_paths() {
        for n in [
            "../a",
            "/ab",
            r"x\a",
            "x/y:stream",
            "C:/evil",
            "a/COM1.js",
            "prn.txt",
            "a/LPT²",
            "a//b",
            "a. ",
            "a/./b",
            "a/.../x",
            "x\0",
            "dir/NUL.png",
            "dir/CON .css",
        ] {
            assert!(!safe_name(n), "{n}");
        }
        assert!(safe_name("locales/it-IT/My file (1).js"));
    }
    #[test]
    fn production_download_only() {
        for u in [
            "http://clients2.google.com/",
            "https://clients2.google.com.evil.example/",
            "https://evil@clients2.google.com/",
            "https://clients2.googleusercontent.com:9999/",
            "file:///c:/tmp",
        ] {
            assert!(!trusted(&Url::parse(u).unwrap()))
        }
        assert!(trusted(
            &Url::parse("https://clients2.googleusercontent.com/crx/").unwrap()
        ));
        assert!(manifest(br#"{"key":"bm90dGhlc2FtZQ=="}"#, b"signed").is_err());
    }
    #[test]
    fn bad_crx() {
        for s in [
            &b"not a crx"[..],
            b"Cr24\x03\0\0\0\xff\xff\xff\xff",
            b"Cr24\x02\0\0\0\0\0\0\0",
        ] {
            assert!(verify(s, "").is_err())
        }
    }
    #[test]
    #[ignore = "Uses real, public CRX3 archives in AEGIS_CRX_TESTS"]
    fn public_archives() {
        let folder = PathBuf::from(std::env::var_os("AEGIS_CRX_TESTS").unwrap());
        for id in [
            "eimadpbcbfnmbkopoojfekhnkhdbieeh",
            "aapbdbdomjkkjkaonfhkkikfgjllcleb",
            "nngceckbapebfimnlniiiahkandclblb",
            "ddkjiahejlhfcafbddmgiahcphecmpfh",
        ] {
            let mut data = fs::read(folder.join(format!("{id}.crx"))).unwrap();
            let temp = tempfile::tempdir().unwrap();
            let (verified, p) = Verified::prepare(temp.path(), id, &data).unwrap();
            println!(
                "{} {} · {} · {} files",
                p.name,
                p.version,
                id,
                verified.files.len()
            );
            assert!(!p.name.starts_with("__MSG_"));
            assert_eq!(p.store_id.as_deref(), Some(id));
            assert!(p.popup.is_some());
            assert!(!p.folder.exists());
            assert!(verified.commit());
            let (pending, _) = Verified::prepare(temp.path(), id, &data).unwrap();
            fs::write(p.folder.join("manifest.json"), "{}").unwrap();
            assert!(!pending.commit());
            assert!(verify(&data, "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa").is_err());
            let n = u32::from_le_bytes(data[8..12].try_into().unwrap()) as usize;
            let mut header = Header::decode(&data[12..12 + n]).unwrap();
            header.ec.clear();
            let mut no_publisher = data[..8].to_vec();
            no_publisher.extend_from_slice(&(header.encoded_len() as u32).to_le_bytes());
            header.encode(&mut no_publisher).unwrap();
            no_publisher.extend_from_slice(&data[12 + n..]);
            assert!(verify(&no_publisher, id).is_err());
            *data.last_mut().unwrap() ^= 1;
            assert!(verify(&data, id).is_err());
        }
    }
}
