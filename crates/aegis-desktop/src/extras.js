// Blocco dei tracciatori, download, permessi, finestre e aggiornamenti.
// --- blocco pubblicità e tracciatori ---
let shield = read('shield', { on: true, off: [] })
if (typeof shield?.on !== 'boolean' || !Array.isArray(shield.off))
  shield = { on: true, off: [] }
function sendShield() {
  send('shield', JSON.stringify(shield))
}
function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}
function toggleSiteShield() {
  const host = hostOf(current().url)
  if (!host) return
  const off = shield.off.includes(host)
    ? shield.off.filter((x) => x !== host)
    : [...shield.off, host].slice(-200)
  const next = { ...shield, off }
  if (!persist('shield', next)) return
  shield = next
  sendShield()
  send('reload')
}
function shieldLabel() {
  return shield.off.includes(hostOf(current().url))
    ? 'Riattiva il blocco su questo sito'
    : 'Disattiva il blocco su questo sito'
}

// --- download ---
let downloads = read('downloads', [])
if (!Array.isArray(downloads)) downloads = []
// Quelli rimasti a metà in una sessione precedente non sono più in corso.
downloads = downloads
  .filter((x) => typeof x?.path === 'string' && typeof x.name === 'string')
  .map((x) => (x.state === 'running' ? { ...x, state: 'failed' } : x))
function saveDownloads() {
  if (aegisMode !== 'private') persist('downloads', downloads)
}
function downloadEvent(item) {
  const id = item.run + ':' + item.key
  const index = downloads.findIndex((x) => x.id === id)
  const next = { ...item, id }
  if (index < 0) downloads = [next, ...downloads].slice(0, 200)
  else downloads[index] = next
  if (index < 0 || item.state !== 'running') saveDownloads()
  if (current()?.library === 'downloads') renderDownloads()
}
function megabytes(bytes) {
  if (bytes < 1048576) return Math.ceil(Math.max(0, bytes) / 1024) + ' KB'
  return (bytes / 1048576).toFixed(1).replace('.', ',') + ' MB'
}
function downloadStatus(x) {
  if (x.state === 'done') return 'Completato · ' + megabytes(x.received)
  if (x.state === 'failed') return 'Interrotto'
  return x.total > 0
    ? Math.floor((x.received / x.total) * 100) + '% di ' + megabytes(x.total)
    : megabytes(x.received)
}
function renderDownloads() {
  const list = $('#downloadList')
  list.replaceChildren()
  for (const item of downloads) {
    const row = elem('div', 'row'),
      text = elem('span', 'ellipsis', item.name)
    text.append(elem('small', '', downloadStatus(item)))
    row.append(text)
    if (item.state === 'running')
      row.append(
        btn('Annulla download', 'close', () =>
          send('downloadCancel', String(item.key)),
        ),
      )
    else {
      if (item.state === 'done')
        row.append(
          btn('Mostra nella cartella', 'book', () =>
            send('downloadReveal', item.path),
          ),
        )
      row.append(
        btn('Togli dall’elenco', 'trash', () => {
          downloads = downloads.filter((x) => x !== item)
          saveDownloads()
          renderDownloads()
        }),
      )
    }
    list.append(row)
  }
  if (!downloads.length)
    list.append(elem('div', 'empty', 'Nessun download.'))
}

// --- permessi dei siti ---
const permissionNames = {
  1: 'Microfono',
  2: 'Fotocamera',
  3: 'Posizione',
  4: 'Notifiche',
  5: 'Sensori',
  6: 'Appunti',
  7: 'Download multipli',
  8: 'File del computer',
  9: 'Riproduzione automatica',
  10: 'Caratteri locali',
  11: 'Dispositivi MIDI',
  12: 'Gestione finestre',
}
function showPermissions(rows) {
  const list = $('#permissionList')
  list.replaceChildren()
  for (const item of rows || []) {
    const row = elem('div', 'row'),
      text = elem('span', 'ellipsis', item.origin)
    text.append(
      elem(
        'small',
        '',
        (permissionNames[item.kind] || 'Permesso ' + item.kind) +
          (item.allowed ? ' · consentito' : ' · bloccato'),
      ),
    )
    row.append(
      text,
      btn('Revoca: il sito dovrà chiedere di nuovo', 'trash', () =>
        send('permissionReset', JSON.stringify([item.kind, item.origin])),
      ),
    )
    list.append(row)
  }
  if (!list.childElementCount)
    list.append(
      elem(
        'div',
        'empty',
        rows
          ? 'Nessun permesso salvato.'
          : 'Apri una pagina web e torna qui per vedere i permessi.',
      ),
    )
}

// --- finestre ---
function openWindow(url = '', secret = aegisMode === 'private') {
  send(secret ? 'privateWindow' : 'newWindow', url)
}

// --- aggiornamenti ---
let pendingUpdate = null
function updateResult(result, asked) {
  pendingUpdate = result.state === 'new' ? result : null
  if (pendingUpdate) {
    $('#more').classList.add('hasUpdate')
    $('#more').title = 'Menu · disponibile la versione ' + result.version
  }
  if (!asked) {
    // All'avvio l'avviso va visto anche sopra una pagina web.
    if (pendingUpdate) {
      $('#updateText').textContent =
        'È disponibile AegisBrowser ' + result.version.replace(/^v/i, '') + '.'
      studio.showOverlay($('#updateDialog'))
    }
    return
  }
  const texts = {
    off: 'Il controllo non è configurato: manca l’indirizzo degli aggiornamenti.',
    error: 'Impossibile controllare. Riprova più tardi.',
    current: 'Hai già la versione più recente.',
    new: 'È disponibile la versione ' + result.version + '.',
  }
  if (result.state === 'new') add(result.url)
  inform('Aggiornamenti', texts[result.state] || texts.error)
}

// Le finestre condividono il profilo: si tengono allineate tra loro.
addEventListener('storage', (event) => {
  if (event.key === 'aegis.saved') saved = storedList('saved', [])
  else if (event.key === 'aegis.shortcuts') {
    shortcuts = storedList('shortcuts', defaults).slice(0, 6)
    drawLinks()
  } else if (event.key === 'aegis.history') recent = read('history', [])
  else if (event.key === 'aegis.downloads') downloads = read('downloads', [])
  else return
  if (current()) showState()
})

function initExtras() {
  if (aegisMode === 'private') {
    document.body.classList.add('private')
    for (const [id, value] of [
      ['#historyFlag', false],
      ['#restoreFlag', false],
    ]) {
      $(id).checked = value
      $(id).disabled = true
    }
  }
  if (aegisMode === 'window') $('#restoreFlag').disabled = true
  $('#shieldFlag').checked = shield.on
  $('#shieldFlag').onchange = (event) => {
    const next = { ...shield, on: event.target.checked }
    if (!persist('shield', next)) return void (event.target.checked = shield.on)
    shield = next
    sendShield()
  }
  $('#permissionSettings').onclick = () => library('permissions')
  $('#downloadSettings').onclick = () => library('downloads')
  $('#updateCheck').onclick = () => send('updateCheck')
  $('#updateLater').onclick = () => $('#updateDialog').close()
  $('#updateOpen').onclick = () => {
    $('#updateDialog').close()
    add(pendingUpdate.url)
  }
  sendShield()
}
