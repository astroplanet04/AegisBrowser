//! Protezione dei segreti senza DPAPI: AES-256-GCM con una chiave casuale tenuta
//! in un file leggibile solo dall'utente. Protegge da copie del solo file di
//! configurazione, non da un programma che gira con lo stesso account.
use ring::{
    aead::{AES_256_GCM, Aad, LessSafeKey, NONCE_LEN, Nonce, UnboundKey},
    rand::{SecureRandom, SystemRandom},
};
use std::{fs, io, io::Write, path::PathBuf};

fn key_file() -> PathBuf {
    crate::data_dir().join("device.key")
}

fn key() -> io::Result<LessSafeKey> {
    let path = key_file();
    let raw = match fs::read(&path) {
        Ok(raw) => raw,
        Err(error) if error.kind() == io::ErrorKind::NotFound => create(&path)?,
        Err(error) => return Err(error),
    };
    let key = UnboundKey::new(&AES_256_GCM, &raw).map_err(|_| broken())?;
    Ok(LessSafeKey::new(key))
}

fn create(path: &PathBuf) -> io::Result<Vec<u8>> {
    let mut raw = vec![0; 32];
    SystemRandom::new().fill(&mut raw).map_err(|_| broken())?;
    if let Some(folder) = path.parent() {
        fs::create_dir_all(folder)?;
    }
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    match options.open(path) {
        Ok(mut file) => {
            file.write_all(&raw)?;
            Ok(raw)
        }
        // Creata nel frattempo da un'altra finestra: vale quella.
        Err(error) if error.kind() == io::ErrorKind::AlreadyExists => fs::read(path),
        Err(error) => Err(error),
    }
}

fn broken() -> io::Error {
    io::Error::other("chiave di protezione non valida")
}

pub fn protect(secret: &[u8]) -> io::Result<Vec<u8>> {
    let mut nonce = [0; NONCE_LEN];
    SystemRandom::new().fill(&mut nonce).map_err(|_| broken())?;
    let mut sealed = secret.to_vec();
    key()?
        .seal_in_place_append_tag(
            Nonce::assume_unique_for_key(nonce),
            Aad::empty(),
            &mut sealed,
        )
        .map_err(|_| broken())?;
    Ok([nonce.to_vec(), sealed].concat())
}

pub fn unprotect(data: &[u8]) -> io::Result<Vec<u8>> {
    let (nonce, sealed) = data.split_first_chunk::<NONCE_LEN>().ok_or_else(broken)?;
    let mut body = sealed.to_vec();
    let plain = key()?
        .open_in_place(
            Nonce::assume_unique_for_key(*nonce),
            Aad::empty(),
            &mut body,
        )
        .map_err(|_| broken())?;
    Ok(plain.to_vec())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trip_and_tampering() {
        let sealed = protect(b"segreto").unwrap();
        assert_ne!(sealed, b"segreto");
        assert_eq!(unprotect(&sealed).unwrap(), b"segreto");
        let mut other = sealed.clone();
        *other.last_mut().unwrap() ^= 1;
        assert!(unprotect(&other).is_err());
    }
}
