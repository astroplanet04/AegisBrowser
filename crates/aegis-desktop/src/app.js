for (let e of document.querySelectorAll('[data-icon]'))
  e.prepend(icon(e.dataset.icon))
for (const el of document.querySelectorAll('button[title]')) {
  if (!el.textContent.trim() && !el.hasAttribute('aria-label'))
    el.setAttribute('aria-label', el.title)
}
for (let op of ['min', 'max', 'quit', 'back', 'forward'])
  $('#' + op).onclick = () => send(op)
$('#reload').onclick = stopOrReload
$('#home').onclick = home
$('#newTab').onclick = () => add()
$('#more').onclick = mainMenu
$('#tabSearch').onclick = searchTabs
$('#star').removeAttribute('aria-label')
$('#star').onclick = favorite
$('#bookmarks').onclick = () => library('saved')
$('#customize').onclick = () => library('settings')
$('#location').onsubmit = (e) => {
  e.preventDefault()
  go(addr.value)
}
$('#search').onsubmit = (e) => {
  e.preventDefault()
  if (go(q.value, q)) q.value = ''
}
addr.onfocus = () => addr.select()
addr.onblur = () => {
  const p = current()
  if (!p) return
  addr.value = p.pending || p.url
  addr.setCustomValidity('')
  $('#suggestions').replaceChildren()
}
for (let field of [q, addr]) field.oninput = () => suggest(field)
let lastPress = 0
$('#space').onmousedown = (e) => {
  if (e.button) return
  let now = Date.now()
  send(now - lastPress < 350 ? 'max' : 'drag')
  lastPress = now
}
document.addEventListener(
  'mousedown',
  (e) => {
    if (e.button || editor.open || !popup.hidden) return
    let d =
      (e.clientY < 4
        ? 'n'
        : innerHeight > 88 && e.clientY >= innerHeight - 4
          ? 's'
          : '') + (e.clientX < 4 ? 'w' : e.clientX >= innerWidth - 4 ? 'e' : '')
    if (d) {
      e.stopPropagation()
      e.preventDefault()
      send('resize', d)
    }
  },
  true,
)
document.addEventListener('contextmenu', (e) => {
  if (!e.target.closest('input,textarea')) e.preventDefault()
})
const styleFields = [
  ...document.querySelectorAll('#extensions input[type=checkbox]'),
]
let styleMask = read('styles', 0)
if (!Number.isInteger(styleMask) || styleMask < 0 || styleMask > 65535)
  styleMask = 0
function renderStyles() {
  styleFields.forEach((f, i) => (f.checked = !!(styleMask & (1 << i))))
  const count = styleFields.filter((f) => f.checked).length
  $('#styleCount').textContent =
    count === 0
      ? 'Nessuno stile attivo'
      : count === 1
        ? '1 stile attivo'
        : count + ' stili attivi'
  $('#resetStyles').disabled = !count
  drawPins()
}
function stylesUnavailable() {
  $('#styleWarning').hidden = false
  styleFields.forEach((f) => (f.disabled = true))
  $('#resetStyles').disabled = true
  $('#styleCount').textContent = 'Stili non disponibili'
  drawPins()
}
function chooseStyles(next) {
  if (persist('styles', next)) {
    styleMask = next
    send('styles', String(styleMask))
  }
  renderStyles()
}
styleFields.forEach(
  (f, i) =>
    (f.onchange = () =>
      chooseStyles(f.checked ? styleMask | (1 << i) : styleMask & ~(1 << i))),
)
$('#resetStyles').onclick = () => chooseStyles(0)
initTools()
initActions()
localExtensions.init()
initReading()
renderStyles()
initExtras()
studio.init()
send('styles', String(styleMask))
function engineStatus(active, selected, failed) {
  $('#compactFlag').checked = selected
  $('#compactHelp').textContent = failed
    ? 'Impossibile salvare la modifica. Riprova.'
    : active !== selected
      ? 'Chiudi tutte le finestre di Aegis e riapri il browser per applicare la modifica.'
      : 'Il minimo di RAM: spegne la GPU, quindi video e siti 3D usano di più la CPU. Vale dal prossimo avvio.'
}
$('#compactFlag').onchange = (event) =>
  send('compact', event.target.checked ? 'on' : 'off')
setupPrefs()
loadHistory()
begin()
memoryPreference()
if (!current().url && !current().library) q.focus({ preventScroll: true })
send('ready')
