# AegisBrowser 0.16.0

Browser per Windows scritto in Rust su Microsoft Edge WebView2: schede verticali, gruppi, schermo diviso, pannello laterale, blocco dei tracciatori, traduzione sul PC e lettura DSA.

**[Scarica l’ultima versione](https://github.com/astroplanet04/AegisBrowser/releases/latest)** · [Architettura](ARCHITECTURE.md) · [Licenza](LICENSE)

## Installazione

Su Windows x64 apri AegisBrowser-Setup.exe. L’installatore non è firmato: Windows SmartScreen può chiedere conferma. Richiede Microsoft Edge WebView2 Runtime. Chiudi la finestra della versione precedente prima di aggiornarla. L'installazione nello stesso percorso mantiene il profilo.

## Navigazione

- Usa il menu ⋮ per aprire la cronologia, gestire i preferiti, stampare o cambiare lo zoom della scheda.
- La freccia in alto a sinistra cerca tra le schede. Puoi trascinarle per riordinarle. Il clic destro permette di fissarle o duplicarle. Il clic centrale chiude la scheda.
- Con il focus sulla fila di schede, usa le frecce sinistra e destra per cambiare scheda, Home e Fine per passare alla prima o all'ultima e Canc per chiudere quella selezionata.
- La stella aggiunge o rimuove un preferito. Dall'icona del libro puoi modificarne il titolo e l'indirizzo.
- Per aggiungere un collegamento apri una nuova scheda e scegli Aggiungi. Puoi tenerne fino a sei. Fai clic destro sul collegamento per modificarlo.
- Scegli Personalizza per cambiare sfondo, tema e motore di ricerca. Puoi nascondere la fila di collegamenti oppure usare la tinta unita.
- Per cambiare motore dalla nuova scheda, apri la freccia accanto alla lente. La scelta vale anche per la barra degli indirizzi.
- Durante il caricamento il pulsante Ricarica diventa una X. Usalo per interrompere la richiesta. La linea sotto alla barra indica che la pagina si sta caricando.
- `Ctrl+T`, `Ctrl+W`, `Ctrl+L`, `Ctrl+D`, `Ctrl+H`, `Ctrl+Tab`, `Ctrl+1…9`, `Ctrl+Maiusc+T` e `Ctrl+Maiusc+A` funzionano anche con il focus su un sito. `Ctrl+R`, `Ctrl+F` e `Ctrl+P` restano a WebView2.
- I popup con dimensioni proprie, come gli accessi con un altro account, si aprono in una finestra separata collegata alla pagina. Gli altri link diventano schede.
- Riaprendo Aegis, o aprendo un link da un altro programma, torna in primo piano la finestra principale. Per usarlo come predefinito sceglilo in **Impostazioni di Windows → App → App predefinite**.

## Aspetto e strumenti

- **Schede verticali e barra dei preferiti:** si accendono in Impostazioni. La freccia in fondo alla colonna la stringe. I preferiti con una cartella compaiono come menu nella barra.
- **Temi:** nero OLED, colore d'accento e barra tinta con il colore del sito. La nuova scheda ha orologio, sfondo a scelta, collegamenti trascinabili e conteggio dei blocchi.
- **Gruppi e schermo diviso:** dal clic destro su una scheda. Il nome del gruppo nella fila lo comprime.
- **Pannello laterale:** appunti, Discord, WhatsApp, Telegram e YouTube Music accanto alla pagina.
- **Lettura ad alta voce:** l'altoparlante nell'indirizzo, con le voci di Windows.
- **Importa preferiti:** dal libro, **Importa da un altro browser** (Chrome, Edge, Brave, Vivaldi, Opera, Firefox o file HTML).
- **Password:** salvataggio e compilazione di WebView2, disattivabili, oppure Bitwarden. Aegis non importa le password: esportale in CSV e caricale in Bitwarden.
- **Sincronizzazione:** preferiti, cartelle e collegamenti della nuova scheda, cifrati sul PC, attraverso un server PHP tuo. Istruzioni in `server/sync/README.md`. Cronologia, impostazioni e sessioni non vengono sincronizzate.

## Privacy, download e finestre

- **Blocco pubblicità e tracciatori:** attivo di default, ferma le richieste di terze parti ai domini di una lista inclusa e di EasyList ed EasyPrivacy (GPLv3 o CC BY-SA 3.0), scaricate al primo avvio e aggiornate ogni settimana; delle liste valgono solo le regole di dominio. Lo scudo nella barra mostra i blocchi della pagina. Dal menu ⋮ escludi un sito; in Impostazioni → Privacy lo spegni. Per aggiungere domini crea `blocklist.txt` in `%LOCALAPPDATA%\AegisBrowser\WebProfile`, uno per riga, e riapri Aegis. Le richieste dei service worker non vengono filtrate.
- **Download** (`Ctrl+J`): avanzamento, annullamento e «mostra nella cartella». Restano anche gli avvisi di WebView2.
- **Permessi dei siti:** Impostazioni → Privacy elenca le scelte salvate e permette di revocarle.
- **Finestre:** `Ctrl+N` ne apre un'altra con lo stesso profilo (non salva le schede da ripristinare). `Ctrl+Maiusc+N` apre una finestra privata, con un profilo temporaneo cancellato al successivo avvio. Il menu di una scheda la sposta in una nuova finestra: la pagina viene ricaricata.
- **Aggiornamenti:** all’avvio Aegis legge l’ultima release su GitHub e, se è più nuova, mostra un avviso con il pulsante **Scarica**. Non installa da solo. Per usare un altro indirizzo imposta `AEGIS_UPDATE_URL` in compilazione o metti `update-url.txt` accanto al programma.

## Video e memoria

- **Impostazioni → Generali → Modalità leggera** è attiva in questa anteprima. Chiede a WebView2 di usare meno memoria per il codice JavaScript e sposta parte del disegno delle pagine sulla CPU. Se lo scorrimento rallenta o aumenta il carico della CPU, disattivala e riapri tutte le finestre di Aegis. Questa opzione è sperimentale e l’effetto dipende dalla versione del motore. Non impone un tetto alla RAM.
- Se hai estensioni attive all'avvio, la barra e i siti condividono un solo gruppo di processi WebView2 con profili distinti. Al primo avvio dopo il cambio di profilo, Aegis copia in locale preferenze, preferiti, puntine e sessioni salvate dell’interfaccia. Il trasferimento mantiene la copia di origine. I cookie e i dati delle estensioni restano nel rispettivo profilo. Chiudi tutte le finestre prima di aggiornare.

- Per un video scegli il pulsante **Schermo intero** del lettore. Su YouTube funziona anche il tasto **F** con il focus sul lettore. Premi **Esc** per tornare alla finestra. Aegis segue il monitor della finestra.
- In **Impostazioni → Generali** trovi **Risparmio memoria**, attivo di default. Dopo 10 secondi Aegis chiede a WebView2 di sospendere le pagine in secondo piano idonee. Riaprendo una scheda sospesa si riprende dalla pagina corrente. Una scheda fissata rimane attiva. Le pagine con video o audio rilevati in riproduzione vengono escluse. Se usi un sito che deve continuare a lavorare in secondo piano, fissa la scheda.
- Per liberare più spazio, fai clic destro su una scheda in pausa e scegli **Libera memoria…**. Dopo la conferma la scheda mantiene l’indirizzo e si ricarica al prossimo accesso. Salva prima eventuali modifiche.
- In Gestione attività il processo Aegis e i processi WebView2 hanno consumi separati. La memoria totale varia con il sito, le estensioni, la risoluzione e la riproduzione video.

## Estensioni

### Aggiungere una nuova estensione

Per installare dal catalogo usa **⋮ → Estensioni → Dal Web Store**. Puoi usare il link di qualsiasi scheda pubblica del Chrome Web Store. La sezione **Chrome Web Store** più avanti spiega verifiche e aggiornamenti.

### Cartella locale

Nel menu **⋮ → Estensioni** scegli **Carica cartella** e seleziona la cartella locale che contiene manifest.json. Usa soltanto pacchetti Manifest V3 di provenienza affidabile. Leggi i permessi, scegli se fissare l’icona e conferma con **Aggiungi estensione**. La cartella deve restare al suo posto. Se i file cambiano, WebView2 può rimuovere l’estensione. Due cartelle locali con la stessa chiave possono sostituirsi a vicenda. Per evitare sostituzioni accidentali Aegis verifica i conflitti di identità con le installazioni dello Store.

Le nuove pagine usano un profilo WebView2 separato mentre almeno un’estensione esterna è attiva. Un punto sul puzzle identifica le schede di questo profilo. Le pagine aperte conservano il profilo di partenza. Per passare da un profilo all’altro duplica la scheda dopo la modifica. I cookie e gli accessi ai siti sono separati. Le estensioni abilitate condividono il profilo aggiuntivo e possono vedere o cambiare i contenuti dei siti autorizzati.

Nel puzzle seleziona il nome per aprire il pannello del pacchetto. Il menu con i tre puntini mostra i permessi, le opzioni disponibili e la rimozione. Puoi attivare e disattivare un pacchetto in **Le tue estensioni**. Riapri le pagine dopo la modifica. La rimozione lascia i file sorgente sul disco.

### Strumenti e stili inclusi

Fai clic sul **puzzle** a destra dell’indirizzo. La puntina aggiunge o rimuove un’icona dalla barra, senza cambiare lo stato dell’estensione. Fai clic sul nome o sull’icona fissata per attivarla o disattivarla. Puoi riordinare le icone trascinandole oppure spostarle dal loro menu con il tasto destro. Aegis ricorda l’ordine alla riapertura.

In **⋮ → Estensioni** trovi 16 estensioni di stile Manifest V3 e 9 strumenti o collegamenti. Cerca un nome nel menu del puzzle per fissarlo, oppure scorri le icone fissate con la rotellina. I 16 stili agiscono sul documento principale HTTPS e si possono combinare. **Disattiva gli stili** annulla gli stili in tutte le schede. Nascondi pubblicità rimuove dalla vista alcuni riquadri e non impedisce il traffico di rete. Alcuni siti possono richiedere di disattivare un filtro.

Usa **Link pulito** per copiare un URL senza parametri di marketing comuni, oppure **Codice QR** per inquadrare l’indirizzo originale. Il codice viene creato localmente. **Indice della pagina** elenca fino a 160 titoli e **Tempo di lettura** stima la durata sull’articolo o sul testo principale. Velocità e audio agiscono sui lettori HTML presenti nel documento principale. **Nota del sito** memorizza una nota locale per nome host. Salva il campo vuoto per eliminarla. Evita di scrivere dati riservati nelle note.

### Chrome Web Store

1. Apri la scheda di un’estensione nel Chrome Web Store. Scegli **Aggiungi** oppure **Store → Aggiungi ad Aegis**. In alternativa apri **⋮ → Estensioni → Dal Web Store** e incolla il link o l’ID di 32 lettere. **Sfoglia lo Store** apre il catalogo.
2. Scegli **Scarica e verifica**. Aegis richiede il pacchetto al servizio di Google e controlla la firma del Web Store, quella dello sviluppatore e l’ID. Il download richiede Internet. Una firma valida identifica il pacchetto, senza garantirne la qualità o l’affidabilità.
3. Controlla nome, versione, siti e permessi. Deseleziona la puntina se preferisci tenere l’icona solo nel puzzle. Conferma con **Aggiungi estensione**. Per provarla su una pagina già aperta, riapri la pagina in una nuova scheda.
4. Per aggiornare un pacchetto dello Store apri **Estensioni**, scegli i tre puntini accanto al nome e premi **Cerca aggiornamenti**. Gli aggiornamenti sono manuali. Puoi controllare i permessi prima di sostituire la versione installata.

Sono supportate estensioni pubbliche Manifest V3 compatibili con WebView2. I file restano sul disco nella cartella del profilo. Le cartelle locali restano disponibili per lo sviluppo. I pacchetti per Firefox o Safari, i temi e le app non sono installabili in Aegis.

### Bitwarden

**Bitwarden da GitHub** resta disponibile come alternativa per la [versione Chrome 2026.11.1](https://github.com/bitwarden/clients/releases/tag/browser-v2026.11.1) con verifica SHA-256. Mantieni una sola installazione di Bitwarden. I dati della versione da GitHub potrebbero essere separati da quelli della versione dello Store.

Selezionando **Aggiungi estensione** con la puntina abilitata vedrai lo scudo blu di Bitwarden. Se avevi fissato il lucchetto di Bitwarden Web, lo scudo ne prende il posto. Cliccando sullo scudo si apre il pannello ufficiale. Aegis non importa lo stato di accesso del tuo account Chrome. Al primo avvio può comparire la richiesta di usare Bitwarden come gestore predefinito. Scegli **Salta** per mantenere le tue preferenze, poi **Accedi**. La schermata con PIN dipende dalla configurazione di Bitwarden in Aegis.

La compatibilità è sperimentale. WebView2 apre il documento originale dichiarato nel manifest in una vista dedicata. I popup che chiedono la scheda attiva possono ricevere un risultato diverso da Chrome. Se un pannello non riconosce il sito, prova con una sola scheda web aperta nel profilo delle estensioni. Le funzioni in background, i pannelli laterali dinamici, le azioni senza popup e le finestre esterne possono richiedere Chrome. La prova su Bitwarden ha raggiunto la pagina iniziale senza accedere a un account. Accesso, salvataggio, compilazione automatica e passkey non sono stati verificati. **Bitwarden Web** resta un collegamento distinto alla cassaforte web.

### Quando serve Google Chrome

**Apri in Chrome separato** apre la scheda ufficiale in una finestra di Google Chrome con un profilo dedicato, salvato in `%LOCALAPPDATA%\AegisBrowser\ChromeProfile`. Richiede Chrome installato. Completa l’installazione lì e usa l’estensione nelle schede di quella finestra. Per riaprire quel profilo usa **Estensioni → Chrome separato**. Il comando **Store → Apri in Google Chrome** apre invece la scheda nel Chrome abituale. Nessuno dei due comandi trasferisce password o sessioni fra browser.

## Sessioni

1. Apri **⋮ → Cronologia → Sessioni → Da un browser**. Scegli browser, profilo e salvataggio per data. Se hai appena chiuso il browser di origine, aggiorna l’elenco.
2. Seleziona **Anteprima**. Puoi scegliere una sola finestra o tutte, filtrare per sito o titolo e modificare la selezione. Il filtro nasconde le righe senza deselezionarle. **Salta duplicati** confronta gli indirizzi completi anche con quelli già aperti.
3. **Salva copia** conserva le schede scelte in Aegis. **Apri schede** le aggiunge a quelle già aperte. Le finestre sono riunite nella finestra corrente, con le schede fissate all’inizio. Solo la scheda selezionata viene caricata subito.
4. In **Salvate** puoi riaprire o eliminare una copia e salvare le schede correnti. Puoi anche fissare **Salva sessione** nel menu delle estensioni. **Incolla** accetta un indirizzo HTTPS per riga.

Aegis legge i salvataggi disponibili nei percorsi standard di Windows. Le sessioni Chromium SNSS non cifrate e i file Firefox JSONLZ4 sono supportati. Alcuni salvataggi possono essere bloccati, incompleti o cifrati. Il limite è 32 MiB per file, 64 MiB dopo decompressione Firefox e 5.000 schede per anteprima. I browser possono scartare o sostituire i salvataggi precedenti.

Il trasferimento include indirizzi HTTPS, titoli, posizione, selezione e puntine disponibili. Non trasferisce password, cookie, autenticazioni, cronologia interna o moduli. Aegis esclude gli indirizzi con nomi di parametri riservati comuni. Controlla gli URL prima di salvare una copia. Le copie e le note persistono nel profilo locale anche se la cronologia è disattivata.

## Lettura DSA

Apri **⋮ → Impostazioni → Lettura DSA → Personalizza**. L’anteprima mostra subito le modifiche a carattere, dimensione, interlinea, spazio tra lettere e parole, lunghezza delle righe e sfondo. Aegis ricorda le preferenze su questo PC. Puoi provare anche OpenDyslexic, incluso nel programma. Non è necessario installare nuovi caratteri sul computer.

- Per adattare una sola scheda fai clic su **Aa** accanto al traduttore e seleziona **Attiva in questa scheda**. Oppure usa il tasto destro sul testo della pagina senza selezionarlo e scegli **Attiva lettura DSA**. Lo stesso comando permette di disattivarla.
- Per usare le tue preferenze su tutte le schede abilita **Attiva su tutte le pagine**. Il cambio di questa opzione azzera le eccezioni delle singole schede. Puoi creare una nuova eccezione con **Aa**.
- **Ripristina valori** ripristina le impostazioni grafiche e mantiene la scelta di attivazione. Per conservare i colori del sito scegli **Sfondo → Come sul sito**.
- Se usi **Aa → Personalizza lettura**, il pulsante **Applica e torna alla scheda** ti riporta al testo. L’adattamento funziona anche insieme alla traduzione locale.

La modalità cambia la presentazione dei titoli e dei paragrafi senza riformulare le frasi o inviarle a un servizio esterno. Non trasforma testo contenuto nelle immagini, nei PDF, nei documenti incorporati, nelle aree di scrittura o nei blocchi di codice. Alcune impaginazioni personalizzate possono limitare il risultato. Scegli i valori in base alle tue preferenze.

## Tradurre una pagina

Su una pagina in inglese fai clic destro sul testo, senza selezionarlo, e scegli **Traduci pagina in italiano**. Aegis usa il modello di Mozilla e il motore Bergamot inclusi. La traduzione avviene sul PC. Nell’icona delle lingue puoi interromperla, scegliere **Mostra originale** o **Ritraduci pagina** per includere i testi caricati successivamente.

Su collegamenti, immagini, campi e selezioni resta disponibile il menu del sito o di WebView2. Anche **Maiusc + clic destro** conserva il menu originale. In questi casi puoi usare l’icona delle lingue nella barra.

Scegli **Lingua di traduzione** dalla stessa icona o nelle impostazioni. Per altre lingue è disponibile **Google Traduttore**. Confermando l’apertura, invii a Google l’indirizzo della pagina, inclusi i parametri, e la traduzione si apre in una nuova scheda. Usalo solo su indirizzi pubblici. I siti con accesso riservato o contenuti dinamici possono non funzionare.

Il motore locale traduce il testo del documento principale, esclusi i moduli modificabili, il codice, le immagini e le pagine incorporate. Le pagine molto lunghe possono superare il limite di un milione di caratteri o circa 18.000 frammenti. Per testi in lingue diverse dall’inglese, scegli la traduzione online. Le licenze del motore e del modello si trovano nella cartella Licenze.

## Riaprire le schede

Apri **⋮ → Cronologia → Schede chiuse**. Cerca una scheda per titolo o indirizzo e fai clic sulla riga. Puoi anche usare **Ctrl+Maiusc+T** dalla barra per riaprire l'ultima scheda chiusa.

**Riapri tutte** appare quando ci sono almeno due schede e il filtro è vuoto. La prima si carica subito. Le altre restano sospese finché le selezioni. Aegis conserva lo zoom, ripristina le schede fissate e cerca di reinserirle nella posizione precedente. Riaprire carica di nuovo il sito. Il testo inserito nei moduli e la cronologia interna della singola pagina non vengono recuperati.

L'elenco conserva fino a 20 schede web nella memoria della finestra. **Svuota elenco** rimuove le schede chiuse e mantiene le visite. Eliminare una pagina dalle visite rimuove anche le schede chiuse con lo stesso indirizzo. **Cancella cronologia** svuota entrambi gli elenchi. Disattivare la cronologia nelle impostazioni interrompe la raccolta per entrambi.

## Dati locali

I suggerimenti sono ricavati da preferiti, schede, collegamenti e cronologia della sessione. Le ricerche inviate con Invio sono gestite dal motore selezionato. Il ripristino delle schede è spento all'inizio. Attivandolo, titoli e URL restano nel profilo e la scheda selezionata può connettersi al suo sito al prossimo avvio. Le altre si caricano alla selezione. Disattivando il ripristino viene rimossa la lista salvata, senza cancellare i dati dei siti.

Il profilo si trova in %LOCALAPPDATA%\AegisBrowser\WebProfile. Cookie, rete e rendering sono gestiti da WebView2. La cronologia di Aegis conserva sul PC le ultime 500 pagine; l'opzione in Privacy la disattiva e cancella la copia. Cancellarla non cancella cookie, cache, preferiti, schede aperte o altri dati di WebView2. Il lettore sperimentale in crates/aegis-browser è separato dalla versione desktop.

## Struttura

| Cartella | Contenuto |
| --- | --- |
| `crates/aegis-desktop` | Il browser |
| `crates/aegis-extension-host` | Chiamate a WebView2 |
| `installer` | Script di verifica e del setup |
| `server/sync` | Server PHP per la sincronizzazione |
| `vendor/wry` | Wry con una correzione locale |

## Pubblicare una versione

Cambia `version` in `crates/aegis-desktop/Cargo.toml`, esegui `.\installer\build-setup.ps1` e crea una release con tag `vX.Y.Z` allegando `AegisBrowser-Setup.exe`. Chi ha una versione precedente riceve l’avviso all’avvio.

## Licenza

Software proprietario, tutti i diritti riservati: vedi [LICENSE](LICENSE). I componenti di terze parti mantengono le proprie licenze.

## Verifiche per sviluppatori

Il progetto usa Rust, Tao e Wry. La build GNU per Windows x64 richiede windres per incorporare icona e versione. Esegui `cargo build -p aegis-desktop --release --locked` e copia la WebView2Loader.dll da target/release/build/webview2-com-sys-*/out/x64 in target/release. Il setup usa questa build ottimizzata. Per fare tutto in un colpo, `.\installer\build-setup.ps1` compila e crea `AegisBrowser-Setup.exe` con la versione scritta in `crates/aegis-desktop/Cargo.toml`, l’unico posto in cui cambiarla.

- cargo test --workspace --locked
- La diagnostica WebView2 è compilata solo con `--features qa`. `check-shell.ps1` la compila da sé in `target/qa`; per `media-e2e.cjs`, `store-e2e.cjs` e `check-sites.ps1` esegui prima `cargo build -p aegis-desktop --features qa --target-dir target/qa` e copia lì la WebView2Loader.dll.
- `node installer/addons.cjs` controlla il gestore con dati simulati a tre dimensioni.
- `./installer/check-shell.ps1 -Release -Extensions` usa un profilo temporaneo, un pacchetto MV3 di prova, l’archivio locale e un content script su example.org.
- `node installer/media-e2e.cjs` prova ingresso, uscita e ripristino delle dimensioni in un profilo temporaneo di debug. Usa `--youtube` o `--youtube --key` per il lettore reale. Confronta `--ram --off` e `--ram` per le misure di memoria privata dei processi di prova. Usa `--guard --free` per la protezione dei contenuti multimediali, la scheda fissata e il rilascio manuale.
- `node installer/media-e2e.cjs --feed --ext --search` apre in un profilo temporaneo YouTube e la ricerca “landscape 4k”, con una piccola estensione di prova. Misura la RAM privata dei processi figli, i byte privati impegnati e i secondi di CPU dei processi presenti. Sono campioni puntuali, sensibili alla pressione di memoria di Windows, ai contenuti e alle miniature caricate. Con `--youtube --ext` verifica il lettore nello stesso tipo di profilo.
- `node installer/store-e2e.cjs` prova il clic su **Aggiungi** nella pagina italiana con la build debug in un profilo temporaneo. `--package` verifica anche il percorso completo fino al pannello iniziale del pacchetto ufficiale. Non vengono usati profili esistenti o credenziali.
- `node installer/store-e2e.cjs --others` usa il profilo temporaneo di debug per installare Dark Reader, Google Traduttore e uBlock Origin Lite, aprire i pannelli su example.org, alternare lo stato e rimuovere i pacchetti.
- Nella sola versione debug, `./installer/check-shell.ps1 -ProbeBitwarden` scarica e verifica il pacchetto originale, lo installa in un profilo di prova e controlla la schermata iniziale senza inserire credenziali.
- Per la lettura DSA usa .\installer\check-shell.ps1 -Release -Reader e node installer/reader.cjs. La diagnostica -Translation verifica la traduzione e il ripristino con la lettura DSA.
- Per verificare menu, puntine, traduzione e ripristino su example.org esegui .\installer\check-shell.ps1 -Release -Translation.
- Per i test locali della barra e del modello esegui node installer/tools.cjs e node installer/check-engine.cjs dopo aver preparato Playwright.
- cargo clippy --workspace --all-targets --locked -- -D warnings
- In PowerShell, esegui .\installer\check-shell.ps1 -Release e .\installer\check-shell.ps1 -Release -Online. La seconda prova naviga su example.org, apre il menu nativo, chiude una scheda fissata e la riapre dalla cronologia. Entrambe usano profili temporanei.
- Esegui node installer/catalog.cjs, node installer/languages.cjs e node installer/import-check.cjs. L’ultima prova crea un profilo temporaneo di Chrome e ne importa le due schede nella diagnostica della build di rilascio.
- Per le prove locali usa Chrome installato in Program Files e prepara Playwright con npm install --prefix target/ui-qa --ignore-scripts playwright-core.
- Esegui nell’ordine node installer/verify.cjs, node installer/full.cjs e node installer/report.cjs per rigenerare Verifiche.html. La prima suite raccoglie 600 risultati di base. La seconda aggiunge 10.408 verifiche e controlla i nomi duplicati. I test parametrizzati usano l’interfaccia in Chrome con messaggi nativi simulati, senza inviare le ricerche in rete.
- La diagnostica WebView2 online prova anche le 16 combinazioni delle quattro estensioni iniziali, ogni stile, tutti gli stili insieme e due maschere alternate usando i comandi della pagina Estensioni. Legge gli stili applicati sulla pagina HTTPS e controlla che alla fine siano disattivati.
- Per una prova facoltativa delle home page pubbliche di Google, YouTube, Wikipedia e GitHub, prepara anche la build di debug con la DLL x64 e usa .\installer\check-sites.ps1. Il controllo segnala le pagine di consenso o di verifica e non interagisce con account e moduli.
- Esegui node installer/layout.cjs per verificare la persistenza e il recupero delle schede con ricaricamenti completi della pagina locale.
- Le risorse grafiche per Windows sono già incluse. Per rigenerarle dal marchio della barra, esegui node installer/branding.cjs prima di compilare.

