const addonDefs = [
  ['link', 'Link sottolineati'],
  ['text', 'Lettura comoda'],
  ['motion', 'Movimento ridotto'],
  ['focus', 'Focus visibile'],
  [
    'moon',
    'Modalità notte',
    'night',
    'Scurisce le pagine chiare e mantiene i colori di foto e video.',
  ],
  ['sun', 'Luce calda', 'warm', 'Riduce i toni freddi durante la lettura.'],
  [
    'mono',
    'Scala di grigi',
    'mono',
    'Elimina i colori lasciando visibili immagini e video.',
  ],
  [
    'large',
    'Testo grande',
    'large',
    'Porta il corpo dei paragrafi ad almeno 20 pixel.',
  ],
  [
    'column',
    'Colonna di lettura',
    'column',
    'Limita le righe degli articoli a 68 caratteri circa.',
  ],
  [
    'photo',
    'Nascondi immagini',
    'images',
    'Nasconde foto e sfondi delle pagine senza bloccare i download.',
  ],
  [
    'hide',
    'Nascondi pubblicità',
    'ads',
    'Nasconde riquadri pubblicitari comuni. Non blocca le richieste di rete.',
  ],
  [
    'cinema',
    'YouTube senza distrazioni',
    'cinema',
    'Nasconde suggerimenti laterali, commenti e Shorts su YouTube.',
  ],
  [
    'font',
    'Caratteri leggibili',
    'font',
    'Usa Verdana per paragrafi e intestazioni.',
  ],
  [
    'code',
    'Codice a capo',
    'wrap',
    'Adatta righe lunghe e blocchi di codice alla finestra.',
  ],
  [
    'print',
    'Stampa con indirizzi',
    'printlinks',
    'Aggiunge gli indirizzi dei link esterni dopo il testo in stampa.',
  ],
  [
    'contrast',
    'Contrasto aumentato',
    'contrast',
    'Rende più marcati i contrasti della pagina.',
  ],
  [
    'clean',
    'Link pulito',
    'clean',
    'Copia l’indirizzo senza parametri pubblicitari comuni.',
  ],
  [
    'qr',
    'Codice QR',
    'qr',
    'Porta la pagina sul telefono con un codice generato sul PC.',
  ],
  [
    'list',
    'Indice della pagina',
    'outline',
    'Vai a un titolo della pagina senza cercarlo a mano.',
  ],
  [
    'chart',
    'Tempo di lettura',
    'stats',
    'Conta parole, collegamenti e immagini della pagina.',
  ],
  [
    'speed',
    'Velocità video',
    'speed',
    'Scegli la velocità di video e audio, da 0,5× a 3×.',
  ],
  [
    'mute',
    'Silenzia contenuti',
    'mute',
    'Disattiva o riattiva l’audio dei lettori della pagina.',
  ],
  [
    'note',
    'Nota del sito',
    'note',
    'Conserva una nota privata su questo PC per il sito aperto.',
  ],
  [
    'windows',
    'Salva sessione',
    'save',
    'Salva le schede aperte nella raccolta Sessioni di Aegis.',
  ],
  [
    'addPackage',
    'Aggiungi Bitwarden',
    'vault',
    'Installa il pacchetto ufficiale e apri il pannello dalla barra.',
  ],
]
const targets = {
  it: 'italiano',
  en: 'inglese',
  fr: 'francese',
  de: 'tedesco',
  es: 'spagnolo',
  pt: 'portoghese',
  nl: 'olandese',
  pl: 'polacco',
  ja: 'giapponese',
  ko: 'coreano',
  zh: 'cinese',
  ar: 'arabo',
  uk: 'ucraino',
}
let pins = [],
  language = 'it'
function initTools() {
  const stored = read('pins', [])
  if (Array.isArray(stored))
    pins = [
      ...new Set(
        stored.filter(
          (n) =>
            (Number.isInteger(n) && n >= 0 && n < addonDefs.length) ||
            (typeof n === 'string' && /^[a-p]{32}$/.test(n)),
        ),
      ),
    ]
  const pick = $('#targetLang')
  for (const [code, text] of Object.entries(targets))
    pick.append(new Option(text[0].toUpperCase() + text.slice(1), code))
  const value = read('targetLang', 'it')
  if (typeof value === 'string' && Object.hasOwn(targets, value))
    language = value
  pick.value = language
  pick.onchange = () => {
    if (persist('targetLang', pick.value)) language = pick.value
    else pick.value = language
  }
  $('#addons').onclick = showAddons
  $('#translate').onclick = () => languagePanel()
}
function savePins(next) {
  if (!persist('pins', next)) return
  pins = next
  drawPins()
}
function togglePin(i) {
  savePins(pins.includes(i) ? pins.filter((x) => x !== i) : pins.concat(i))
}
function movePin(i, n) {
  if (!pins.includes(i) || n < 0 || n >= pins.length) return
  const next = pins.filter((x) => x !== i)
  next.splice(n, 0, i)
  savePins(next)
}
function addonState() {
  return {
    pins,
    profile: !!current()?.extensionProfile,
    mask: styleMask,
    disabled: styleFields[0].disabled,
    onPage: !!current()?.url && !current()?.loading,
  }
}
function drawPins() {
  actionPins()
  localExtensions.syncPins()
  const row = $('#pins'),
    focus = document.activeElement?.dataset?.pin
  row.replaceChildren()
  row.hidden = !pins.length
  for (const i of pins) {
    const ext =
      typeof i === 'string' &&
      localExtensions.items.find((e) => e.id === i && e.enabled)
    if (typeof i === 'string' && !ext) continue
    const [glyph, name] = ext ? ['extensions', ext.name] : addonDefs[i]
    const b = btn(name, glyph, () =>
      ext ? localExtensions.open(ext, 'popup', b) : activateAddon(i),
    )
    if (ext) usePackageIcon(b, ext.package?.icon)
    b.dataset.pin = i
    b.setAttribute('aria-pressed', String(!!(styleMask & (1 << i))))
    b.title = name + ' · ' + (styleMask & (1 << i) ? 'Attiva' : 'Disattivata')
    if (!ext && i < styleFields.length) b.disabled = styleFields[i].disabled
    else {
      b.removeAttribute('aria-pressed')
      b.title = name
    }
    b.draggable = true
    b.ondragstart = (e) =>
      e.dataTransfer.setData('application/x-aegis-pin', String(i))
    b.ondragover = (e) => {
      if (e.dataTransfer.types.includes('application/x-aegis-pin'))
        e.preventDefault()
    }
    b.ondrop = (e) => {
      e.preventDefault()
      const s = e.dataTransfer.getData('application/x-aegis-pin')
      if (s !== '')
        movePin(/^[a-p]{32}$/.test(s) ? s : Number(s), pins.indexOf(i))
    }
    b.oncontextmenu = (e) => {
      e.preventDefault()
      const m = panel('pinned', { x: b.getBoundingClientRect().right - 298 })
      const where = pins.indexOf(i)
      m.item('tack', 'Stacca dalla barra', () => togglePin(i))
      m.item(
        'left',
        'Sposta a sinistra',
        () => movePin(i, where - 1),
        where === 0,
      )
      m.item(
        'right',
        'Sposta a destra',
        () => movePin(i, where + 1),
        where === pins.length - 1,
      )
      m.line()
      if (ext) {
        if (ext.package?.side)
          m.item('right', 'Pannello laterale', () =>
            localExtensions.open(ext, 'side', b),
          )
        if (ext.package?.options)
          m.item('settings', 'Opzioni', () =>
            localExtensions.open(ext, 'options', b),
          )
        m.item('minus', 'Disattiva', () =>
          localExtensions.request('addonsDisable', ext.id),
        )
        m.item('close', 'Rimuovi da Aegis…', () => localExtensions.remove(ext))
        m.line()
      }
      m.item('extensions', 'Gestisci estensioni', () =>
        localExtensions.manage(),
      )
      m.show()
    }
    row.append(b)
    if (focus === String(i)) b.focus({ preventScroll: true })
  }
  row.hidden = !row.childElementCount
}
function showAddons() {
  const right = $('#addons').getBoundingClientRect().right
  const m = panel('addons', { x: Math.round(right - 328), extra: addonState() })
  let iconBudget = 480000
  for (const ext of localExtensions.items.filter((e) => e.enabled)) {
    iconBudget -= ext.package?.icon?.length || 0
    m.items.push({
      icon: 'extensions',
      image: iconBudget >= 0 ? ext.package?.icon : null,
      text: ext.name,
      local: ext.id,
      action: true,
      available: true,
      id: m.push(() => localExtensions.open(ext, 'popup')),
      pin: m.push(() => togglePin(ext.id)),
      details: m.push(() => localExtensions.details(ext)),
    })
  }
  addonDefs.forEach(([icon, text], i) => {
    if (
      addonDefs[i][2] === 'vault' &&
      localExtensions.items.some((e) => e.official)
    )
      return
    m.items.push({
      icon,
      text,
      index: i,
      action: i >= styleFields.length,
      available: ['save', 'vault'].includes(addonDefs[i][2]),
      id: m.push(() => activateAddon(i)),
      pin: m.push(() => togglePin(i)),
    })
  })
  m.line()
  m.item('settings', 'Gestisci estensioni', () => library('extensions'))
  m.show()
}
function webMenu(x, y) {
  const p = current()
  if (!p.url || menuActive) return
  const m = panel('page', { x, y: y + 88 })
  m.item('left', 'Indietro', () => send('back'))
  m.item('right', 'Avanti', () => send('forward'))
  m.item(
    p.loading ? 'close' : 'reload',
    p.loading ? 'Interrompi caricamento' : 'Ricarica',
    stopOrReload,
  )
  m.line()
  m.item(
    'translate',
    p.job
      ? 'Interrompi traduzione'
      : p.translated
        ? 'Mostra originale'
        : 'Traduci pagina in ' + targets[language],
    () => {
      if (p.job || p.translated) restoreText(p)
      else if (language === 'it' && (!p.lang || p.lang === 'en'))
        translateLocal(p)
      else languagePanel(true)
    },
    p.loading,
  )
  m.item(
    'text',
    readingEnabled(p) ? 'Disattiva lettura DSA' : 'Attiva lettura DSA',
    () => toggleReading(p),
    p.loading,
  )
  m.item(
    'star',
    saved.some((x) => x.url === p.url)
      ? 'Rimuovi dai preferiti'
      : 'Aggiungi ai preferiti',
    favorite,
    !canFavorite(p),
  )
  m.line()
  m.item('print', 'Stampa…', () => send('print'), false, 'Ctrl+P')
  m.show()
}
function showLanguage(p) {
  const button = $('#translate')
  button.hidden = !p.url || !!p.loading
  button.title = p.job
    ? 'Traduzione in corso'
    : p.translated
      ? 'Pagina tradotta · Mostra originale'
      : p.translationError
        ? 'Traduzione non riuscita'
        : 'Traduci pagina'
  button.setAttribute('aria-label', button.title)
  button.classList.toggle(
    'highlight',
    !!(p.job || p.translated || p.translationError),
  )
  button.querySelector('span').textContent = p.job
    ? p.progress || '…'
    : p.translated
      ? 'IT'
      : p.translationError
        ? '!'
        : ''
}
function publicAddress(value) {
  const normalized = web(value)
  if (!normalized) return ''
  const u = new URL(normalized)
  const host = u.hostname.toLowerCase().replace(/\.$/, '')
  if (
    u.port ||
    !host.includes('.') ||
    host.includes(':') ||
    /^[\d.]+$/.test(host) ||
    /(^|\.)(local|localhost|lan|home|internal|onion|test|invalid|example|corp|intranet)$/.test(
      host,
    )
  )
    return ''
  if (host === 'translate.google.com' || host.endsWith('.translate.goog'))
    return ''
  for (const name of u.searchParams.keys())
    if (
      /token|password|session|secret|oauth|signature|^key$|^code$|auth|api.key/i.test(
        name,
      )
    )
      return ''
  u.hash = ''
  return u.href
}
function languagePicker() {
  const m = panel('chooseLanguage', {
    x: $('#translate').getBoundingClientRect().right - 298,
  })
  for (const [code, name] of Object.entries(targets)) {
    m.item(
      language === code ? 'check' : 'translate',
      name[0].toUpperCase() + name.slice(1),
      () => {
        if (code === language || persist('targetLang', code)) {
          language = code
          $('#targetLang').value = code
        }
        languagePanel()
      },
    )
  }
  m.show()
}
function languagePanel(online = false) {
  const p = current()
  if (!p.url) return
  const url = publicAddress(p.url),
    local = language === 'it'
  const webOnly = online || (!local && !p.translated && !p.job)
  let title = 'Traduci pagina',
    note = 'Dall’inglese all’italiano, su questo dispositivo.'
  if (p.job) {
    title = 'Traduzione in corso'
    note = 'Il testo resta su questo dispositivo.'
  } else if (p.translated) {
    title = 'Tradotta in italiano'
    note = 'Puoi tornare alla versione originale in qualsiasi momento.'
  } else if (p.translationError) note = p.translationError
  if (webOnly) {
    title = 'Google Traduttore'
    note = url
      ? 'Google riceverà l’indirizzo della pagina, inclusi eventuali parametri. Usa questa opzione solo per pagine pubbliche.'
      : 'Questa pagina non è adatta alla traduzione online.'
  }
  const m = panel('languages', {
    x: $('#translate').getBoundingClientRect().right - 328,
    height: webOnly ? 227 : p.job ? 182 : p.translated ? 245 : 212,
    extra: { title, note },
  })
  if (!webOnly) {
    if (p.job || p.translated)
      m.item('left', p.job ? 'Interrompi traduzione' : 'Mostra originale', () =>
        restoreText(p),
      )
    else m.item('translate', 'Traduci dall’inglese', () => translateLocal(p))
    if (p.translated)
      m.item('reload', 'Ritraduci pagina', () => {
        restoreText(p)
        translateLocal(p)
      })
    if (!p.job)
      m.item('globe', 'Traduci con Google…', () => languagePanel(true))
  } else {
    m.item(
      'translate',
      'Traduci in ' + targets[language] + ' con Google',
      () => {
        if (current() !== p || !url || publicAddress(p.url) !== url) return
        const link = new URL('https://translate.google.com/translate')
        link.search = new URLSearchParams({
          sl: 'auto',
          tl: language,
          u: url,
        }).toString()
        add(link.href, p.id)
      },
      !url,
    )
    if (local && !p.translated)
      m.item('text', 'Traduci dall’inglese sul PC', () => translateLocal(p))
  }
  m.line()
  m.item(
    'settings',
    'Lingua di traduzione',
    languagePicker,
    false,
    targets[language],
  )
  m.show()
}
const engineLocal = localEngine()
let translationId = 0
function forgetTranslation(p) {
  p.job = 0
  p.translated = 0
  p.progress = ''
  p.translationError = ''
  p.lang = ''
}
function restoreText(p) {
  post('original', p.id, String(p.job || p.translated))
  p.job = 0
  p.translated = 0
  p.progress = ''
  p.translationError = ''
  if (p === current()) showLanguage(p)
}
function translateLocal(p) {
  if (!p.url || p.job || p.loading) return
  p.job = ++translationId
  p.translationError = ''
  p.progress = ''
  showLanguage(p)
  post('extract', p.id, String(p.job))
}
async function translateSegments(pageId, token, blocks) {
  const p = pages.find((x) => x.id === pageId)
  if (!p || p.job !== token) return
  try {
    if (!Array.isArray(blocks) || !blocks.length) throw Error('empty')
    const cache = new Map()
    for (let i = 0; i < blocks.length;) {
      if (p.job !== token) return
      let end = i,
        chars = 0
      while (end < blocks.length && end - i < 12 && chars < 3000) {
        chars += blocks[end].length
        end++
      }
      const chunk = blocks.slice(i, end)
      const todo = [...new Set(chunk.filter((s) => !cache.has(s)))]
      if (todo.length) {
        const result = await engineLocal.translate(todo)
        if (p.job !== token) return
        todo.forEach((s, j) => cache.set(s, result[j] || s))
      }
      post(
        'translated',
        p.id,
        JSON.stringify([token, i, chunk.map((s) => cache.get(s))]),
      )
      i = end
      p.progress = Math.round((i * 100) / blocks.length) + '%'
      if (current() === p) showLanguage(p)
    }
    p.translated = token
    p.job = 0
  } catch (e) {
    if (p.job !== token) return
    restoreText(p)
    p.translationError =
      e.message === 'empty'
        ? 'Non è stato trovato testo traducibile.'
        : 'Traduzione locale non riuscita. Riprova o scegli Google Traduttore.'
    if (current() === p && !menuActive) languagePanel()
  }
  if (current() === p) showLanguage(p)
}
