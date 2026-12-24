let pages = [],
  id = 0,
  seq = 0
function post(op, n, value = '') {
  window.ipc.postMessage(JSON.stringify([op, n, value]))
}
function send(op, data = '') {
  post(op, id, data)
}
function current() {
  return pages.find((p) => p.id === id)
}
function tabUrl(p) {
  return web(p.pending || p.url)
}
function tabTitle(p) {
  if (p.pending && p.pending !== p.url) return p.pending
  return p.title.trim() || tabUrl(p) || 'Nuova scheda'
}
function makeTab() {
  return {
    id: ++seq,
    title: 'Nuova scheda',
    url: '',
    loading: false,
    pin: false,
  }
}
// Timers belong to the trusted toolbar. Background pages may throttle JS.
// Pausing a view retains its document, navigation stack and form fields.
const idleTimers = new Map()
function clearIdle(tab) {
  clearTimeout(idleTimers.get(tab.id))
  idleTimers.delete(tab.id)
}
function scheduleIdle(tab, delay = 10000) {
  clearIdle(tab)
  if (
    !$('#memoryFlag').checked ||
    tab === current() ||
    studio.inSplit(tab.id) ||
    tab.pin ||
    tab.sleeping ||
    tab.paused ||
    !tab.url ||
    tab.loading ||
    !pages.includes(tab)
  )
    return
  idleTimers.set(
    tab.id,
    setTimeout(() => {
      idleTimers.delete(tab.id)
      if (tab.job) {
        scheduleIdle(tab, 30000)
        return
      }
      if (
        tab !== current() &&
        !tab.pin &&
        !tab.loading &&
        !tab.sleeping &&
        pages.includes(tab) &&
        $('#memoryFlag').checked
      )
        post('idle', tab.id)
    }, delay),
  )
}
function idleResult(key, paused, keep = false) {
  const tab = pages.find((t) => t.id === key)
  if (!tab || tab === current() || !$('#memoryFlag').checked || tab.pin) {
    if (paused) post('wake', key)
    return
  }
  tab.paused = paused
  tab.pausedAt = Date.now()
  tab.keep = keep
  if (!paused) scheduleIdle(tab, 60000)
  else draw()
}
function memoryPreference() {
  const enabled = $('#memoryFlag').checked
  send('memory', enabled ? 'on' : 'off')
  for (const tab of pages) {
    if (!enabled) tab.paused = false
    scheduleIdle(tab)
  }
  draw()
}
// Dopo cinque minuti in pausa la vista viene chiusa e la RAM torna libera.
const DISCARD_AFTER = 5 * 60 * 1000
function discardIdle() {
  if (!$('#memoryFlag').checked || downloads.some((d) => d.state === 'running'))
    return
  for (const p of pages)
    if (!p.keep && releasable(p) && Date.now() - p.pausedAt >= DISCARD_AFTER)
      discard(p)
}
setInterval(discardIdle, 30000)
function releasable(p) {
  return !!(
    p.paused &&
    p !== current() &&
    !studio.inSplit(p.id) &&
    !p.pin &&
    !p.loading &&
    !p.job &&
    web(p.url) &&
    pages.includes(p)
  )
}
function releaseTab(p) {
  if (!releasable(p)) return
  if (
    !confirm(
      'Liberare la memoria di questa scheda? Quando la riapri, Aegis ricaricherà la pagina. Potresti perdere modifiche non salvate e la posizione di lettura.',
    )
  )
    return
  discard(p)
}
function discard(p) {
  clearIdle(p)
  forgetTranslation(p)
  post('drop', p.id, String(p.id))
  // Retire the view's ID so late callbacks cannot mutate its replacement.
  p.id = ++seq
  p.paused = false
  p.sleeping = true
  p.extensionProfile = false
  p.visited = false
  draw()
  snapshot()
}
function pinTab(p) {
  p.pin = !p.pin
  if (p.pin && p.paused) {
    post('wake', p.id)
    p.paused = false
  }
  scheduleIdle(p)
  pages.sort((a, b) => Number(b.pin) - Number(a.pin))
  draw()
  revealTab()
}
function revealTab() {
  tabs
    .querySelector('.active')
    ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}
function reorder(a, b) {
  let from = pages.findIndex((p) => p.id === a),
    to = pages.findIndex((p) => p.id === b)
  if (from < 0 || to < 0 || from === to || pages[from].pin !== pages[to].pin)
    return
  pages.splice(to, 0, pages.splice(from, 1)[0])
  draw()
  revealTab()
}
function draw() {
  const scroll = tabs.scrollLeft
  const focused = document.activeElement?.getAttribute?.('role') === 'tab'
  tabs.replaceChildren()
  for (const p of pages) {
    const t = elem('button', 'tab'),
      name = elem('span', '', tabTitle(p)),
      x = elem('b')
    t.classList.toggle('active', p.id === id)
    t.classList.toggle('loading', p.loading)
    t.classList.toggle('pinned', p.pin)
    const url = tabUrl(p)
    t.title =
      name.textContent + (url && url !== name.textContent ? '\n' + url : '')
    if (p.paused) t.title += '\nIn pausa per risparmiare memoria'
    if (p.sleeping) t.title += '\nLa pagina verrà caricata all’apertura'
    t.setAttribute('role', 'tab')
    t.dataset.id = p.id
    t.tabIndex = p.id === id ? 0 : -1
    t.setAttribute('aria-selected', String(p.id === id))
    t.setAttribute('aria-label', name.textContent)
    t.draggable = true
    t.ondragstart = (e) =>
      e.dataTransfer.setData('application/x-aegis-tab', String(p.id))
    t.ondragover = (e) => {
      if (e.dataTransfer.types.includes('application/x-aegis-tab'))
        e.preventDefault()
    }
    t.ondrop = (e) => {
      e.preventDefault()
      reorder(Number(e.dataTransfer.getData('application/x-aegis-tab')), p.id)
    }
    t.onclick = () => select(p.id)
    t.onauxclick = (e) => {
      if (e.button === 1) closeTab(p.id)
    }
    t.oncontextmenu = (e) => tabMenu(e, p)
    x.title = 'Chiudi scheda'
    x.append(icon('close'))
    x.onclick = (e) => {
      e.stopPropagation()
      closeTab(p.id)
    }
    t.append(
      p.loading
        ? elem('i')
        : p.library
          ? icon(
              p.library === 'sessions'
                ? 'windows'
                : p.library === 'extensions'
                  ? 'extensions'
                  : p.library === 'recent' || p.library === 'closed'
                    ? 'history'
                    : p.library === 'settings' || p.library === 'reader'
                      ? 'settings'
                      : 'star',
            )
          : siteIcon(p.url),
      name,
      x,
    )
    tabs.append(t)
  }
  studio.decorate()
  tabs.scrollLeft = scroll
  if (focused) tabs.querySelector('.active')?.focus({ preventScroll: true })
  snapshot()
}
function showState() {
  const p = current(),
    marked = saved.some((x) => x.url === p.url)
  localExtensions.indicate(p)
  $('#star').disabled = !canFavorite(p)
  $('#star').title = marked ? 'Rimuovi dai preferiti' : 'Aggiungi ai preferiti'
  $('#star').classList.toggle('marked', marked)
  $('#statusIcon').replaceChildren(icon(p.url ? 'globe' : 'search'))
  for (const key of ['back', 'forward']) $('#' + key).disabled = !p.url
  const action = $('#reload')
  action.disabled = !p.url && !p.loading
  action.title = p.loading ? 'Interrompi caricamento' : 'Ricarica'
  action.setAttribute('aria-label', action.title)
  action.replaceChildren(icon(p.loading ? 'close' : 'reload'))
  $('nav').classList.toggle('loading', p.loading)
  showReading(p)
  showLanguage(p)
  storeButton(p)
  start.hidden = !!(p.library || p.url || p.loading)
  pane.hidden = !p.library
  if (p.library) renderLibrary(p.library)
  studio.changed()
}
function select(n) {
  const p = pages.find((x) => x.id === n)
  if (!p) return
  dismiss()
  document.querySelector('#suggestions').replaceChildren()
  const previous = current()
  if (previous && !previous.url && !previous.library && !previous.loading)
    previous.draft = q.value
  id = n
  clearIdle(p)
  p.paused = false
  if (previous && previous !== p) scheduleIdle(previous)
  q.value = p.draft || ''
  q.setCustomValidity('')
  addr.setCustomValidity('')
  addr.value = p.pending || p.url
  draw()
  showState()
  send('select')
  if (p.sleeping) {
    p.sleeping = false
    go(p.url)
    if (p.zoom && p.zoom !== 1) send('zoom', String(p.zoom))
  }
  revealTab()
}
function add(url = '', after = 0) {
  const p = makeTab(),
    index = pages.findIndex((x) => x.id === after)
  if (index < 0) pages.push(p)
  else
    pages.splice(Math.max(index + 1, pages.filter((x) => x.pin).length), 0, p)
  select(p.id)
  if (url) go(url)
  else addr.focus()
}
function closeGroup(predicate) {
  const victims = pages.filter((x) => predicate(x) && !x.pin)
  if (victims.length > 1 && !confirm('Chiudere ' + victims.length + ' schede?'))
    return
  removeTabs(victims)
}
function closeTab(n) {
  const p = pages.find((x) => x.id === n)
  if (p) removeTabs([p])
}
function removeTabs(victims) {
  if (!victims.length) return
  dismiss()
  const removed = new Set(victims)
  studio.forget(victims.map((p) => p.id))
  const active = current()
  const neighbor = pages
    .slice(pages.indexOf(active) + 1)
    .find((p) => !removed.has(p))
  recordClosed(removed)
  for (const p of victims) {
    clearIdle(p)
    forgetTranslation(p)
    send('drop', String(p.id))
  }
  pages = pages.filter((p) => !removed.has(p))
  // Only activate a survivor. Selecting each intermediate tab would wake
  // restored pages that the user just decided to close.
  if (!pages.length) add()
  else if (removed.has(active)) select((neighbor || pages.at(-1)).id)
  else {
    draw()
    if (isHistory(active.library)) renderList()
  }
}
function home() {
  let p = current()
  forgetTranslation(p)
  send('drop', String(p.id))
  const next = makeTab()
  next.pin = p.pin
  pages[pages.indexOf(p)] = next
  select(next.id)
  q.focus()
}
function normalizeAddress(s) {
  if (typeof s !== 'string') return ''
  s = s.trim()
  if (!s || /[\u0000-\u001f\u007f\\]/.test(s)) return ''
  // Do not turn malformed explicit URLs, ports or embedded credentials into
  // searches. Leave escaping of path, query and fragment to the URL parser.
  const prefix = /^(?:https?:)?\/\//i.exec(s)
  if (prefix) {
    const rest = s.slice(prefix[0].length)
    if (!rest || /^[/?#]/.test(rest)) return ''
    return web('https://' + rest)
  }
  if (s.startsWith('/')) return ''
  const authority = s.split(/[/?#]/, 1)[0]
  const hostAndPort = /^(?:localhost|[^\s/:@]+\.[^\s/:@]+):\d+$/i.test(
    authority,
  )
  const operator =
    /^(?:site|filetype|intitle|inurl|intext|before|after):\S/i.test(s)
  if (!operator && /^[a-z][\w+.-]*:/i.test(s) && !hostAndPort) return ''
  if (
    !operator &&
    !/\s/.test(authority) &&
    (authority.includes('.') ||
      authority.startsWith('[') ||
      /^localhost$/i.test(authority) ||
      hostAndPort ||
      authority.includes('@'))
  )
    return web('https://' + s)
  try {
    return engines[engine] + encodeURIComponent(s)
  } catch {
    return ''
  }
}
function go(value, field = addr) {
  const u = normalizeAddress(value)
  if (!u) {
    field.setCustomValidity(
      'Indirizzo non valido. Usa HTTPS senza credenziali.',
    )
    field.reportValidity()
    return false
  }
  dismiss()
  field.setCustomValidity('')
  addr.setCustomValidity('')
  $('#suggestions').replaceChildren()
  addr.blur()
  q.blur()
  Object.assign(current(), {
    previousSection: current().library || current().previousSection,
    library: false,
    loading: true,
    pending: u,
    titleBeforeNavigation: current().title,
    visited: false,
    draft: '',
  })
  addr.value = u
  draw()
  showState()
  send('go', u)
  return true
}
function stopOrReload() {
  const p = current()
  if (!p.loading) {
    if (p.url) send('reload')
    return
  }
  if (!p.url) {
    send('drop', String(id))
    // Discard the pending view and ignore any callbacks still in flight.
    p.id = ++seq
    id = p.id
    send('select')
  } else send('stop')
  p.loading = false
  p.pending = ''
  p.library = p.previousSection || false
  delete p.previousSection
  delete p.titleBeforeNavigation
  addr.value = p.url
  draw()
  showState()
}
function update(n, k, v) {
  const p = pages.find((x) => x.id === n)
  if (!p) return
  if (k === 'error') {
    p.library = p.previousSection || false
    delete p.previousSection
    p.pending = ''
    p.loading = false
    delete p.titleBeforeNavigation
    draw()
    if (id === n) {
      showState()
      addr.value = p.url
      alert('Aegis non ha potuto aprire questa pagina.')
    }
    return
  }
  if (k === 'url') {
    v = web(v)
    if (!v) return
    forgetTranslation(p)
    delete p.previousSection
    // Dopo un reindirizzamento il titolo può essere già arrivato: va tenuto.
    if (
      v !== p.url &&
      !(p.loading && p.titleFresh) &&
      (!p.pending || p.title === p.titleBeforeNavigation)
    )
      p.title = new URL(v).hostname
    delete p.titleBeforeNavigation
  }
  p[k] = v
  if (k === 'title') p.titleFresh = p.loading
  if (k === 'url') {
    p.loading = true
    p.pending = ''
    p.visited = false
    if (n === id && document.activeElement !== addr) addr.value = v
  }
  if (k === 'visited') {
    p.loading = false
    p.titleFresh = false
    if (n !== id) scheduleIdle(p)
    if (readingEnabled(p)) applyReading(p)
    remember(p)
    studio.visited(p)
  }
  if (k === 'title' && p.visited && $('#historyFlag').checked) {
    let found = recent.find((x) => x.url === p.url)
    if (found) {
      found.title = tabTitle(p)
      saveHistory()
    }
  }
  if (id === n) showState()
  else if (
    current().library === 'recent' &&
    (k === 'visited' || (k === 'title' && p.visited))
  )
    renderList()
  draw()
}
tabs.addEventListener(
  'wheel',
  (e) => {
    tabs.scrollLeft += e.deltaY
  },
  { passive: true },
)
tabs.addEventListener('keydown', (e) => {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
  const index = pages.indexOf(current())
  let next
  switch (e.key) {
    case 'ArrowLeft':
      next = pages.at(index - 1)
      break
    case 'ArrowRight':
      next = pages[(index + 1) % pages.length]
      break
    case 'Home':
      next = pages[0]
      break
    case 'End':
      next = pages.at(-1)
      break
    case 'Delete':
      break
    default:
      return
  }
  e.preventDefault()
  if (next) select(next.id)
  else closeTab(id)
})
document.addEventListener('keydown', (e) => {
  if (editor.open || $('#mvDialog').open || e.defaultPrevented) return
  if (e.key === 'Escape') {
    if (menuActive) dismiss()
    else if (current().loading && document.activeElement !== addr)
      stopOrReload()
    else {
      addr.value = current().pending || current().url
      addr.setCustomValidity('')
      addr.blur()
    }
    return
  }
  if (e.altKey && e.key === 'Home') {
    home()
    return
  }
  if (!e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return
  if (shortcut(e.key.toLowerCase(), e.shiftKey)) e.preventDefault()
})
// Usata dalla barra e, tramite il programma, quando il focus è su una pagina.
function shortcut(key, shift) {
  if (editor.open || $('#mvDialog').open) return false
  if (shift && !['t', 'a', 'n', 'tab', 'r'].includes(key)) return false
  let f = {
    l: () => {
      addr.focus()
      addr.select()
    },
    t: shift ? reopen : () => add(),
    w: () => closeTab(id),
    d: favorite,
    h: () => library('recent'),
    b: () => library('saved'),
    r: () => send('reload'),
    n: () => openWindow('', shift || aegisMode === 'private'),
    j: () => library('downloads'),
  }[key]
  if (shift && key === 'a') f = searchTabs
  if (/^[1-9]$/.test(key))
    f = () => {
      let p = key === '9' ? pages.at(-1) : pages[Number(key) - 1]
      if (p) select(p.id)
    }
  if (key === 'tab')
    f = () =>
      select(
        pages[
          (pages.indexOf(current()) + (shift ? -1 : 1) + pages.length) %
            pages.length
        ].id,
      )
  if (!f) return false
  dismiss()
  f()
  return true
}
