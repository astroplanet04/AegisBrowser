// Files are indexed by the Windows host. Previewing a source never opens a URL.
let sources = null,
  sessionMode = '',
  sessionToken = 0,
  previewRows = [],
  windowRows = [],
  visibleRows = []
const stamp = (t) =>
  new Date(t).toLocaleString('it-IT', {
    dateStyle: 'short',
    timeStyle: 'short',
  })
function choices(selector, items) {
  const pick = $(selector)
  pick.replaceChildren(...items.map(([v, name]) => new Option(name, String(v))))
  pick.disabled = !items.length
}
function sessionStatus(message) {
  $('#sourceStatus').textContent = message
}
function resetSource() {
  sessionToken++
  previewRows = []
  windowRows = []
  visibleRows = []
  $('#sessionChoice').hidden = true
  $('#sourceTabs').replaceChildren()
  $('#readSource').disabled = $('#sourceFile').disabled
  sessionStatus('')
}
function sessionSources(rows) {
  sources = rows
  $('#updateSources').disabled = false
  choices(
    '#sourceBrowser',
    [...new Set(rows.map((r) => r.browser))].map((v) => [v, v]),
  )
  if (sessionMode === 'browser') profiles()
}
function profiles() {
  const list = sources.filter(
    (row) => row.browser === $('#sourceBrowser').value,
  )
  choices(
    '#sourceProfile',
    [...new Set(list.map((r) => r.profile))].map((v) => [
      v,
      v === 'Default' ? 'Predefinito' : v,
    ]),
  )
  sourceFiles()
}
function sourceFiles() {
  const rows = sources
    .map((r, i) => [i, r])
    .filter(
      ([, r]) =>
        r.browser === $('#sourceBrowser').value &&
        r.profile === $('#sourceProfile').value,
    )
  choices(
    '#sourceFile',
    rows.map(([i, r], n) => [
      i,
      r.label + ' · ' + stamp(r.when) + (n === 0 ? ' · più recente' : ''),
    ]),
  )
  resetSource()
  if (!rows.length)
    sessionStatus(
      'Nessuna sessione rilevata. Puoi incollare gli indirizzi nella scheda Incolla.',
    )
}
function scanSessions() {
  resetSource()
  $('#updateSources').disabled = $('#readSource').disabled = true
  sessionStatus('Ricerca dei salvataggi…')
  queueMicrotask(() => {
    if (sessionMode === 'browser' && current()?.library === 'sessions')
      send('sessionList')
  })
}
function enterSessions() {
  if (!sessionMode) chooseSource('browser')
}
function chooseSource(mode) {
  sessionMode = mode
  resetSource()
  for (const b of document.querySelectorAll('[data-source]'))
    b.setAttribute('aria-pressed', String(b.dataset.source === mode))
  $('#sessionBrowser').hidden = mode !== 'browser'
  $('#sessionPaste').hidden = mode !== 'paste'
  $('#sessionArchive').hidden = mode !== 'archive'
  $('#copyToArchive').hidden = mode === 'archive'
  if (mode === 'browser') {
    if (sources === null) scanSessions()
    else profiles()
  }
  if (mode === 'archive') archives()
}
function transferable(value) {
  const url = web(value)
  if (!url || url.length > 8192) return ''
  const u = new URL(url)
  const secrets =
    /token|password|secret|session|signature|api_?key|^(code|key|sid|auth|sig|ticket|sso|jwt|samlresponse)$/i
  if (
    [...u.searchParams.keys()].some((k) => secrets.test(k)) ||
    u.hash
      .slice(1)
      .split(/[?&/]/)
      .some((s) => s.includes('=') && secrets.test(s.split('=')[0]))
  )
    return ''
  return url
}
function sessionPreview(request, data) {
  if (request !== sessionToken || sessionMode !== 'browser') return
  $('#readSource').disabled = false
  if (data.error) {
    sessionStatus(data.error)
    return
  }
  const src = sources[Number($('#sourceFile').value)]
  loadRows(
    data.tabs,
    src.browser + ' · ' + src.profile + ' · ' + stamp(src.when),
    data.skipped,
  )
}
function loadRows(rows, name, skipped = 0) {
  resetSource()
  const list = rows
    .map((t) => ({ ...t, url: transferable(t?.url) }))
    .filter((t) => t.url)
  skipped += rows.length - list.length
  if (list.length > 5000) {
    sessionStatus('Scegli un gruppo di massimo 5.000 schede.')
    return
  }
  if (!list.length) {
    sessionStatus(
      'Nessuna scheda HTTPS importabile. Prova un altro salvataggio.',
    )
    return
  }
  previewRows = list.map((t) => ({
    ...t,
    window: Number.isInteger(t.window) ? t.window : 1,
    chosen: true,
    title:
      typeof t.title === 'string' && t.title.trim()
        ? t.title.slice(0, 256)
        : new URL(t.url).hostname,
  }))
  $('#sessionChoice').hidden = false
  $('#sessionName').value = name.slice(0, 70)
  $('#sessionFilter').value = ''
  $('#skipDuplicates').checked = false
  const groups = [...new Set(previewRows.map((t) => t.window))]
  choices('#sourceWindow', [
    [0, 'Tutte le finestre (' + groups.length + ')'],
    ...groups.map((n) => [
      n,
      'Finestra ' +
        n +
        ' · ' +
        previewRows.filter((t) => t.window === n).length,
    ]),
  ])
  sessionStatus(
    skipped
      ? skipped +
          ' schede escluse per indirizzo interno, non HTTPS o con parametri riservati.'
      : '',
  )
  filterSessions()
}
function filterSessions() {
  const n = Number($('#sourceWindow').value)
  const term = $('#sessionFilter').value.trim().toLowerCase()
  windowRows = previewRows.filter((t) => !n || n === t.window)
  visibleRows = windowRows.filter((t) =>
    (t.title + ' ' + t.url).toLowerCase().includes(term),
  )
  const container = $('#sourceTabs')
  const fragment = document.createDocumentFragment()
  let previous
  for (const item of visibleRows) {
    if (!n && previous !== item.window)
      fragment.append(
        elem(
          'div',
          'windowName',
          'Finestra ' + item.window + (item.active ? ' · attiva' : ''),
        ),
      )
    previous = item.window
    const label = elem('label'),
      input = elem('input'),
      body = elem('span', 'ellipsis', item.title || new URL(item.url).hostname)
    input.type = 'checkbox'
    input.checked = item.chosen
    input.onchange = () => {
      item.chosen = input.checked
      selectionStatus()
    }
    body.append(elem('small', 'ellipsis', item.url))
    label.title = item.url
    label.append(input, body)
    if (item.selected) label.append(elem('small', 'currentTab', 'Attiva'))
    if (item.pin) label.append(icon('tack'))
    fragment.append(label)
  }
  if (!visibleRows.length)
    fragment.append(elem('p', 'muted', 'Nessun risultato.'))
  container.replaceChildren(fragment)
  selectionStatus()
}
function selectedSession() {
  const seen = new Set(pages.map(tabUrl)),
    unique = $('#skipDuplicates').checked
  return windowRows.filter((t) => {
    if (!t.chosen || (unique && seen.has(t.url))) return false
    seen.add(t.url)
    return true
  })
}
function selectionStatus() {
  const n = selectedSession().length,
    selected = visibleRows.filter((t) => t.chosen).length
  const all = $('#chooseAll')
  all.indeterminate = selected > 0 && selected < visibleRows.length
  all.checked = !!selected && selected === visibleRows.length
  all.disabled = !visibleRows.length
  $('#openSource').disabled = $('#storeSource').disabled = !n
  $('#selectionCount').textContent =
    n + (n === 1 ? ' scheda selezionata' : ' schede selezionate')
}
function archiveData() {
  const data = read('archives', [])
  return Array.isArray(data)
    ? data.filter((v) => typeof v?.name === 'string' && Array.isArray(v.tabs))
    : []
}
function archives() {
  const items = archiveData()
  choices(
    '#archiveList',
    items.map((s, i) => [
      i,
      s.name + ' · ' + s.tabs.length + ' · ' + stamp(s.time),
    ]),
  )
  $('#deleteArchive').disabled = !items.length
  if (items.length) loadArchive()
  else {
    resetSource()
    sessionStatus(
      'Qui puoi salvare le schede aperte o una copia da un altro browser.',
    )
  }
}
function loadArchive() {
  const item = archiveData()[Number($('#archiveList').value)]
  if (item) loadRows(item.tabs, item.name)
}
function storeCopy(rows, name) {
  const tabs = []
  for (const t of rows) {
    const url = transferable(t.url)
    if (url)
      tabs.push({
        url,
        title: t.title?.slice(0, 256) || '',
        pin: !!t.pin,
        selected: !!t.selected,
        active: !!t.active,
        window: t.window || 1,
        zoom: t.zoom,
      })
  }
  if (!tabs.length) {
    sessionStatus('Apri una scheda HTTPS per salvarla.')
    return
  }
  const item = {
    time: Date.now(),
    tabs,
    name: name.trim().slice(0, 70) || 'Sessione ' + stamp(Date.now()),
  }
  if (!persist('archives', [item, ...archiveData()])) return
  $('#currentName').value = ''
  chooseSource('archive')
  sessionStatus(
    'Copia salvata su questo PC. ' +
      tabs.length +
      ' schede su ' +
      rows.length +
      '.',
  )
}
function captureTabs() {
  const rows = pages.filter(tabUrl).map((p) => ({
    url: tabUrl(p),
    pin: p.pin,
    zoom: p.zoom,
    title: tabTitle(p),
    selected: p === current(),
    active: true,
    window: 1,
  }))
  if (current().library !== 'sessions') {
    library('sessions')
    chooseSource('archive')
  }
  storeCopy(rows, $('#currentName').value)
}
function importSelected() {
  const chosen = selectedSession()
  if (!chosen.length) return
  const active =
    chosen.find((r) => r.active && r.selected) ||
    chosen.find((r) => r.selected) ||
    chosen[0]
  const incoming = chosen.map(sleepingTab)
  if (incoming.some((t) => !t)) return
  pages.push(...incoming)
  pages.sort((a, b) => Number(b.pin) - Number(a.pin))
  select(incoming[chosen.indexOf(active)].id)
  selectionStatus()
  sessionStatus('Schede aggiunte in Aegis · ' + incoming.length)
}
for (const button of document.querySelectorAll('[data-source]'))
  button.onclick = () => chooseSource(button.dataset.source)
$('#importSettings').onclick = () => {
  library('sessions')
  chooseSource('browser')
}
$('#updateSources').onclick = scanSessions
$('#sourceBrowser').onchange = profiles
$('#sourceProfile').onchange = sourceFiles
$('#sourceFile').onchange = resetSource
$('#readSource').onclick = () => {
  if (!$('#sourceFile').value) return
  resetSource()
  $('#readSource').disabled = true
  sessionStatus('Lettura della sessione…')
  send(
    'sessionPreview',
    JSON.stringify([sessionToken, Number($('#sourceFile').value)]),
  )
}
$('#parseTabs').onclick = () =>
  loadRows(
    $('#pasteTabs')
      .value.split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((url) => ({ url })),
    'Indirizzi ' + stamp(Date.now()),
  )
$('#pasteTabs').oninput = resetSource
$('#sourceWindow').onchange = filterSessions
$('#sessionFilter').oninput = filterSessions
$('#skipDuplicates').onchange = selectionStatus
$('#chooseAll').onchange = () => {
  for (const t of visibleRows) t.chosen = $('#chooseAll').checked
  filterSessions()
}
$('#openSource').onclick = importSelected
$('#storeSource').onclick = () =>
  storeCopy(selectedSession(), $('#sessionName').value)
$('#captureSession').onclick = captureTabs
$('#archiveList').onchange = loadArchive
$('#deleteArchive').onclick = () => {
  const items = archiveData(),
    index = Number($('#archiveList').value)
  if (
    !items[index] ||
    !confirm('Eliminare la copia «' + items[index].name + '» da Aegis?')
  )
    return
  items.splice(index, 1)
  if (persist('archives', items)) archives()
}
