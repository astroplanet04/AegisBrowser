//! Quali indirizzi si possono aprire: vale su tutti i sistemi.
use url::Url;

pub(crate) fn shell_origin(s: &str) -> bool {
    matches!(s, "http://aegis.localhost/" | "aegis://localhost/")
}

pub(crate) fn allowed(s: &str) -> bool {
    let Some((scheme, rest)) = s.split_once("://") else {
        return false;
    };
    let authority = rest.split(['/', '?', '#']).next().unwrap_or_default();
    if !scheme.eq_ignore_ascii_case("https")
        || authority.is_empty()
        || authority.contains('@')
        || s.contains('\\')
        || s.chars().any(|c| c.is_control() || c.is_whitespace())
    {
        return false;
    }
    Url::parse(s).is_ok_and(|u| {
        u.scheme() == "https"
            && u.host().is_some()
            && u.username().is_empty()
            && u.password().is_none()
    })
}
/// Indirizzo ricevuto da Windows o dalla riga di comando. HTTP diventa HTTPS.
pub(crate) fn external(value: &str) -> Option<String> {
    let url = match value.get(..7) {
        Some(prefix) if prefix.eq_ignore_ascii_case("http://") => {
            format!("https://{}", &value[7..])
        }
        _ => value.to_owned(),
    };
    allowed(&url).then_some(url)
}
