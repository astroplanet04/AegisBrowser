//! Versione distribuita: la diagnostica non è compilata (feature `qa`).
use crate::{addons, app::App, commands::Op, imports};
use std::{io, path::Path, path::PathBuf, time::Instant};
use wry::WebView;

/// Mai raggiunta: i controlli che la chiamano richiedono un argomento di prova.
pub fn finish(_value: &str) {}

pub struct Qa {
    pub active: bool,
}
impl Qa {
    pub fn new() -> Self {
        Self { active: false }
    }
    pub fn online(&self) -> bool {
        false
    }
    pub fn extensions(&self) -> bool {
        false
    }
    pub fn checks_panel(&self) -> bool {
        false
    }
    pub fn profile_dir(&self) -> Option<PathBuf> {
        None
    }
    pub fn prepare(&self, _dir: &Path) -> io::Result<()> {
        Ok(())
    }
    pub fn configure(&self, _manager: &mut addons::Manager) {}
    pub fn timeout(&self, _probe: bool) -> Option<u64> {
        None
    }
    pub fn check_deadline(&self, _deadline: Instant) {}
    pub fn command(_app: &mut App, _op: Op, _id: u64, _value: &str) -> bool {
        false
    }
    pub fn after_update(&self, _ui: &WebView) {}
    pub fn panel(_app: &mut App, _token: u64, _index: i32) -> bool {
        false
    }
    pub fn panel_failed(&self) {}
    pub fn sources(&self) -> Option<Vec<imports::Source>> {
        None
    }
}
