#![forbid(unsafe_code)]
use std::{env, fs, path::PathBuf, process::Command};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    if env::var("TARGET")? != "x86_64-pc-windows-gnu" {
        return Ok(());
    }
    println!("cargo:rerun-if-changed=../../installer/aegis.ico");
    println!("cargo:rerun-if-changed=build.rs");
    let dir = PathBuf::from(env::var("OUT_DIR")?);
    let icon = fs::canonicalize("../../installer/aegis.ico")?;
    fs::copy(icon, dir.join("aegis.ico"))?;
    let ver = env::var("CARGO_PKG_VERSION")?;
    let parts = ver.replace('.', ",");
    let rc = format!(
        r#"1 ICON "aegis.ico"
1 VERSIONINFO
FILEVERSION {parts},0
PRODUCTVERSION {parts},0
FILETYPE 1
BEGIN
 BLOCK "StringFileInfo"
 BEGIN
  BLOCK "041004b0"
  BEGIN
   VALUE "FileDescription", "AegisBrowser"
   VALUE "ProductName", "AegisBrowser"
   VALUE "FileVersion", "{ver}"
   VALUE "ProductVersion", "{ver}"
   VALUE "OriginalFilename", "aegis-browser.exe"
  END
 END
 BLOCK "VarFileInfo"
 BEGIN
  VALUE "Translation", 0x410, 1200
 END
END
"#
    );
    fs::write(dir.join("app.rc"), rc)?;
    let result = Command::new("windres")
        .current_dir(&dir)
        .args(["-i", "app.rc", "-O", "coff", "-o", "app.o"])
        .status()?;
    if !result.success() {
        return Err("Unable to compile Windows resources".into());
    }
    println!(
        "cargo:rustc-link-arg-bin=aegis-desktop={}",
        dir.join("app.o").display()
    );
    Ok(())
}
