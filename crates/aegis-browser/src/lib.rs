#![forbid(unsafe_code)]
pub mod extensions;
pub mod net;
pub mod vault;
#[derive(Clone, Debug, Hash, Eq, PartialEq)]
pub struct Partition(String, String, String);
impl Partition {
    pub fn new(top: &reqwest::Url, frame: &reqwest::Url, origin: &reqwest::Url) -> Option<Self> {
        fn site(url: &reqwest::Url) -> Option<String> {
            let host = url.domain()?;
            Some(format!(
                "{}://{}",
                url.scheme(),
                psl::domain_str(host).unwrap_or(host)
            ))
        }
        origin.domain()?;
        Some(Self(
            site(top)?,
            site(frame)?,
            origin.origin().ascii_serialization(),
        ))
    }
}
