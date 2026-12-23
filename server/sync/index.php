<?php
/**
 * Sincronizzazione di Aegis Browser: conserva un blocco cifrato per account.
 * Il server non può leggerlo. Richiede PHP 7.4 o successivo a 64 bit.
 *
 * GET   restituisce il blocco e la sua versione (404 se l'account non esiste).
 * POST  lo sostituisce solo se X-Aegis-Version è la versione attuale, altrimenti
 *       409. Con versione 0 crea l'account, se la registrazione è permessa.
 */
declare(strict_types=1);

// ---------------------------------------------------------------- Configurazione
// Ogni valore può arrivare anche dalla variabile d'ambiente con lo stesso nome.

// Chiave per creare account: 16-128 caratteri tra lettere, cifre, - e _.
// Vuota = nessun account nuovo; quelli esistenti continuano a funzionare.
const AEGIS_SYNC_KEY = '';

// Numero massimo di account.
const AEGIS_SYNC_MAX_ACCOUNTS = 5;

// Cartella dei dati, percorso assoluto. Vuota = «aegis-sync-data» accanto alla
// cartella pubblica del sito, quindi non raggiungibile dal web.
const AEGIS_SYNC_DATA = '';

// ------------------------------------------------------------------------ Limiti
// Deve coincidere con MAX_BLOB in sync.rs.
const MAX_BYTES = 6 * 1024 * 1024;
// Se la cartella finisse nel sito, aprire un file dal web non mostra nulla.
const GUARD = "<?php http_response_code(404); __halt_compiler();\n";

ini_set('display_errors', '0');
umask(0077);
header('X-Aegis-Sync: 1');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

function setting(string $name): string
{
    $value = getenv($name);
    return $value === false || $value === '' ? (string) constant($name) : $value;
}

/** @return never */
function fail(int $status, string $code): void
{
    http_response_code($status);
    header('Content-Type: application/json');
    echo json_encode(['error' => $code]);
    exit;
}

/** Legge un'intestazione solo se rispetta per intero il formato atteso. */
function field(string $name, string $pattern): string
{
    $value = $_SERVER['HTTP_X_AEGIS_' . $name] ?? '';
    if (!is_string($value) || preg_match('/^(?:' . $pattern . ')$/D', $value) !== 1) {
        fail(400, 'request');
    }
    return $value;
}

function data_dir(): string
{
    $dir = setting('AEGIS_SYNC_DATA');
    if ($dir === '') {
        $root = realpath((string) ($_SERVER['DOCUMENT_ROOT'] ?? ''));
        if ($root === false || dirname($root) === $root) {
            fail(500, 'storage');
        }
        $dir = dirname($root) . DIRECTORY_SEPARATOR . 'aegis-sync-data';
    }
    if (!is_dir($dir) && !@mkdir($dir, 0700, true) && !is_dir($dir)) {
        fail(500, 'storage');
    }
    if (!is_file("$dir/.htaccess")) {
        @file_put_contents("$dir/.htaccess", "Require all denied\n");
    }
    return $dir;
}

/** @return resource */
function lock(string $dir, int $mode)
{
    $handle = @fopen("$dir/.lock", 'c');
    if ($handle === false || !flock($handle, $mode)) {
        fail(500, 'storage');
    }
    return $handle;
}

/** @return array{version:int,token:string,blob:string}|null */
function load(string $path): ?array
{
    if (!is_file($path)) {
        return null;
    }
    $raw = @file_get_contents($path);
    // Formato: GUARD, una riga JSON con versione e hash del token, blocco cifrato.
    if ($raw === false || strncmp($raw, GUARD, strlen(GUARD)) !== 0) {
        fail(500, 'storage');
    }
    $start = strlen(GUARD);
    $end = strpos($raw, "\n", $start);
    $meta = $end === false ? null : json_decode(substr($raw, $start, $end - $start), true);
    if (!is_array($meta) || !is_int($meta['version'] ?? null) || !is_string($meta['token'] ?? null)) {
        fail(500, 'storage');
    }
    return [
        'version' => $meta['version'],
        'token' => $meta['token'],
        'blob' => (string) substr($raw, $end + 1),
    ];
}

/** Scrive su un file temporaneo e lo rinomina: non resta mai un file a metà. */
function save(string $path, int $version, string $hash, string $blob): void
{
    $temp = "$path.tmp";
    $content = GUARD . json_encode(['version' => $version, 'token' => $hash]) . "\n" . $blob;
    $handle = @fopen($temp, 'wb');
    if ($handle === false) {
        fail(500, 'storage');
    }
    $done = @fwrite($handle, $content) === strlen($content) && fflush($handle);
    if ($done && function_exists('fsync')) {
        $done = @fsync($handle);
    }
    fclose($handle);
    if (!$done || !@rename($temp, $path)) {
        @unlink($temp);
        fail(507, 'storage');
    }
}

function check_registration(string $dir): void
{
    $key = setting('AEGIS_SYNC_KEY');
    $given = $_SERVER['HTTP_X_AEGIS_REGISTER'] ?? '';
    if (strlen($key) < 16 || !is_string($given) || !hash_equals($key, $given)) {
        fail(403, 'registration');
    }
    $files = @scandir($dir);
    if ($files === false) {
        fail(500, 'storage');
    }
    $accounts = preg_grep('/^[0-9a-f]{32}\.php$/D', $files);
    if (count($accounts) >= (int) setting('AEGIS_SYNC_MAX_ACCOUNTS')) {
        fail(403, 'accounts');
    }
}

/** Chi non è autorizzato si ferma qui. */
function authorize(?array $record, string $hash, string $dir): void
{
    if ($record === null) {
        check_registration($dir);
    } elseif (!hash_equals($record['token'], $hash)) {
        fail(401, 'token');
    }
}

// --------------------------------------------------------------------- Richiesta
$method = $_SERVER['REQUEST_METHOD'] ?? '';
if ($method !== 'GET' && $method !== 'POST') {
    header('Allow: GET, POST');
    fail(405, 'method');
}

// Il nome del file nasce solo da 32 cifre esadecimali già controllate.
$account = field('ACCOUNT', '[0-9a-f]{32}');
// Il token è casuale a 256 bit: basta SHA-256, non serve un hash lento.
$hash = hash('sha256', field('TOKEN', '[0-9a-f]{64}'));
$dir = data_dir();
$path = "$dir/$account.php";

$lock = lock($dir, LOCK_SH);
$record = load($path);
if ($method === 'GET') {
    fclose($lock);
    if ($record === null) {
        fail(404, 'account');
    }
    authorize($record, $hash, $dir);
    header('Content-Type: application/octet-stream');
    header('X-Aegis-Version: ' . $record['version']);
    header('Content-Length: ' . strlen($record['blob']));
    echo $record['blob'];
    exit;
}

// Primo controllo senza corpo, poi lettura fuori dal blocco: una connessione
// lenta non ferma gli altri PC.
$base = (int) field('VERSION', '[0-9]{1,15}');
$digest = field('DIGEST', '[0-9a-f]{64}');
authorize($record, $hash, $dir);
fclose($lock);
unset($record);
if ((int) ($_SERVER['CONTENT_LENGTH'] ?? 0) > MAX_BYTES) {
    fail(413, 'size');
}
$input = fopen('php://input', 'rb');
$blob = $input === false ? false : stream_get_contents($input, MAX_BYTES + 1);
if ($blob === false || $blob === '') {
    fail(400, 'request');
}
if (strlen($blob) > MAX_BYTES) {
    fail(413, 'size');
}
// Un caricamento interrotto non deve sostituire dati buoni.
if (!hash_equals($digest, hash('sha256', $blob))) {
    fail(400, 'digest');
}

// Da qui in poi una scrittura alla volta: nel frattempo può essere cambiato tutto.
$lock = lock($dir, LOCK_EX);
clearstatcache();
$record = load($path);
authorize($record, $hash, $dir);
$current = $record === null ? 0 : $record['version'];
if ($base !== $current) {
    header('X-Aegis-Version: ' . $current);
    fail(409, 'version');
}
save($path, $current + 1, $hash, $blob);
fclose($lock);
header('X-Aegis-Version: ' . ($current + 1));
header('Content-Type: application/json');
echo '{"ok":true}';
