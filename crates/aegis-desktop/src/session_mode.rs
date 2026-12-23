//! Finestra principale, finestra aggiuntiva o privata: ognuna è un processo.
use std::{
    fs::{self, File, OpenOptions},
    io,
    os::windows::fs::OpenOptionsExt,
    path::{Path, PathBuf},
    process::Command,
};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Mode {
    Primary,
    /// Condivide il profilo (cookie, preferiti) ma non salva le schede aperte.
    Window,
    /// Profilo usa e getta, cancellato dopo la chiusura.
    Private,
}

impl Mode {
    pub fn from_args(args: &[String]) -> Self {
        if args.iter().any(|a| a == "--private") {
            Self::Private
        } else if args.iter().any(|a| a == "--window") {
            Self::Window
        } else {
            Self::Primary
        }
    }
    pub fn name(self) -> &'static str {
        match self {
            Self::Primary => "",
            Self::Window => "window",
            Self::Private => "private",
        }
    }
}

const PREFIX: &str = "Private-";
const LOCK: &str = "private.lock";

fn lock(dir: &Path) -> io::Result<File> {
    OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(false)
        .share_mode(0)
        .open(dir.join(LOCK))
}

/// Cartella nuova per una finestra privata. Il file va tenuto aperto finché vive.
pub fn private_profile(root: &Path) -> io::Result<(PathBuf, File)> {
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_nanos());
    let dir = root.join(format!("{PREFIX}{}-{stamp}", std::process::id()));
    fs::create_dir_all(&dir)?;
    let held = lock(&dir)?;
    Ok((dir, held))
}

/// Cancella i profili privati chiusi. Quelli in uso hanno il file bloccato.
pub fn clean_private(root: &Path) {
    let Ok(entries) = fs::read_dir(root) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if !entry.file_name().to_string_lossy().starts_with(PREFIX)
            || !entry.file_type().is_ok_and(|t| t.is_dir())
        {
            continue;
        }
        let free = lock(&path);
        if free.is_ok() {
            drop(free);
            let _ = fs::remove_dir_all(&path);
        }
    }
}

/// Apre un'altra finestra di Aegis. L'indirizzo è già stato controllato.
pub fn spawn(mode: Mode, url: Option<&str>) -> io::Result<()> {
    let mut command = Command::new(std::env::current_exe()?);
    command.arg(match mode {
        Mode::Private => "--private",
        _ => "--window",
    });
    if let Some(url) = url {
        command.arg(url);
    }
    command.spawn().map(drop)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cleanup_spares_open_private_windows() {
        let temp = tempfile::tempdir().unwrap();
        let (open, held) = private_profile(temp.path()).unwrap();
        let closed = temp.path().join("Private-old");
        fs::create_dir_all(&closed).unwrap();
        let keep = temp.path().join("WebProfile");
        fs::create_dir_all(&keep).unwrap();
        clean_private(temp.path());
        assert!(open.exists() && keep.exists() && !closed.exists());
        drop(held);
        clean_private(temp.path());
        assert!(!open.exists());
    }
}
