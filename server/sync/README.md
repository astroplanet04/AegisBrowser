# Server di sincronizzazione di Aegis

Un solo file PHP, senza database. Conserva i preferiti già cifrati dal browser: il server non può leggerli.

## Installazione
1. Serve PHP 7.4 o successivo a 64 bit, con HTTPS.
2. Scegli una chiave di registrazione di 16-128 caratteri (lettere, cifre, `-`, `_`).
3. Mettila in `AEGIS_SYNC_KEY` in cima a `index.php`, o nella variabile d'ambiente con lo stesso nome.
4. Carica `index.php` in una cartella pubblica, per esempio `https://esempio.it/sync/`.

I dati finiscono in `aegis-sync-data`, accanto alla cartella pubblica del sito. Con `AEGIS_SYNC_DATA` scegli un altro percorso. PHP deve poterci scrivere.

## In Aegis
Impostazioni → Sincronizzazione:
- indirizzo `https://esempio.it/sync/index.php#LA-TUA-CHIAVE` (la chiave serve solo a creare l'account);
- una frase segreta di almeno 10 caratteri, uguale su tutti i PC.

Si sincronizzano preferiti, cartelle e collegamenti della nuova scheda. Gli account sono al massimo 5 (`AEGIS_SYNC_MAX_ACCOUNTS`). Se perdi la frase, i dati non sono recuperabili.
