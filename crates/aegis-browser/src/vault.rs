use argon2::Argon2;
use chacha20poly1305::{
    KeyInit, XChaCha20Poly1305,
    aead::{Aead, OsRng, rand_core::RngCore},
};
use zeroize::Zeroizing;
fn cipher(password: &[u8], salt: &[u8]) -> Result<XChaCha20Poly1305, &'static str> {
    if password.is_empty() {
        return Err("Password vuota");
    }
    let mut key = Zeroizing::new([0u8; 32]);
    Argon2::default()
        .hash_password_into(password, salt, key.as_mut())
        .map_err(|_| "Derivazione fallita")?;
    Ok(XChaCha20Poly1305::new((&*key).into()))
}
pub fn seal(password: &[u8], data: &[u8]) -> Result<Vec<u8>, &'static str> {
    let mut out = vec![0; 40];
    OsRng
        .try_fill_bytes(&mut out)
        .map_err(|_| "Entropia insufficiente")?;
    let encrypted = cipher(password, &out[..16])?
        .encrypt(out[16..].into(), data)
        .map_err(|_| "Cifratura fallita")?;
    out.extend(encrypted);
    Ok(out)
}
pub fn open(password: &[u8], data: &[u8]) -> Result<Zeroizing<Vec<u8>>, &'static str> {
    if data.len() < 56 {
        return Err("Archivio incompleto");
    }
    cipher(password, &data[..16])?
        .decrypt(data[16..40].into(), &data[40..])
        .map(Zeroizing::new)
        .map_err(|_| "Autenticazione fallita")
}
#[test]
fn authenticated() -> Result<(), &'static str> {
    let mut bytes = seal(b"password", b"data")?;
    assert_eq!(&**open(b"password", &bytes)?, b"data");
    bytes[40] ^= 1;
    assert!(open(b"password", &bytes).is_err());
    Ok(())
}
