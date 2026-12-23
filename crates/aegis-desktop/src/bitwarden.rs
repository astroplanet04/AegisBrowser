//! One explicit, version-pinned download. No remote installer, automatic updates
//! or user-controlled URL. Verify the whole archive before parsing it.
use crate::package::Package;
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{Cursor, Read},
    os::windows::fs::MetadataExt,
    path::{Path, PathBuf},
    time::Duration,
};
const URL: &str = "https://github.com/bitwarden/clients/releases/download/browser-v2026.11.1/bit-dist-chrome-2026.11.1.zip";
const DIGEST: &str = "d1e9400834d399b0d00cba86984f8e43feeaf008fb8c08fc010f9ed0f9da51fd";
const SIZE: u64 = 35_001_708;
const NET: &str = "Download di Bitwarden non riuscito. Controlla la rete e riprova.";
const INVALID: &str = "Verifica di Bitwarden non riuscita. Nessuna estensione installata.";
const LOCAL: &str = "La cartella di Bitwarden è incompleta o modificata. Verifica i file locali.";
pub fn folder(root: &Path) -> PathBuf {
    root.join("Bitwarden-Chrome-2026.11.1")
}
pub struct Verified {
    dir: PathBuf,
    zip: Vec<u8>,
}
impl Verified {
    pub fn download(root: &Path) -> Result<(Self, Package), &'static str> {
        let mut zip = Vec::new();
        reqwest::blocking::Client::builder()
            .https_only(true)
            .timeout(Duration::from_secs(90))
            .user_agent("AegisBrowser/0.13")
            .build()
            .map_err(|_| NET)?
            .get(URL)
            .send()
            .and_then(|r| r.error_for_status())
            .map_err(|_| NET)?
            .take(SIZE + 1)
            .read_to_end(&mut zip)
            .map_err(|_| NET)?;
        Self::prepare(root, zip)
    }
    fn prepare(root: &Path, zip: Vec<u8>) -> Result<(Self, Package), &'static str> {
        if zip.len() as u64 != SIZE || format!("{:x}", Sha256::digest(&zip)) != DIGEST {
            return Err(INVALID);
        }
        let dir = folder(root);
        if !dir.try_exists().map_err(|_| LOCAL)? {
            let staging = root.join(format!(
                "Bitwarden-{}-{}",
                std::process::id(),
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .map_err(|_| LOCAL)?
                    .as_nanos()
            ));
            fs::create_dir(&staging).map_err(|_| LOCAL)?;
            zip::ZipArchive::new(Cursor::new(&zip))
                .map_err(|_| INVALID)?
                .extract(&staging)
                .map_err(|_| LOCAL)?;
            fs::rename(staging, &dir).map_err(|_| LOCAL)?;
        }
        let blob = Self { dir, zip };
        if !blob.matches() {
            return Err(LOCAL);
        }
        let package = Package::read(blob.dir.clone())?;
        Ok((blob, package))
    }
    pub fn matches(&self) -> bool {
        self.check().unwrap_or(false)
    }
    fn check(&self) -> Option<bool> {
        // Also reject extra files, junctions and symlinks before reusing a previous download.
        let mut dirs = vec![self.dir.clone()];
        let mut count = 0;
        while let Some(dir) = dirs.pop() {
            if fs::symlink_metadata(&dir).ok()?.file_attributes() & 0x400 != 0 {
                return None;
            }
            for entry in fs::read_dir(dir).ok()? {
                let path = entry.ok()?.path();
                let meta = fs::symlink_metadata(&path).ok()?;
                if meta.file_attributes() & 0x400 != 0 {
                    return None;
                }
                if meta.is_dir() {
                    dirs.push(path)
                } else {
                    count += 1
                }
            }
        }
        let mut archive = zip::ZipArchive::new(Cursor::new(&self.zip)).ok()?;
        for i in 0..archive.len() {
            let mut item = archive.by_index(i).ok()?;
            if item.is_dir() {
                continue;
            }
            let path = self.dir.join(item.enclosed_name()?);
            if fs::metadata(&path).ok()?.len() != item.size() {
                return None;
            }
            let mut expected = Vec::new();
            item.read_to_end(&mut expected).ok()?;
            if fs::read(path).ok()? != expected {
                return None;
            }
            count -= 1;
        }
        Some(count == 0)
    }
}
#[cfg(test)]
mod tests {
    #[test]
    fn invalid_archive_is_never_extracted() {
        assert!(super::Verified::prepare(&std::env::temp_dir(), b"invalid".to_vec()).is_err())
    }
}
