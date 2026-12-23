// Only explicit opt-in writes tab URLs to the profile. Restored tabs load on selection.
let previousState = ''
function snapshot() {
  if (aegisMode || !$('#restoreFlag').checked) return
  const urls = pages.filter(tabUrl)
  const state = {
    active: urls.indexOf(current()),
    items: urls.map((x) => ({
      url: tabUrl(x),
      title: tabTitle(x),
      pin: x.pin,
      zoom: x.zoom,
      group: x.group,
    })),
  }
  const data = JSON.stringify(state)
  if (data !== previousState && persist('session', state) !== false)
    previousState = data
}
function toggleRestore() {
  const enabled = $('#restoreFlag').checked
  if (enabled) {
    if (persist('restoreFlag', true) === false) {
      $('#restoreFlag').checked = false
      return
    }
    snapshot()
    return
  }
  previousState = ''
  try {
    // Removing both keys also works when the origin has run out of quota.
    localStorage.removeItem('aegis.restoreFlag')
    localStorage.removeItem('aegis.session')
  } catch {
    alert('Impossibile rimuovere i dati della sessione dal dispositivo.')
  }
}
function sleepingTab(item) {
  const url = web(item?.url)
  if (!url) return null
  return {
    ...makeTab(),
    url,
    title:
      typeof item.title === 'string' && item.title.trim() ? item.title : url,
    pin: item.pin === true,
    ...(typeof item.group?.name === 'string' &&
    /^#[0-9a-f]{6}$/i.test(item.group.color)
      ? { group: { name: item.group.name.slice(0, 24), color: item.group.color } }
      : {}),
    zoom:
      Number.isFinite(item.zoom) && item.zoom >= 0.5 && item.zoom <= 3
        ? item.zoom
        : 1,
    sleeping: true,
  }
}
function begin() {
  const state =
    !aegisMode && $('#restoreFlag').checked ? read('session', null) : null
  let active
  if (Array.isArray(state?.items)) {
    for (const [index, item] of state.items.entries()) {
      const restored = sleepingTab(item)
      if (!restored) continue
      if (index === state.active) active = restored
      pages.push(restored)
    }
    // Preserve the selected object even if earlier records were invalid.
    pages.sort((a, b) => Number(b.pin) - Number(a.pin))
  }
  if (active) select(active.id)
  else add()
}
// Closed tabs live only in this window. Undo a batch from left to right so
// each insertion restores the original position before the next insertion.
function recordClosed(removed) {
  if (!$('#historyFlag').checked) return
  const time = Date.now()
  for (let index = pages.length - 1; index >= 0; index--) {
    const p = pages[index]
    if (!removed.has(p)) continue
    const url = tabUrl(p)
    if (url)
      closed.push({
        url,
        title: tabTitle(p),
        pin: p.pin,
        group: p.group,
        zoom: p.zoom,
        index,
        time,
      })
  }
  closed = closed.slice(-20)
}
function restoreClosed(items) {
  const chosen = new Set(items)
  const restored = new Set()
  let first
  for (const item of closed.slice().reverse()) {
    if (!chosen.has(item)) continue
    const p = sleepingTab(item)
    if (!p) continue
    const pins = pages.filter((x) => x.pin).length
    const index = p.pin
      ? Math.min(item.index, pins)
      : Math.max(item.index, pins)
    pages.splice(index, 0, p)
    restored.add(item)
    first ??= p
  }
  if (!first) return
  closed = closed.filter((item) => !restored.has(item))
  select(first.id)
}
function reopen() {
  if (closed.length) restoreClosed([closed.at(-1)])
}
function suggest(field) {
  field.setCustomValidity('')
  const term = field.value.trim().toLowerCase(),
    list = $('#suggestions')
  list.replaceChildren()
  if (!term || !$('#suggestFlag').checked) return
  const found = new Set()
  for (const x of [...pages, ...saved, ...recent, ...shortcuts]) {
    if (
      !web(x.url) ||
      found.has(x.url) ||
      !(x.title + ' ' + x.url).toLowerCase().includes(term)
    )
      continue
    found.add(x.url)
    list.append(new Option(x.title, x.url))
    if (found.size === 7) break
  }
}
$('#restoreFlag').checked =
  !aegisMode && read('restoreFlag', false) === true
$('#restoreFlag').onchange = toggleRestore
