const $ = (s) => document.querySelector(s)
// Vuoto nella finestra principale, altrimenti 'window' o 'private'.
const aegisMode = '__MODE__'
const start = $('#start'),
  pane = $('#library'),
  addr = $('#addr'),
  q = $('#q'),
  tabs = $('#tabs')
const wall = $('#wall'),
  links = $('#links'),
  editor = $('#editor')
const engines = {
  DuckDuckGo: 'https://duckduckgo.com/?q=',
  Google: 'https://www.google.com/search?q=',
  Bing: 'https://www.bing.com/search?q=',
}
const labels = {
  reader: 'Lettura DSA',
  sessions: 'Sessioni',
  extensions: 'Estensioni',
  downloads: 'Download',
  permissions: 'Permessi dei siti',
  privacy: 'Privacy',
  importer: 'Importa preferiti',
  settings: 'Impostazioni',
  saved: 'Preferiti',
  recent: 'Cronologia',
  closed: 'Cronologia',
}
function isHistory(mode) {
  return mode === 'recent' || mode === 'closed'
}
const systemDark = matchMedia('(prefers-color-scheme: dark)')
function read(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem('aegis.' + key)) ?? fallback
  } catch {
    return fallback
  }
}
function persist(key, value) {
  try {
    localStorage.setItem('aegis.' + key, JSON.stringify(value))
    return true
  } catch {
    alert('Impossibile salvare le modifiche sul dispositivo.')
    return false
  }
}
function web(u) {
  if (
    typeof u !== 'string' ||
    !/^https:\/\/[^/?#\\]/i.test(u) ||
    /[\u0000-\u001f\u007f\\]/.test(u)
  )
    return ''
  try {
    const authority = u.slice(8).split(/[/?#]/, 1)[0]
    if (/[@\s]/.test(authority)) return ''
    const x = new URL(u)
    if (x.hostname.includes('%')) return ''
    return x.protocol === 'https:' && x.hostname && !x.username && !x.password
      ? x.href
      : ''
  } catch {
    return ''
  }
}
function storedList(key, defaults) {
  const items = read(key, defaults)
  if (!Array.isArray(items)) return defaults.slice()
  const seen = new Set(),
    clean = []
  for (const item of items) {
    const url = web(item?.url)
    if (!url || seen.has(url) || typeof item.title !== 'string') continue
    clean.push({ ...item, title: item.title.trim() || url, url })
    seen.add(url)
  }
  return clean
}
const defaults = [
  { title: 'Google', url: 'https://www.google.com/' },
  { title: 'YouTube', url: 'https://www.youtube.com/' },
  { title: 'Wikipedia', url: 'https://it.wikipedia.org/' },
  { title: 'GitHub', url: 'https://github.com/' },
  { title: 'Maps', url: 'https://www.google.com/maps' },
]
const historyLimit = 500
let saved = storedList('saved', []),
  recent = [],
  closed = [],
  shortcuts = storedList('shortcuts', defaults).slice(0, 6)
let engine = read('engine', 'DuckDuckGo')
if (typeof engine !== 'string' || !Object.hasOwn(engines, engine))
  engine = 'DuckDuckGo'
function siteIcon(u) {
  if (!web(u)) return icon('logo')
  const site = new URL(u),
    domain = site.hostname.replace(/^www\./, '') || site.hostname
  let mark =
    domain === 'google.com'
      ? site.pathname.startsWith('/maps')
        ? 'Maps'
        : 'Google'
      : domain === 'youtube.com'
        ? 'YouTube'
        : domain === 'github.com'
          ? 'GitHub'
          : domain === 'wikipedia.org' || domain.endsWith('.wikipedia.org')
            ? 'Wikipedia'
            : null
  return mark ? icon(mark) : elem('i', 'letter', domain[0].toUpperCase())
}
function syncPrefs() {
  document.querySelector('#suggestions').replaceChildren()
  const theme = $('#theme').value
  document.body.classList.toggle(
    'dark',
    theme === 'dark' || (theme === 'system' && systemDark.matches),
  )
  start.classList.toggle('plain', wall.value === 'plain')
  $('#home').hidden = !$('#homeFlag').checked
  links.hidden = !$('#shortcutsFlag').checked
  engine = $('#engine').value
  $('#quickEngine').value = engine
  $('#provider').title = 'Motore di ricerca · ' + engine
  q.placeholder = 'Cerca con ' + engine + ' o inserisci un URL'
  paintScene()
}
function setupPrefs() {
  const quick = $('#quickEngine')
  quick.replaceChildren(...Object.keys(engines).map((n) => new Option(n, n)))
  quick.onchange = () => {
    $('#engine').value = quick.value
    $('#engine').dispatchEvent(new Event('change'))
    q.focus()
  }
  const prefs = {
    theme:
      read('dark', null) === null
        ? 'system'
        : read('dark', false)
          ? 'dark'
          : 'light',
    wall: 'plain',
    homeFlag: false,
    shortcutsFlag: true,
    historyFlag: true,
    memoryFlag: true,
    suggestFlag: true,
    engine,
  }
  for (let [key, fallback] of Object.entries(prefs)) {
    const input = $('#' + key),
      stored = read(key, fallback)
    const checkbox = input.type === 'checkbox'
    if (checkbox)
      input.checked = typeof stored === 'boolean' ? stored : fallback
    else
      input.value = Array.from(input.options).some((o) => o.value === stored)
        ? stored
        : fallback
    let active = checkbox ? input.checked : input.value
    input.onchange = () => {
      const next = checkbox ? input.checked : input.value
      if (persist(key, next)) active = next
      else if (checkbox) input.checked = active
      else input.value = active
      syncPrefs()
      if (key === 'memoryFlag') memoryPreference()
      if (key === 'historyFlag') saveHistory()
    }
  }
  systemDark.addEventListener('change', syncPrefs)
  $('#resetLinks').onclick = () => {
    if (confirm('Ripristinare i collegamenti originali?')) {
      if (!persist('shortcuts', defaults)) return
      shortcuts = defaults.slice()
      drawLinks()
    }
  }
  syncPrefs()
  drawLinks()
}
function editItem(items, index, key) {
  const creating = index === -1,
    item = items[index]
  if (
    (!creating && !item) ||
    (creating && key === 'shortcuts' && items.length >= 6)
  )
    return
  const name = $('#editName'),
    url = $('#editUrl'),
    remove = $('#removeLink')
  editor.querySelector('h2').textContent = creating
    ? 'Aggiungi collegamento'
    : key === 'saved'
      ? 'Modifica preferito'
      : 'Modifica collegamento'
  name.value = item?.title || ''
  $('#folderField').hidden = key !== 'saved'
  $('#editFolder').value = item?.folder || ''
  url.value = item?.url || ''
  url.setCustomValidity('')
  name.setCustomValidity('')
  name.oninput = () => name.setCustomValidity('')
  url.oninput = () => url.setCustomValidity('')
  function finish(next) {
    if (!persist(key, next)) return
    if (key === 'saved') saved = next
    else shortcuts = next
    editor.close()
    drawLinks()
    showState()
    const buttons =
      key === 'saved'
        ? $('#results').querySelectorAll('button.editSaved')
        : links.querySelectorAll('.shortcut > button:first-child')
    buttons[
      Math.min(creating ? next.length - 1 : index, buttons.length - 1)
    ]?.focus()
  }
  remove.hidden = creating
  remove.onclick = () => {
    if (!creating) finish(items.filter((_, i) => i !== index))
  }
  $('#cancel').onclick = () => editor.close()
  $('#editForm').onsubmit = (e) => {
    e.preventDefault()
    let value = url.value.trim()
    const explicit =
      /^[a-z][\w+.-]*:/i.test(value) && !/^[-\w.]+:\d+(?:[/?#]|$)/.test(value)
    const u = web(explicit ? value : 'https://' + value)
    if (!name.value.trim()) {
      name.setCustomValidity('Inserisci un nome')
      name.reportValidity()
      return
    }
    if (!u || items.some((x, i) => i !== index && x.url === u)) {
      url.setCustomValidity(
        'Inserisci un indirizzo HTTPS valido e non duplicato.',
      )
      url.reportValidity()
      return
    }
    const next = items.slice()
    next[creating ? next.length : index] = {
      ...item,
      title: name.value.trim(),
      url: u,
      ...(key === 'saved' ? { folder: $('#editFolder').value.trim() } : {}),
    }
    finish(next)
  }
  editor.showModal()
  name.focus()
}
function drawLinks() {
  links.replaceChildren()
  for (let [i, item] of shortcuts.entries()) {
    let box = elem('div', 'shortcut'),
      b = elem('button'),
      tile = elem('div', 'tile')
    tile.append(siteIcon(item.url))
    b.append(tile, elem('span', '', item.title))
    b.title = item.url
    b.setAttribute('aria-label', item.title)
    b.onclick = (e) => (e.ctrlKey ? add(item.url) : go(item.url))
    b.oncontextmenu = (e) => {
      e.preventDefault()
      editItem(shortcuts, i, 'shortcuts')
    }
    b.onauxclick = (e) => {
      if (e.button === 1) add(item.url)
    }
    let edit = btn('Modifica ' + item.title, 'more', () =>
      editItem(shortcuts, i, 'shortcuts'),
    )
    edit.className = 'edit'
    box.append(b, edit)
    links.append(box)
  }
  if (shortcuts.length < 6) {
    let box = elem('div', 'shortcut'),
      b = elem('button'),
      tile = elem('div', 'tile')
    tile.append(icon('plus'))
    b.setAttribute('aria-label', 'Aggiungi collegamento')
    b.append(tile, elem('span', '', 'Aggiungi'))
    b.onclick = () => editItem(shortcuts, -1, 'shortcuts')
    box.append(b)
    links.append(box)
  }
}
function canFavorite(p) {
  return !!web(p.url) && !p.loading && !p.pending
}
function favorite() {
  const p = current()
  if (!canFavorite(p)) return
  const url = web(p.url)
  const next = saved.some((x) => x.url === url)
    ? saved.filter((x) => x.url !== url)
    : [{ url, title: p.title.trim() || url }, ...saved]
  if (!persist('saved', next)) return
  saved = next
  showState()
}
function library(which) {
  $('#filter').value = ''
  let p = pages.find((x) => x.library)
  if (!p) {
    p = makeTab()
    pages.push(p)
  }
  p.library = which
  p.title = labels[which]
  select(p.id)
  pane.scrollTop = 0
}
function renderLibrary(mode) {
  pane.querySelector('h2').textContent = labels[mode]
  const section = isHistory(mode)
    ? 'recent'
    : mode === 'reader'
      ? 'settings'
      : mode
  for (let b of pane.querySelectorAll('[data-mode]')) {
    b.classList.toggle('chosen', b.dataset.mode === section)
    if (b.dataset.mode === section) b.setAttribute('aria-current', 'page')
    else b.removeAttribute('aria-current')
  }
  $('#historyNav').hidden = !isHistory(mode)
  $('#visits').setAttribute('aria-pressed', String(mode === 'recent'))
  $('#dismissed').setAttribute('aria-pressed', String(mode === 'closed'))
  $('#recoveryHint').hidden = mode !== 'closed'
  $('#sessions').hidden = mode !== 'sessions'
  if (mode === 'sessions') enterSessions()
  $('#readerSettings').hidden = mode !== 'reader'
  if (mode === 'reader') syncReadingControls()
  $('#settings').hidden = mode !== 'settings'
  $('#extensions').hidden = mode !== 'extensions'
  $('#downloads').hidden = mode !== 'downloads'
  if (mode === 'downloads') renderDownloads()
  $('#permissions').hidden = mode !== 'permissions'
  $('#privacy').hidden = mode !== 'privacy'
  $('#importer').hidden = mode !== 'importer'
  if (mode === 'permissions') send('permissionList')
  const listMode = mode === 'saved' || isHistory(mode)
  $('#listTools').hidden = $('#results').hidden = !listMode
  if (listMode) renderList()
}
function renderList() {
  let list = $('#results'),
    s = $('#filter').value.trim().toLowerCase(),
    mode = current().library,
    items =
      mode === 'saved'
        ? saved
        : mode === 'closed'
          ? closed.slice().reverse()
          : recent
  list.replaceChildren()
  $('#closedCount').textContent = String(closed.length)
  $('#clear').hidden = mode !== 'recent' || (!recent.length && !closed.length)
  $('#forgetClosed').hidden = mode !== 'closed' || !closed.length
  $('#reopenAll').hidden = mode !== 'closed' || closed.length < 2 || !!s
  let folder = ''
  const shown =
    mode === 'saved'
      ? items.slice().sort((a, b) => (a.folder || '').localeCompare(b.folder || ''))
      : items
  for (let item of shown) {
    if (!(item.title + ' ' + item.url).toLowerCase().includes(s)) continue
    if (mode === 'saved' && (item.folder || '') !== folder) {
      folder = item.folder || ''
      list.append(elem('h3', 'folderTitle', folder))
    }
    let row = elem('div', 'row'),
      open = elem('button'),
      text = elem('span', 'ellipsis', item.title || item.url)
    text.append(elem('small', '', item.url))
    open.append(siteIcon(item.url), text)
    if (mode === 'closed') {
      if (item.pin) open.append(icon('pin'))
      open.title = 'Riapri ' + item.url
      open.setAttribute(
        'aria-label',
        'Riapri ' +
          (item.pin ? 'scheda fissata ' : '') +
          (item.title || item.url),
      )
      open.onclick = () => restoreClosed([item])
    } else {
      open.onclick = () => add(item.url)
      open.title = item.url
    }
    row.append(open)
    if (items === saved) {
      const edit = btn('Modifica', 'edit', () =>
        editItem(items, items.indexOf(item), 'saved'),
      )
      edit.classList.add('editSaved')
      edit.setAttribute('aria-label', 'Modifica ' + item.title)
      row.append(edit)
    } else
      row.append(
        elem(
          'time',
          '',
          new Date(item.time).toLocaleString('it-IT', {
            ...(new Date(item.time).toDateString() !== new Date().toDateString()
              ? { day: '2-digit', month: '2-digit' }
              : {}),
            hour: '2-digit',
            minute: '2-digit',
          }),
        ),
      )
    const remove = btn('Rimuovi', 'trash', () => {
      const index = Array.from(list.children).indexOf(row)
      if (items === saved) {
        const next = saved.filter((x) => x !== item)
        if (!persist('saved', next)) return
        saved = next
      } else if (mode === 'closed') closed = closed.filter((x) => x !== item)
      else {
        recent = recent.filter((x) => x !== item)
        closed = closed.filter((x) => x.url !== item.url)
        saveHistory()
      }
      showState()
      const nextRow = list.children[Math.min(index, list.children.length - 1)]
      ;(nextRow?.querySelector('button:last-child') || $('#filter')).focus()
    })
    if (mode === 'recent')
      remove.title = 'Rimuovi dalla cronologia e dalle schede chiuse'
    remove.setAttribute('aria-label', remove.title + ' ' + item.title)
    row.append(remove)
    list.append(row)
  }
  if (!list.childElementCount)
    list.append(
      elem(
        'div',
        'empty',
        s
          ? 'Nessun risultato'
          : items === saved
            ? 'Usa la stella nella barra per salvare una pagina.'
            : mode === 'closed'
              ? 'Nessuna scheda da riaprire.'
              : 'Nessuna pagina nella cronologia.',
      ),
    )
}
function remember(p) {
  if (!web(p.url) || !$('#historyFlag').checked) return
  recent = [
    { url: p.url, title: tabTitle(p), time: Date.now() },
    ...recent.filter((x) => x.url !== p.url),
  ].slice(0, historyLimit)
  saveHistory()
}
// La cronologia resta sul PC solo se l'opzione è attiva; altrimenti la copia sparisce.
function saveHistory() {
  if ($('#historyFlag').checked) persist('history', recent)
  else localStorage.removeItem('aegis.history')
}
function loadHistory() {
  if (!$('#historyFlag').checked) return
  const stored = read('history', [])
  if (!Array.isArray(stored)) return
  recent = stored
    .filter(
      (x) =>
        web(x?.url) &&
        typeof x.title === 'string' &&
        Number.isFinite(x.time),
    )
    .slice(0, historyLimit)
}
$('#visits').onclick = () => library('recent')
$('#dismissed').onclick = () => library('closed')
$('#reopenAll').onclick = () => restoreClosed(closed)
$('#forgetClosed').onclick = () => {
  if (
    confirm(
      'Svuotare l’elenco delle schede chiuse? Le pagine visitate resteranno nella cronologia.',
    )
  ) {
    closed = []
    showState()
    $('#filter').focus()
  }
}
$('#clear').onclick = () => {
  if (confirm('Cancellare la cronologia e le schede chiuse?')) {
    recent = []
    closed = []
    saveHistory()
    showState()
  }
}
$('#filter').oninput = renderList
$('#filter').setAttribute('aria-label', 'Filtra per titolo o sito')
editor.setAttribute('aria-labelledby', 'editorTitle')
editor.querySelector('h2').id = 'editorTitle'
$('#results').setAttribute('aria-live', 'polite')
for (let b of pane.querySelectorAll('[data-mode]'))
  b.onclick = () => library(b.dataset.mode)
for (let h of $('#settings').querySelectorAll('h3')) {
  let group = elem('div', 'group')
  h.after(group)
  while (group.nextElementSibling?.tagName === 'LABEL')
    group.append(group.nextElementSibling)
}
