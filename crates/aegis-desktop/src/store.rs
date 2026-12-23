//! Store URLs are parsed again in the browser process.
use std::path::PathBuf;
use url::Url;
pub fn valid_id(id: &str) -> bool {
    id.len() == 32 && id.bytes().all(|n| (b'a'..=b'p').contains(&n))
}
fn listing(url: &Url) -> Option<Url> {
    if url.scheme() != "https"
        || url.host_str() != Some("chromewebstore.google.com")
        || url.port().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return None;
    }
    let parts: Vec<_> = url.path_segments()?.filter(|v| !v.is_empty()).collect();
    let ["detail", ..] = parts.as_slice() else {
        return None;
    };
    let id = parts.last()?;
    if !(2..=3).contains(&parts.len()) || !valid_id(id) {
        return None;
    }
    let mut target = url.clone();
    target.set_query(None);
    target.set_fragment(None);
    Some(target)
}
// Treat the renderer as untrusted. Recheck both the requesting document and
// the current top-level URL before showing an offer in the trusted UI.
pub fn detail(raw: &str) -> Option<String> {
    let url = listing(&Url::parse(raw).ok()?)?;
    Some(url.path_segments()?.rfind(|v| !v.is_empty())?.to_owned())
}
fn chrome() -> Option<PathBuf> {
    ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"]
        .into_iter()
        .filter_map(std::env::var_os)
        .map(|dir| PathBuf::from(dir).join("Google/Chrome/Application/chrome.exe"))
        .find(|path| path.is_absolute() && path.is_file())
}
pub fn open(view: &wry::WebView, expected: &str) -> bool {
    let Some(target) = view
        .url()
        .ok()
        .and_then(|u| Url::parse(&u).ok())
        .and_then(|u| listing(&u))
    else {
        return false;
    };
    if Url::parse(expected).ok().and_then(|u| listing(&u)).as_ref() != Some(&target) {
        return false;
    }
    let Some(binary) = chrome() else { return false };
    std::process::Command::new(binary)
        .arg(target.as_str())
        .spawn()
        .is_ok()
}
// An explicit escape hatch for APIs WebView2 cannot host. This opens a
// separate browser with a separate user-data directory, never the default profile.
fn destination(id: &str) -> Option<String> {
    if id.is_empty() {
        Some("chrome://extensions/".to_owned())
    } else if valid_id(id) {
        Some(format!("https://chromewebstore.google.com/detail/{id}"))
    } else {
        None
    }
}
pub fn isolated_chrome(root: &std::path::Path, id: &str) -> bool {
    let (Some(binary), Some(url), Some(parent)) = (chrome(), destination(id), root.parent()) else {
        return false;
    };
    let profile = parent.join("ChromeProfile");
    if !profile.is_absolute() {
        return false;
    }
    let mut arg = std::ffi::OsString::from("--user-data-dir=");
    arg.push(profile);
    std::process::Command::new(binary)
        .arg(arg)
        .args([
            "--no-first-run",
            "--no-default-browser-check",
            "--new-window",
        ])
        .arg(url)
        .spawn()
        .is_ok()
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn store_only() {
        let id = "nngceckbapebfimnlniiiahkandclblb";
        let link =
            format!("https://chromewebstore.google.com/detail/bitwarden-password-manage/{id}");
        assert_eq!(
            listing(&Url::parse(&(link.clone() + "?hl=it#help")).unwrap())
                .unwrap()
                .as_str(),
            link
        );
        assert_eq!(detail(&format!("{link}?hl=it#review")).as_deref(), Some(id));
        assert_eq!(detail(&format!("{link}/?hl=it")).as_deref(), Some(id));
        assert!(destination("--user-data-dir=test").is_none());
        assert!(destination("https://example.org").is_none());
        assert!(destination(id).unwrap().ends_with(id));
        assert_eq!(destination("").as_deref(), Some("chrome://extensions/"));
        assert_eq!(
            detail(&format!("https://chromewebstore.google.com/detail/{id}")).as_deref(),
            Some(id)
        );
        for invalid in [
            link.replace(".com", ".com.example.org"),
            link.replace("https:", "http:"),
            link.replace(id, "anything"),
            link.replace("detail", "other"),
            link.replace("/detail/", "/detail/sub/extra/"),
            link.replace("https://", "https://fake@"),
            link.replace(id, "abc"),
            link.replace(".com", ".com:8433"),
        ] {
            assert!(listing(&Url::parse(&invalid).unwrap()).is_none());
        }
    }
}
