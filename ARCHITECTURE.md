# AegisBrowser 0.17.0

`main.rs` avvia il programma, `app.rs` tiene stato ed eventi, `commands.rs` i comandi tipizzati della barra, `page.rs` le viste. `popup.rs`, `blocker.rs`, `update.rs` e `session_mode.rs` contengono le funzioni omonime. La diagnostica (`qa.rs`) è compilata solo con la feature `qa`. Ogni finestra aggiuntiva è un processo separato sullo stesso profilo WebView2.

Il passaggio a schermo intero parte dall’evento ContainsFullScreenElementChanged del controllo WebView2 della scheda attiva. La finestra Tao usa il monitor corrente e conserva il posizionamento precedente. La WebView della barra viene nascosta e la pagina occupa l’intera area client. La modalità F11 e quella del documento sono distinte.

Risparmio memoria usa TrySuspend e Resume per le pagine inattive, dopo aver controllato scheda corrente, stato del lettore, visibilità del controllo nativo e presenza di audio. Il profilo della barra usa MemoryUsageTargetLevel, senza sospendere i timer. Gli esiti asincroni di sospensione vengono confrontati con la scheda attiva prima di applicarli. Il rilascio manuale elimina la WebView della sola scheda selezionata e cambia ID per evitare che eventi tardivi del documento precedente la modifichino.

## Interfaccia a margini

La WebView della barra copre tutta la finestra; le pagine stanno sopra, rientrate dei margini che `studio.js` comunica con `layoutChange` (colonna delle schede, barra dei preferiti, pannello laterale). Lo schermo diviso mostra due viste. Il pannello laterale è una vista con numero riservato (`studio::SIDE`), mai una scheda. Quando la barra apre un dialogo, `cover` nasconde le pagine. `studio.rs` contiene i comandi di queste funzioni, `bookmarks.rs` l'importazione, `speak.js` la lettura vocale, `sync.rs` la cifratura e lo scambio con `server/sync/index.php`.

## Applicazione distribuita su Windows

Il pacchetto creato da setup.iss installa il binario aegis-desktop con il nome aegis-browser.exe. Il workspace contiene anche una seconda applicazione sperimentale. I due programmi hanno dipendenze, renderer e regole di rete distinti.

| Componente | Responsabilità | Verifica |
| --- | --- | --- |
| aegis-desktop/src/main.rs | Finestra Tao, comandi JSON della barra, registro delle WebView Wry, navigazione HTTPS, eventi e ridimensionamento | Test Rust e diagnostica WebView2 |
| shell.html, app.js, tabs.js | Interfaccia locale, input, identificatori delle schede, destinazione richiesta e caricamento | check-shell.ps1 e layout.cjs |
| library.js e session.js | Preferiti, cronologia in memoria, ripristino delle schede alla riapertura e recupero dopo la chiusura | recovery.cjs e prova HTTPS |
| extensions.rs e styles/*.css | Generazione e verifica dei sedici pacchetti Manifest V3 inclusi, limitati al documento principale HTTPS. I selettori sono attivati da una maschera a sedici bit. | Test Rust, extensions.cjs e check-shell.ps1 -Release -Online |
| menu.js, panel.js, native_panel.rs | Menu HTML nelle schermate locali e WebView temporanea sopra le pagine web. Un token associa la risposta al menu attivo | Test Rust del modello e prova HTTPS |
| WebView2 | Rendering dei siti, JavaScript delle pagine, rete, cache, cookie e profilo | Prova di navigazione su example.org |
| tools.js, page_context.js | Puntine indipendenti dall’attivazione, menu pagina, lingua di destinazione e conferma per Google Traduttore | tools.cjs e check-shell.ps1 -Release -Translation |
| translation.rs, page_text.js, local_engine.js | Estrazione e ripristino dei nodi del documento, risorse locali e worker Bergamot | Test Rust, check-engine.cjs e check-shell.ps1 -Release -Translation |

Il motore locale si avvia alla prima traduzione. Le sei risorse in lang sono incorporate nel binario e servite dal protocollo locale dell’interfaccia. Ogni richiesta ha un identificatore e una scheda. I risultati si applicano ai nodi ancora connessi che contengono il testo atteso. I cambi di pagina invalidano il lavoro in corso. L’opzione Google, separata, apre un URL in una nuova scheda dopo la conferma dell’utente.

### Lettura DSA

reader.js salva i sette indici delle preferenze e la scelta automatica. Ogni scheda può avere una sola eccezione temporanea. Al termine del caricamento della pagina, la barra applica la configurazione effettiva attraverso il comando reading. reader.rs controlla numero, tipo e limiti degli indici. reader_style.js applica lo stesso foglio di stile costruito in memoria al documento oppure alla radice isolata dell’anteprima. La disattivazione rimuove il foglio e il carattere aggiunti da Aegis senza ripristinare copie del testo. Il file originale di OpenDyslexic viene incorporato nel programma e inviato alla pagina solo quando viene scelto questo carattere.

### Sessioni e strumenti

imports.rs indicizza i file di sessione nei profili Windows. Un indice della lista seleziona il file da leggere in un thread separato. Il parser Chromium ricostruisce le schede del registro SNSS. Firefox usa decompressione LZ4 con limite e deserializzazione dei soli campi utili. transfer.js gestisce selezione, copie nel profilo e riapertura progressiva. Le pagine web non hanno accesso a questi comandi.

actions.js e utilities.rs gestiscono gli strumenti richiesti dall’utente. Il codice QR è calcolato localmente. store.rs verifica l’origine, il percorso e l’identificativo della scheda del Chrome Web Store confrontandola con l’indirizzo della WebView attiva. Il collegamento a Chrome passa solo la pagina ufficiale, senza query e frammento. Il messaggio “Download interrupted” compariva dopo un clic lasciato al gestore dello Store. Nella pagina di dettaglio, page_context.js rileva il clic su Aggiungi e chiede ad Aegis di mostrare le opzioni disponibili. Il processo host verifica l’origine, la scheda attiva e l’ID di entrambe le destinazioni. Il messaggio proveniente dal sito non autorizza alcun download o installazione. L’utente sceglie separatamente se scaricare il pacchetto e se accettarne i permessi.

crx.rs riceve solo un ID di 32 caratteri da a a p. Interroga il servizio di aggiornamento di Google con la versione del runtime, usando solo HTTPS e una lista di host consentiti. Il verificatore segue [crx3.proto](https://chromium.googlesource.com/chromium/src/+/main/components/crx_file/crx3.proto) e [crx_verifier.cc](https://chromium.googlesource.com/chromium/src/+/main/components/crx_file/crx_verifier.cc). Richiede la firma del Web Store di produzione e quella della chiave corrispondente all’ID richiesto. Una rotazione della chiave del Web Store richiede un aggiornamento di Aegis. I pacchetti con sole firme sconosciute vengono rifiutati.

La cartella temporanea accetta fino a 15.000 voci e 384 MiB estratti con un limite di 128 MiB sul download e sul singolo file. Sono esclusi i percorsi Windows ambigui e la cartella riservata _metadata. Il manifest riceve la chiave pubblica verificata per conservare l’ID originale nel caricamento da cartella. Solo dopo l’approvazione dei permessi Aegis ricontrolla l’inventario SHA-256, pubblica la versione e la passa a WebView2. L’origine Store è registrata solo dopo la conferma dell’ID da parte del motore. Il percorso a impronta distinta evita modifiche ai file di un’installazione in uso. La disinstallazione non elimina le cartelle.

I popup espongono solo misure numeriche per il ridimensionamento. Quando una sola pagina HTTPS è aperta nel profilo, popup_tabs.js adatta le richieste di scheda attiva del popup. Filtra i risultati già visibili all’estensione con tabs.query. Non comunica URL dalla barra. In caso di ambiguità o permessi insufficienti lascia la risposta del motore. I service worker mantengono le API native. Il documento statico side_panel.default_path può essere aperto a destra, senza emulare le API di Chrome. L’apertura facoltativa in Chrome avviene con un profilo dedicato, un percorso di programma predefinito e una destinazione generata da un ID valido. Nessun parametro di avvio è ricevuto dal sito.

### Estensioni locali

All’avvio con estensioni attive, la barra e i menu usano il profilo WebView2 denominato AegisShell nella cartella dati PagesWithExtensions. Le pagine, i popup e le estensioni usano il profilo predefinito della stessa cartella. Questo consente di condividere i processi del motore e della grafica. Il costruttore Wry locale richiede che WebView2 accetti il profilo indicato. I pacchetti esterni non vengono mai registrati nel profilo della barra. I popup accettano solo l’origine chrome-extension del pacchetto selezionato. Gli stili interni usano fogli incorporati.

Senza estensioni attive all’avvio, la barra usa WebProfile. Al cambio di modalità shell_profile.rs apre per il tempo necessario una vista di sola lettura dell'interfaccia precedente. Copia in memoria le sole chiavi aegis.* della sua origine locale. Scrive il marcatore shell-shared-v1 solo dopo la verifica della copia, prima di caricare l’interfaccia. La copia precedente rimane sul disco. Una modifica alle estensioni durante la sessione può richiedere un secondo gruppo di processi fino al riavvio.

engine.rs applica opzioni identiche a tutte le viste del processo. Questa anteprima locale sperimenta --js-flags=--optimize-for-size, --disable-gpu e --process-per-site. Il file engine-standard le disattiva al successivo avvio. Le schede in pausa da cinque minuti vengono chiuse (`discardIdle` in tabs.js). Il supporto di queste opzioni può variare con WebView2.

aegis-extension-host contiene le chiamate COM WebView2. I callback ritornano al ciclo eventi Tao tramite dati di proprietà dell’app. Il menu filtra lo snapshot in base agli ID registrati da Aegis per escludere componenti di sistema. package.rs legge il manifest, verifica percorsi e limiti e passa alla barra solo dati serializzati. La conferma si riferisce alla cartella selezionata tramite il selettore di sistema. Al momento di installare, il manifest viene riletto e i campi usati per il consenso devono corrispondere. Il codice dei pacchetti locali dipende dalla fiducia dell’utente nella cartella.

bitwarden.rs limita il download a una release indicata in codice. Il digest riguarda l’intero ZIP. Il confronto con i file estratti avviene anche dopo la conferma. Non sono previste API di Aegis per leggere o conservare i dati della cassaforte.

### Ciclo di vita di una scheda

1. La barra crea un identificatore progressivo. Una nuova scheda locale o una scheda sospesa non richiede una WebView del sito.
2. La richiesta di navigazione imposta pending. La barra, la duplicazione e il recupero usano questa destinazione finché il browser comunica l'URL. Rust controlla l'indirizzo prima di aprirlo e filtra anche le navigazioni della WebView.
3. I messaggi di pagina riportano l'identificatore di origine. Gli eventi di una vista già rimossa vengono scartati. La barra aggiorna la cronologia di sessione alla fine del caricamento se abilitata. Il browser sottostante può conservare altri dati nel profilo.
4. La chiusura invalida il menu aperto e rimuove la vista. Quando la cronologia è attiva, Aegis conserva in memoria fino a 20 record con indirizzo, titolo, posizione, ora, stato fissato e zoom. La riapertura assegna nuovi identificatori. Il recupero collettivo attiva solo la prima scheda.
5. Il ripristino all'avvio è un'opzione separata. In localStorage vengono salvati gli indirizzi delle schede web aperte con titolo, stato fissato, zoom e indice attivo. I campi di ricerca delle nuove schede e l'elenco delle schede chiuse restano in memoria.

### Altri componenti del workspace

Il lettore aegis-browser usa egui, scraper e un client HTTPS proprio. Contiene anche prototipi per partizioni, archivi cifrati, lettura di manifest e dati di estensioni. Questi moduli non sono collegati alla navigazione desktop. La lettura di un manifest non implica la possibilità di eseguire un'estensione.

aegis-common e aegis-ipc definiscono i tipi del protocollo binario sperimentale. La codifica e decodifica usano il formato v1 a interi di dimensione fissa con limite di 1 MiB. Questo limite riguarda il protocollo bincode. La barra WebView2 usa un canale JSON separato che accetta i comandi locali della pagina dell'interfaccia.

## Proposta iniziale per un motore indipendente

Le sezioni seguenti conservano il progetto iniziale e il suo modello di minaccia per un futuro motore autonomo. La tabella indica gli obiettivi di quel progetto e il suo stato alla fase 1. Per l'applicazione Windows attuale valgono i componenti e i limiti descritti sopra.

### Phase 1 status and scope

This document defines the initial security boundary and the contracts implemented in `aegis-common` and `aegis-ipc`. It is not a claim that the browser, renderer, sandbox, or Chrome extension compatibility target is complete. Those components do not exist yet. “100% Chrome extension compatibility” is not a supportable engineering guarantee; it requires a defined Chrome version/API set and extensive compatibility testing. AegisBrowser will report compatibility by tested API and behavior.

## Security goals

* Keep renderer and extension processes untrusted; validate every IPC message and authorization at the privileged receiver.
* Separate browser control, network access, site renderers, GPU work, and extension execution into distinct processes as later phases implement them.
* Minimize ambient authority: renderer/extension messages carry requests, not authority to access files, sockets, or other sites.
* Fail closed when a required OS sandbox cannot be established. This is a future process-launcher requirement, not yet enforced by this phase.
* Keep secrets out of logs and minimize their lifetime in memory. Rust ownership alone does not guarantee erasure; the vault phase must address this explicitly.

## Assets and trust boundaries

Assets include profile credentials/cookies, browsing history, extension state, page contents, network identity, and browser integrity. Trust boundaries are: untrusted web content to renderer; renderer/extension to browser IPC; browser to network process; processes to OS/kernel; and browser to GPU driver. Web content, installed extensions, remote servers, malformed IPC, and GPU input are hostile. The OS kernel and compiled browser binary are trusted assumptions; compromise of either is outside this design's protection.

## Intended process model

The privileged browser process owns UI, profile policy, and authorization. A network process owns DNS and outbound requests. Renderer processes are assigned by site and have no direct network or persistent storage authority. GPU and extension-host processes are separately sandboxed. IPC is typed, versioned, bounded, and authenticated by process/channel setup; serialization does not itself authenticate a sender. Site-key derivation, channel authentication, OS sandboxes, crash recovery, and resource quotas remain unimplemented until later phases.

## Threats and mitigations

| Threat | Planned mitigation | Current status |
| --- | --- | --- |
| Crafted renderer IPC | Typed enums, bounded decoding, validation, receiver-side authorization | Message contracts started; transport policy pending |
| Cross-site data access | Per-site renderer and partition keys | Data types only; enforcement pending |
| SSRF/private-network access | Network-process destination policy after DNS resolution and redirect checks | Pending Phase 2 |
| DNS/network leakage | DoH-only resolver and network broker | Pending Phase 2 |
| Malicious extension | Isolated host, explicit permissions, narrow APIs | Pending Phases 5–6 |
| Archive traversal/bombs | Canonical path checks, size/count/ratio limits | Pending Phase 5 |
| Sandbox escape | OS-specific least privilege, fail-closed launch | Pending Phase 3 |
| Malicious GPU input/driver | GPU process isolation and validation | Pending Phases 3–4 |
| Profile theft | Encrypted vault and key derivation | Pending Phase 7 |
| Fingerprinting | Consistent privacy policy and API mediation | Pending Phase 4 |

## IPC contract rules

Messages use explicit protocol versions and request IDs. Payload strings and vectors have bounded sizes at deserialization boundaries. Receivers must reject unsupported versions, unknown capabilities, stale document IDs, unauthorized origins, and requests exceeding per-process quotas. Never deserialize untrusted data with unbounded allocation. Never infer authorization from a message's claimed process/site identity; bind identity to the OS-created channel. Replies must not expose filesystem paths, secrets, or privileged error details.

## Phase 1 acceptance

This phase provides workspace metadata, shared validated identifiers and error types, and typed IPC message envelopes. It does not launch processes or provide a secure transport. `cargo check`, `cargo clippy --workspace --all-targets -- -D warnings`, and `cargo test --workspace` are the local checks.
