//! Packaged MV3 style sheets. Wry loads every folder under its configured path,
//! so never point it at Downloads or at a general user-selected directory.
use std::{
    fs, io,
    path::{Path, PathBuf},
};

const STYLES: [(&str, &str); 16] = [
    ("links", include_str!("styles/links.css")),
    ("reading", include_str!("styles/reading.css")),
    ("motion", include_str!("styles/motion.css")),
    ("focus", include_str!("styles/focus.css")),
    ("night", include_str!("styles/night.css")),
    ("warm", include_str!("styles/warm.css")),
    ("mono", include_str!("styles/mono.css")),
    ("large", include_str!("styles/large.css")),
    ("column", include_str!("styles/column.css")),
    ("images", include_str!("styles/images.css")),
    ("ads", include_str!("styles/ads.css")),
    ("cinema", include_str!("styles/cinema.css")),
    ("font", include_str!("styles/font.css")),
    ("wrap", include_str!("styles/wrap.css")),
    ("printlinks", include_str!("styles/printlinks.css")),
    ("contrast", include_str!("styles/contrast.css")),
];
fn manifest(name: &str) -> String {
    serde_json::json!({
    "name":format!("Aegis • {name}"),"version":"1.0.0","manifest_version":3,
    "content_scripts":[{"matches":["https://*/*"],"css":["style.css"],"run_at":"document_start"}]
    })
    .to_string()
}

fn directory(path: &Path) -> io::Result<()> {
    fs::create_dir_all(path)?;
    if !fs::symlink_metadata(path)?.is_dir() {
        return Err(io::ErrorKind::InvalidData.into());
    }
    Ok(())
}
fn check_file(path: &Path, content: &str) -> io::Result<()> {
    use io::Write;
    match fs::File::create_new(path) {
        Ok(mut f) => f.write_all(content.as_bytes())?,
        Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {}
        Err(e) => return Err(e),
    }
    let meta = fs::symlink_metadata(path)?;
    if !meta.is_file()
        || meta.len() != content.len() as u64
        || fs::read(path)? != content.as_bytes()
    {
        return Err(io::ErrorKind::InvalidData.into());
    }
    Ok(())
}

pub fn prepare(profile: &Path) -> io::Result<PathBuf> {
    let root = profile.join("AegisStyles-v1");
    directory(&root)?;
    for (name, css) in STYLES {
        let dir = root.join(name);
        directory(&dir)?;
        check_file(&dir.join("manifest.json"), &manifest(name))?;
        check_file(&dir.join("style.css"), css)?;
        if fs::read_dir(dir)?.count() != 2 {
            return Err(io::ErrorKind::InvalidData.into());
        }
    }
    if fs::read_dir(&root)?.count() != STYLES.len() {
        return Err(io::ErrorKind::InvalidData.into());
    }
    Ok(root)
}

// The third-party profile has a separate inventory. Apply the same bundled
// CSS without registering the sixteen internal packages as user extensions.
pub fn page_styles() -> String {
    let css = STYLES
        .iter()
        .map(|(_, css)| *css)
        .collect::<Vec<_>>()
        .join("\n");
    format!(
        "(()=>{{const key=Symbol.for('aegis.bundled.styles');if(document[key])return;const sheet=new CSSStyleSheet();sheet.replaceSync({});document.adoptedStyleSheets=[...document.adoptedStyleSheets,sheet];document[key]=sheet}})()",
        serde_json::json!(css)
    )
}

// Only a bounded numeric mask crosses the UI boundary. No page receives host IPC.
pub fn apply(mask: u16) -> String {
    let mut script = String::new();
    for (i, (name, _)) in STYLES.iter().enumerate() {
        let active = mask & (1 << i) != 0;
        script.push_str(&format!(
            "document.documentElement?.toggleAttribute('data-aegis-{name}',{active});"
        ));
    }
    script
}
// Read the computed style set by each actual extension, without altering the page.
#[cfg_attr(not(feature = "qa"), allow(dead_code))]
pub const PROBE: &str = r#"["links","reading","motion","focus","night","warm","mono","large","column","images","ads","cinema","font","wrap","printlinks","contrast"].reduce((mask,n,i)=>
  mask | ((getComputedStyle(document.documentElement).getPropertyValue('--aegis-'+n).trim()==='1') << i),0)"#;

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn styles_only_no_script_or_privileged_origin() {
        for (name, css) in STYLES {
            let m: serde_json::Value = serde_json::from_str(&manifest(name)).unwrap();
            assert_eq!(m["manifest_version"], 3);
            assert_eq!(
                m["content_scripts"][0]["matches"],
                serde_json::json!(["https://*/*"])
            );
            assert!(m.get("permissions").is_none());
            assert!(m["content_scripts"][0].get("js").is_none());
            assert!(css.contains(&format!("data-aegis-{name}")));
            assert!(!css.contains("url(") && !css.contains("@import"));
        }
    }
    #[test]
    fn only_embedded_extensions_in_folder() {
        let base = std::env::temp_dir().join(format!(
            "Aegis-css-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir(&base).unwrap();
        let p = prepare(&base).unwrap();
        assert_eq!(prepare(&base).unwrap(), p);
        fs::write(p.join("other.txt"), "test").unwrap();
        assert!(prepare(&base).is_err());
        fs::remove_file(p.join("other.txt")).unwrap();
        fs::write(p.join("links/style.css"), "test").unwrap();
        assert!(prepare(&base).is_err());
        assert_eq!(
            fs::read_to_string(p.join("links/style.css")).unwrap(),
            "test"
        );
        fs::remove_dir_all(base).unwrap()
    }
}
