use serde::Deserialize;
#[derive(Deserialize)]
pub struct Manifest {
    pub manifest_version: u8,
    pub name: String,
    pub version: String,
    #[serde(default)]
    pub permissions: Vec<String>,
    #[serde(default)]
    pub host_permissions: Vec<String>,
}
pub fn inspect(bytes: &[u8]) -> Result<Manifest, &'static str> {
    if bytes.len() > 1048576 {
        return Err("Manifest troppo grande");
    }
    let m: Manifest = serde_json::from_slice(bytes).map_err(|_| "Manifest invalido")?;
    if !matches!(m.manifest_version, 2 | 3) || m.name.trim().is_empty() || m.version.is_empty() {
        return Err("Metadati incompatibili");
    }
    Ok(m)
}
#[derive(Default)]
pub struct Session(
    std::collections::HashMap<(aegis_common::ExtensionId, String), serde_json::Value>,
);
impl Session {
    pub fn set(
        &mut self,
        owner: aegis_common::ExtensionId,
        key: String,
        value: serde_json::Value,
    ) -> Option<serde_json::Value> {
        self.0.insert((owner, key), value)
    }
    pub fn get(&self, owner: &aegis_common::ExtensionId, key: &str) -> Option<&serde_json::Value> {
        self.0.get(&(owner.clone(), key.to_owned()))
    }
}
