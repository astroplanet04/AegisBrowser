//! Popup, blocco delle richieste, download e permessi.
use std::{
    cell::{Cell, RefCell},
    collections::HashMap,
    path::PathBuf,
    rc::Rc,
    sync::atomic::{AtomicU64, Ordering},
    time::{Duration, Instant},
};
use webview2_com::{Microsoft::Web::WebView2::Win32::*, *};
use windows::Win32::Foundation::HGLOBAL;
use windows::Win32::System::Com::StructuredStorage::CreateStreamOnHGlobal;
use windows::Win32::System::Com::{IStream, STREAM_SEEK_SET};
use windows::core::{HSTRING, Interface, PWSTR, Result};
use wry::{WebView, WebViewExtWindows};

fn text(read: impl FnOnce(*mut PWSTR) -> Result<()>) -> Result<String> {
    let mut value = PWSTR::null();
    read(&mut value)?;
    Ok(take_pwstr(value))
}

/// Il controllo di un popup, da passare al thread che risponde a WebView2.
pub struct Handle(ICoreWebView2);
// SAFETY: il puntatore viene solo trasportato; Wry lo usa di nuovo sul thread
// dell'interfaccia, dove è stato creato.
unsafe impl Send for Handle {}
impl Handle {
    pub fn new(view: &WebView) -> Self {
        Self(view.webview())
    }
    pub fn into_inner(self) -> ICoreWebView2 {
        self.0
    }
}

/// `window.close()` chiamato dalla pagina.
pub fn on_close_requested(view: &WebView, close: impl Fn() + 'static) -> Result<()> {
    let handler = WindowCloseRequestedEventHandler::create(Box::new(move |_, _| {
        close();
        Ok(())
    }));
    let mut token = 0;
    // SAFETY: il controllo possiede il gestore sul proprio thread.
    unsafe {
        view.webview()
            .add_WindowCloseRequested(&handler, &mut token)
    }
}

/// Risponde 403 alle richieste per cui `blocked(richiesta, pagina)` è vero.
/// La navigazione principale non viene mai bloccata.
pub fn filter_requests(
    view: &WebView,
    blocked: impl Fn(&str, &str) -> bool + 'static,
) -> Result<()> {
    let webview = view.webview();
    let page = Rc::new(RefCell::new(String::new()));
    let top = page.clone();
    let navigation = NavigationStartingEventHandler::create(Box::new(move |_, args| {
        if let Some(args) = args {
            // SAFETY: l'argomento vale per la durata di questa chiamata.
            *top.borrow_mut() = text(|p| unsafe { args.Uri(p) })?;
        }
        Ok(())
    }));
    // SAFETY: l'ambiente si ottiene dal controllo sul suo thread.
    let environment = unsafe { webview.cast::<ICoreWebView2_2>()?.Environment()? };
    let request = WebResourceRequestedEventHandler::create(Box::new(move |_, args| {
        let Some(args) = args else { return Ok(()) };
        // SAFETY: richiesta e risposta vivono solo in questa chiamata.
        unsafe {
            let uri = {
                let request = args.Request()?;
                text(|p| request.Uri(p))?
            };
            let page = page.borrow();
            if uri != *page && blocked(&uri, &page) {
                let response = environment.CreateWebResourceResponse(
                    None,
                    403,
                    &HSTRING::from("Blocked"),
                    &HSTRING::new(),
                )?;
                args.SetResponse(&response)?;
            }
        }
        Ok(())
    }));
    let mut token = 0;
    // SAFETY: i gestori restano del controllo; i filtri coprono tutte le richieste.
    unsafe {
        webview.add_NavigationStarting(&navigation, &mut token)?;
        webview.AddWebResourceRequestedFilter(
            &HSTRING::from("*"),
            COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
        )?;
        webview.add_WebResourceRequested(&request, &mut token)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DownloadState {
    Running,
    Done,
    Failed,
}

#[derive(Debug, Clone)]
pub struct Download {
    pub key: u64,
    pub path: PathBuf,
    pub received: i64,
    pub total: i64,
    pub state: DownloadState,
}

thread_local! {
    static ACTIVE: RefCell<HashMap<u64, ICoreWebView2DownloadOperation>> = RefCell::default();
}
static NEXT: AtomicU64 = AtomicU64::new(1);

fn snapshot(key: u64, op: &ICoreWebView2DownloadOperation) -> Result<Download> {
    let mut received = 0;
    let mut total = 0;
    let mut state = COREWEBVIEW2_DOWNLOAD_STATE::default();
    // SAFETY: l'operazione appartiene a questo thread; le uscite sono locali.
    let path = unsafe {
        op.BytesReceived(&mut received)?;
        // Il totale può mancare: il server non sempre lo dichiara.
        let _ = op.TotalBytesToReceive(&mut total);
        op.State(&mut state)?;
        text(|p| op.ResultFilePath(p))?
    };
    Ok(Download {
        key,
        path: path.into(),
        received,
        total,
        state: match state {
            COREWEBVIEW2_DOWNLOAD_STATE_COMPLETED => DownloadState::Done,
            COREWEBVIEW2_DOWNLOAD_STATE_INTERRUPTED => DownloadState::Failed,
            _ => DownloadState::Running,
        },
    })
}

/// Segue i download senza nascondere il riquadro e gli avvisi di WebView2.
pub fn on_download(view: &WebView, report: impl Fn(Download) + 'static) -> Result<()> {
    let report = Rc::new(report);
    let handler = DownloadStartingEventHandler::create(Box::new(move |_, args| {
        let Some(args) = args else { return Ok(()) };
        // SAFETY: l'operazione e i suoi eventi restano su questo thread.
        unsafe {
            let op = args.DownloadOperation()?;
            let key = NEXT.fetch_add(1, Ordering::Relaxed);
            ACTIVE.with(|a| a.borrow_mut().insert(key, op.clone()));
            report(snapshot(key, &op)?);
            let progress = report.clone();
            let last = Cell::new(Instant::now());
            let bytes = BytesReceivedChangedEventHandler::create(Box::new(move |op, _| {
                if let Some(op) = op
                    && last.get().elapsed() > Duration::from_millis(500)
                {
                    last.set(Instant::now());
                    progress(snapshot(key, &op)?);
                }
                Ok(())
            }));
            let finished = report.clone();
            let state = StateChangedEventHandler::create(Box::new(move |op, _| {
                if let Some(op) = op {
                    let now = snapshot(key, &op)?;
                    if now.state != DownloadState::Running {
                        ACTIVE.with(|a| a.borrow_mut().remove(&key));
                    }
                    finished(now);
                }
                Ok(())
            }));
            let mut token = 0;
            op.add_BytesReceivedChanged(&bytes, &mut token)?;
            op.add_StateChanged(&state, &mut token)?;
        }
        Ok(())
    }));
    let mut token = 0;
    // SAFETY: il controllo possiede il gestore.
    unsafe {
        view.webview()
            .cast::<ICoreWebView2_4>()?
            .add_DownloadStarting(&handler, &mut token)
    }
}

pub fn cancel_download(key: u64) {
    if let Some(op) = ACTIVE.with(|a| a.borrow().get(&key).cloned()) {
        // SAFETY: stessa operazione, stesso thread.
        let _ = unsafe { op.Cancel() };
    }
}

#[derive(Debug, Clone)]
pub struct Permission {
    pub kind: i32,
    pub origin: String,
    pub allowed: bool,
}

fn profile(view: &WebView) -> Result<ICoreWebView2Profile4> {
    // SAFETY: Wry possiede il controllo e il chiamante è sul suo thread.
    unsafe { view.webview().cast::<ICoreWebView2_13>()?.Profile()?.cast() }
}

/// Le scelte salvate (consenti o blocca) del profilo di questa vista.
pub fn permissions(view: &WebView, done: impl FnOnce(Vec<Permission>) + 'static) -> Result<()> {
    let handler =
        GetNonDefaultPermissionSettingsCompletedHandler::create(Box::new(move |result, list| {
            let mut found = Vec::new();
            if result.is_ok()
                && let Some(list) = list
            {
                let mut count = 0;
                // SAFETY: indici di un elenco immutabile letto nella sua callback.
                unsafe {
                    list.Count(&mut count)?;
                    for index in 0..count {
                        let item = list.GetValueAtIndex(index)?;
                        let mut kind = COREWEBVIEW2_PERMISSION_KIND::default();
                        let mut state = COREWEBVIEW2_PERMISSION_STATE::default();
                        item.PermissionKind(&mut kind)?;
                        item.PermissionState(&mut state)?;
                        found.push(Permission {
                            kind: kind.0,
                            origin: text(|p| item.PermissionOrigin(p))?,
                            allowed: state == COREWEBVIEW2_PERMISSION_STATE_ALLOW,
                        });
                    }
                }
            }
            done(found);
            Ok(())
        }));
    // SAFETY: WebView2 trattiene il gestore fino alla risposta.
    unsafe { profile(view)?.GetNonDefaultPermissionSettings(&handler) }
}

/// Torna a «chiedi» per quel permesso e quel sito.
pub fn reset_permission(
    view: &WebView,
    kind: i32,
    origin: &str,
    done: impl FnOnce() + 'static,
) -> Result<()> {
    let handler = SetPermissionStateCompletedHandler::create(Box::new(move |_| {
        done();
        Ok(())
    }));
    // SAFETY: stringa valida durante la chiamata, gestore trattenuto da COM.
    unsafe {
        profile(view)?.SetPermissionState(
            COREWEBVIEW2_PERMISSION_KIND(kind),
            &HSTRING::from(origin),
            COREWEBVIEW2_PERMISSION_STATE_DEFAULT,
            &handler,
        )
    }
}

pub fn title(view: &WebView, into: &mut String) -> Result<()> {
    let webview = view.webview();
    // SAFETY: lettura sul thread del controllo.
    *into = text(|p| unsafe { webview.DocumentTitle(p) })?;
    Ok(())
}

/// Salvataggio password e compilazione dei moduli integrati in WebView2.
pub fn set_autofill(view: &WebView, on: bool) -> Result<()> {
    // SAFETY: impostazioni lette e scritte sul thread del controllo.
    unsafe {
        let settings = view
            .webview()
            .Settings()?
            .cast::<ICoreWebView2Settings4>()?;
        settings.SetIsPasswordAutosaveEnabled(on)?;
        settings.SetIsGeneralAutofillEnabled(on)
    }
}

/// Immagine JPEG di ciò che la pagina mostra ora.
pub fn capture(view: &WebView, done: impl FnOnce(Vec<u8>) + 'static) -> Result<()> {
    // SAFETY: il flusso in memoria vive finché la callback lo trattiene.
    let stream: IStream = unsafe { CreateStreamOnHGlobal(HGLOBAL::default(), true)? };
    let output = stream.clone();
    let handler = CapturePreviewCompletedHandler::create(Box::new(move |result| {
        if result.is_ok() {
            let mut bytes = Vec::new();
            let mut chunk = [0u8; 65536];
            // SAFETY: lettura in un buffer locale della dimensione dichiarata.
            unsafe {
                output.Seek(0, STREAM_SEEK_SET, None)?;
                while bytes.len() < 16 * 1024 * 1024 {
                    let mut read = 0u32;
                    let status = output.Read(
                        chunk.as_mut_ptr().cast(),
                        chunk.len() as u32,
                        Some(&mut read),
                    );
                    if status.is_err() || read == 0 {
                        break;
                    }
                    bytes.extend_from_slice(&chunk[..read as usize]);
                }
            }
            done(bytes);
        }
        Ok(())
    }));
    // SAFETY: WebView2 trattiene flusso e gestore fino alla risposta.
    unsafe {
        view.webview().CapturePreview(
            COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_JPEG,
            &stream,
            &handler,
        )
    }
}
