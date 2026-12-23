// The per-tab override lives only as long as that tab. Only preferences are saved.
const readingChoices = [
  [
    'readFont',
    [
      'Verdana',
      'Arial',
      'Tahoma',
      'Trebuchet MS',
      'Comic Sans MS',
      'OpenDyslexic',
    ],
  ],
  ['readSize', ['16 px', '18 px', '20 px', '22 px', '24 px', '28 px', '32 px']],
  ['readHeight', ['1,5', '1,65', '1,8', '2', '2,2']],
  ['readLetters', ['Normale', 'Leggero', 'Medio', 'Ampio', 'Molto ampio']],
  ['readWords', ['Normale', 'Leggero', 'Medio', 'Ampio', 'Molto ampio']],
  ['readWidth', ['Come sul sito', 'Corte', 'Medie', 'Lunghe']],
  ['readPaper', ['Come sul sito', 'Crema', 'Azzurro', 'Scuro', 'Bianco']],
]
const defaultReading = [0, 1, 1, 2, 2, 2, 1]
const readingPrefs = read('reader', null)
let readAutomatic = readingPrefs?.auto === true
let readValues = readingChoices.map(([, options], i) => {
  const n = readingPrefs?.values?.[i]
  return Number.isInteger(n) && n >= 0 && n < options.length
    ? n
    : defaultReading[i]
})
let readingTab = null
function readingEnabled(p) {
  return p.readerOverride ?? readAutomatic
}
function showReading(p) {
  const button = $('#readPage')
  button.hidden = !p.url || !!p.loading
  const active = readingEnabled(p)
  button.setAttribute('aria-pressed', String(active))
  button.title = active ? 'Lettura DSA attiva' : 'Lettura DSA'
  button.setAttribute('aria-label', button.title)
}
function applyReading(p) {
  if (!p.url || p.sleeping || p.loading) return
  post('reading', p.id, readingEnabled(p) ? JSON.stringify(readValues) : 'off')
}
function readingFailed(tab) {
  const p = pages.find((x) => x.id === tab)
  if (!p) return
  p.readerOverride = false
  if (p === current()) {
    showReading(p)
    if (!menuActive)
      inform('Lettura DSA', 'Impossibile adattare questa pagina.')
  }
}
function toggleReading(p) {
  if (!p.url || p.loading || p !== current()) return
  p.readerOverride = !readingEnabled(p)
  applyReading(p)
  showReading(p)
}
function saveReading(values, auto) {
  if (!persist('reader', { auto, values })) {
    syncReadingControls()
    return
  }
  const previous = readAutomatic
  const changed = auto !== previous
  readAutomatic = auto
  readValues = values
  for (const p of pages) {
    const before = p.readerOverride ?? previous
    if (changed) delete p.readerOverride
    if (readingEnabled(p) || (changed && before)) applyReading(p)
  }
  showReading(current())
  syncReadingControls()
  $('#readStatus').textContent = 'Salvato sul PC'
}
function syncReadingControls() {
  $('#readAuto').checked = readAutomatic
  readingChoices.forEach(
    ([key], i) => ($('#' + key).selectedIndex = readValues[i]),
  )
  const description =
    readingChoices[0][1][readValues[0]] +
    ' · ' +
    readingChoices[1][1][readValues[1]]
  $('#readSummary').textContent =
    description +
    ' · ' +
    (readAutomatic ? 'Attiva su tutte le pagine' : 'Su richiesta con Aa')
  applyReadingStyle(readValues, $('#readSample').shadowRoot)
  $('#readApply').hidden =
    !readingTab ||
    !pages.includes(readingTab) ||
    !readingTab.url ||
    readingTab.loading
}
function openReading(tab) {
  readingTab = tab?.url ? tab : null
  $('#readStatus').textContent = ''
  library('reader')
  $('#readAuto').focus({ preventScroll: true })
}
function readingMenu() {
  const p = current()
  if (!p.url || p.loading) return
  const active = readingEnabled(p)
  const m = utilityPanel(
    'Lettura DSA',
    readingChoices[0][1][readValues[0]] +
      ' · ' +
      readingChoices[1][1][readValues[1]] +
      ' · ' +
      readingChoices[6][1][readValues[6]],
    {},
    158,
  )
  m.item(
    active ? 'check' : 'text',
    active ? 'Disattiva in questa scheda' : 'Attiva in questa scheda',
    () => toggleReading(p),
  )
  m.item('sliders', 'Personalizza lettura', () => openReading(p))
  m.show()
}
function initReading() {
  const sample = $('#readSample').attachShadow({ mode: 'open' })
  const text = elem(
    'p',
    '',
    'Al mattino il sentiero attraversa il bosco. Tra gli alberi si vede il lago e, più in là, un ponte di legno.',
  )
  sample.append(text)
  readingChoices.forEach(([key, options]) => {
    const field = $('#' + key)
    for (const option of options) field.add(new Option(option))
    field.onchange = () =>
      saveReading(
        readingChoices.map(([name]) => $('#' + name).selectedIndex),
        readAutomatic,
      )
  })
  $('#readAuto').onchange = (e) => saveReading(readValues, e.target.checked)
  $('#readReset').onclick = () =>
    saveReading(defaultReading.slice(), readAutomatic)
  $('#readSettings').onclick = () => openReading(null)
  $('#readPage').onclick = readingMenu
  $('#readBack').onclick = () => {
    library('settings')
    $('#readSettings').focus()
  }
  $('#readApply').onclick = () => {
    if (!readingTab || !pages.includes(readingTab) || !readingTab.url) return
    select(readingTab.id)
    if (!readingEnabled(readingTab)) toggleReading(readingTab)
  }
  syncReadingControls()
}
