use aegis_browser::{
    Partition,
    extensions::{Session, inspect},
};
use aegis_common::ExtensionId;
use reqwest::Url;
#[test]
fn isolation() -> Result<(), Box<dyn std::error::Error>> {
    let a = Url::parse("https://a.example.co.uk")?;
    let b = Url::parse("https://b.example.co.uk")?;
    let c = Url::parse("https://other.org")?;
    assert_eq!(Partition::new(&a, &c, &c), Partition::new(&b, &c, &c));
    assert_ne!(Partition::new(&a, &c, &c), Partition::new(&c, &c, &c));
    let mut store = Session::default();
    let owner = ExtensionId::new("one")?;
    store.set(owner.clone(), "key".into(), true.into());
    assert!(store.get(&owner, "key").is_some());
    assert!(store.get(&ExtensionId::new("two")?, "key").is_none());
    assert!(inspect(br#"{"manifest_version":3,"name":"Reader","version":"1"}"#).is_ok());
    Ok(())
}
