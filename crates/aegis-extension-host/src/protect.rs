//! Cifratura DPAPI: solo lo stesso utente Windows può rileggere i dati.
use windows::Win32::Foundation::{HLOCAL, LocalFree};
use windows::Win32::Security::Cryptography::{
    CRYPT_INTEGER_BLOB, CRYPTPROTECT_UI_FORBIDDEN, CryptProtectData, CryptUnprotectData,
};
use windows::core::Result;

fn run(input: &[u8], seal: bool) -> Result<Vec<u8>> {
    let source = CRYPT_INTEGER_BLOB {
        cbData: input.len() as u32,
        pbData: input.as_ptr().cast_mut(),
    };
    let mut output = CRYPT_INTEGER_BLOB::default();
    // SAFETY: l'ingresso resta valido per la chiamata; l'uscita è allocata da
    // Windows, copiata subito e liberata con LocalFree.
    unsafe {
        if seal {
            CryptProtectData(
                &source,
                None,
                None,
                None,
                None,
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )?;
        } else {
            CryptUnprotectData(
                &source,
                None,
                None,
                None,
                None,
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )?;
        }
        let data = std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
        LocalFree(Some(HLOCAL(output.pbData.cast())));
        Ok(data)
    }
}

pub fn protect(plain: &[u8]) -> Result<Vec<u8>> {
    run(plain, true)
}

pub fn unprotect(sealed: &[u8]) -> Result<Vec<u8>> {
    run(sealed, false)
}

#[cfg(test)]
mod tests {
    #[test]
    fn round_trip() {
        let sealed = super::protect(b"chiave").unwrap();
        assert_ne!(sealed, b"chiave");
        assert_eq!(super::unprotect(&sealed).unwrap(), b"chiave");
    }
}
