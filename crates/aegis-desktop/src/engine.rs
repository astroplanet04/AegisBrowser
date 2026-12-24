//! All child controls sharing a user data folder need matching startup options.
//! Never build switches from web content, paths or preference strings.
use std::{io, path::Path, sync::OnceLock};
use wry::{WebContext, WebViewBuilder, WebViewBuilderExtWindows};

static COMPACT: OnceLock<bool> = OnceLock::new();

pub fn start(standard: &Path) {
    COMPACT.get_or_init(|| !standard.is_file());
}

pub fn save(standard: &Path, compact: bool) -> io::Result<()> {
    if compact {
        match std::fs::remove_file(standard) {
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
            result => result,
        }
    } else {
        std::fs::write(standard, [])
    }
}

pub fn status(standard: &Path, failed: bool) -> String {
    let active = COMPACT.get().copied().unwrap_or_default();
    format!("engineStatus({active},{},{failed})", !standard.is_file())
}

pub fn builder(ctx: &mut WebContext) -> WebViewBuilder<'_> {
    let args = if COMPACT.get() == Some(&true) {
        // Il minimo di RAM: niente processo grafico pesante, un renderer per sito
        // e meno codice conservato da V8. Video e WebGL passano alla CPU.
        "--js-flags=--optimize-for-size --disable-gpu --process-per-site"
    } else {
        ""
    };
    WebViewBuilder::new_with_web_context(ctx)
        .with_browser_extensions_enabled(true)
        .with_additional_browser_args(args)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn preference_round_trip() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("engine-standard");
        save(&path, false).unwrap();
        assert!(path.is_file());
        save(&path, true).unwrap();
        save(&path, true).unwrap();
        assert!(!path.exists());
    }
}
