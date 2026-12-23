//! Una sola istanza per profilo. La seconda copia passa l'indirizzo alla prima
//! su un socket locale, protetto da un codice casuale salvato nel profilo.
use ring::rand::{SecureRandom, SystemRandom};
use std::{
    fs::{self, File, OpenOptions},
    io::{self, BufRead, BufReader, Read, Write},
    net::{Ipv4Addr, TcpListener, TcpStream},
    os::windows::fs::OpenOptionsExt,
    path::Path,
    time::Duration,
};

const LOCK: &str = "instance.lock";
const ADDRESS: &str = "instance.addr";
const LIMIT: u64 = 8192;

pub struct Primary {
    // Il file resta aperto in esclusiva finché il processo è vivo.
    _lock: File,
    listener: TcpListener,
    token: String,
}

/// `Ok(None)` se un'altra istanza ha ricevuto il messaggio.
pub fn claim(root: &Path, url: Option<&str>) -> io::Result<Option<Primary>> {
    fs::create_dir_all(root)?;
    let lock = OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(false)
        .share_mode(0)
        .open(root.join(LOCK));
    match lock {
        Ok(lock) => {
            let mut bytes = [0u8; 24];
            SystemRandom::new()
                .fill(&mut bytes)
                .map_err(|_| io::Error::other("random"))?;
            let token: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
            let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
            let port = listener.local_addr()?.port();
            fs::write(root.join(ADDRESS), format!("{port} {token}"))?;
            Ok(Some(Primary {
                _lock: lock,
                listener,
                token,
            }))
        }
        // La prima istanza può essere ancora in avvio: riprova per qualche secondo.
        Err(error) => {
            for _ in 0..30 {
                if forward(root, url.unwrap_or_default()).is_ok() {
                    return Ok(None);
                }
                std::thread::sleep(Duration::from_millis(100));
            }
            Err(error)
        }
    }
}

fn forward(root: &Path, url: &str) -> io::Result<()> {
    let saved = fs::read_to_string(root.join(ADDRESS))?;
    let (port, token) = saved
        .split_once(' ')
        .ok_or_else(|| io::Error::other("address"))?;
    let port: u16 = port.parse().map_err(|_| io::Error::other("port"))?;
    let mut stream = TcpStream::connect((Ipv4Addr::LOCALHOST, port))?;
    stream.set_read_timeout(Some(Duration::from_secs(2)))?;
    write!(stream, "{token}\n{url}\n")?;
    let mut answer = [0u8; 2];
    stream.read_exact(&mut answer)?;
    Ok(())
}

impl Primary {
    /// Chiama `open` per ogni richiesta valida. Il testo può essere vuoto.
    pub fn listen(self, open: impl Fn(String) + Send + 'static) {
        std::thread::spawn(move || {
            let _lock = self._lock;
            for stream in self.listener.incoming().flatten() {
                if let Some(url) = receive(stream, &self.token) {
                    open(url);
                }
            }
        });
    }
}

fn receive(mut stream: TcpStream, token: &str) -> Option<String> {
    stream
        .set_read_timeout(Some(Duration::from_millis(500)))
        .ok()?;
    let mut lines = BufReader::new((&stream).take(LIMIT)).lines();
    if lines.next()?.ok()? != token {
        return None;
    }
    let url = lines.next()?.ok()?;
    stream.write_all(b"ok").ok()?;
    Some(url)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn second_copy_forwards_the_address() {
        let temp = tempfile::tempdir().unwrap();
        let first = claim(temp.path(), None).unwrap().unwrap();
        let (tx, rx) = std::sync::mpsc::channel();
        first.listen(move |url| tx.send(url).unwrap());
        assert!(
            claim(temp.path(), Some("https://example.org/"))
                .unwrap()
                .is_none()
        );
        assert_eq!(
            rx.recv_timeout(Duration::from_secs(3)).unwrap(),
            "https://example.org/"
        );
    }

    #[test]
    fn wrong_token_is_ignored() {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let mut client = TcpStream::connect(listener.local_addr().unwrap()).unwrap();
        client.write_all(b"wrong\nhttps://example.org/\n").unwrap();
        assert!(receive(listener.accept().unwrap().0, "secret").is_none());
    }
}
