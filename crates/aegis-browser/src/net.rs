use reqwest::{Url, blocking::Client, redirect::Policy};
use std::{io::Read, net::Ipv4Addr, time::Duration};
type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
fn client(host: &str, ip: Ipv4Addr) -> Result<Client> {
    Ok(Client::builder()
        .no_proxy()
        .https_only(true)
        .redirect(Policy::none())
        .timeout(Duration::from_secs(12))
        .resolve(host, (ip, 443).into())
        .build()?)
}
fn public(ip: Ipv4Addr) -> bool {
    let [a, b, c, _] = ip.octets();
    !ip.is_private()
        && !ip.is_loopback()
        && !ip.is_link_local()
        && !ip.is_documentation()
        && a > 0
        && a < 224
        && !matches!(
            (a, b, c),
            (100, 64..=127, _) | (192, 0, 0) | (192, 88, 99) | (198, 18..=19, _)
        )
}
fn resolve(host: &str) -> Result<Ipv4Addr> {
    let mut data = Vec::new();
    client("cloudflare-dns.com", Ipv4Addr::new(1, 1, 1, 1))?
        .get("https://cloudflare-dns.com/dns-query")
        .query(&[("name", host), ("type", "A")])
        .header("accept", "application/dns-json")
        .send()?
        .error_for_status()?
        .take(65536)
        .read_to_end(&mut data)?;
    let v: serde_json::Value = serde_json::from_slice(&data)?;
    if v["Status"] != 0 {
        return Err("DNS fallito".into());
    }
    for row in v["Answer"].as_array().ok_or("DNS senza risposta")? {
        if row["type"] == 1 {
            let ip = row["data"].as_str().ok_or("DNS invalido")?.parse()?;
            if public(ip) {
                return Ok(ip);
            }
            return Err("Indirizzo riservato".into());
        }
    }
    Err("IPv4 assente".into())
}
pub fn clean(mut u: Url) -> Result<Url> {
    if u.scheme() != "https"
        || u.domain().is_none()
        || u.port().is_some()
        || !u.username().is_empty()
        || u.password().is_some()
    {
        return Err("Consentiti solo domini HTTPS sulla porta 443".into());
    }
    let pairs: Vec<_> = u
        .query_pairs()
        .filter(|(k, _)| {
            let key = k.to_ascii_lowercase();
            !key.starts_with("utm_") && !matches!(key.as_str(), "fbclid" | "gclid" | "msclkid")
        })
        .map(|(k, v)| (k.into_owned(), v.into_owned()))
        .collect();
    u.set_query(None);
    if !pairs.is_empty() {
        u.query_pairs_mut().extend_pairs(pairs);
    }
    u.set_fragment(None);
    Ok(u)
}
pub fn fetch(input: &str) -> Result<(Url, String)> {
    let mut u = Url::parse(input)?;
    for _ in 0..6 {
        u = clean(u)?;
        let host = u.domain().ok_or("Dominio assente")?;
        let response = client(host, resolve(host)?)?
            .get(u.clone())
            .header("User-Agent", "AegisBrowser/0.1")
            .send()?
            .error_for_status()?;
        if response.status().is_redirection() {
            u = u.join(
                response
                    .headers()
                    .get("location")
                    .ok_or("Redirect invalido")?
                    .to_str()?,
            )?;
            continue;
        }
        let mut data = Vec::new();
        response.take(2097153).read_to_end(&mut data)?;
        if data.len() > 2097152 {
            return Err("Pagina oltre 2 MiB".into());
        }
        return Ok((u, String::from_utf8_lossy(&data).into_owned()));
    }
    Err("Troppi redirect".into())
}
#[test]
fn boundaries() {
    for ip in [
        [127, 0, 0, 1],
        [10, 0, 0, 1],
        [169, 254, 169, 254],
        [100, 64, 0, 1],
    ] {
        assert!(!public(ip.into()))
    }
    assert!(public([1, 1, 1, 1].into()));
}
#[test]
fn tracking() -> Result<()> {
    assert_eq!(
        clean(Url::parse("https://example.org/?utm_source=a&q=b")?)?.as_str(),
        "https://example.org/?q=b"
    );
    assert!(clean(Url::parse("http://example.org")?).is_err());
    Ok(())
}
