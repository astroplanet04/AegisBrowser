let utilitySerial = 0,
  utilityPending
function initActions() {
  const list = $('#actionList')
  for (let i = styleFields.length; i < addonDefs.length; i++) {
    const [glyph, name, , help] = addonDefs[i]
    const row = elem('div', 'row'),
      label = elem('span', '', name)
    label.append(elem('small', '', help))
    const b = btn(name, 'tack', () => togglePin(i))
    if (addonDefs[i][2] === 'vault') row.dataset.bitwarden = 'true'
    b.dataset.actionPin = i
    row.append(icon(glyph), label, b)
    list.append(row)
  }
  $('#searchAddons').oninput = (e) => {
    const term = e.target.value.trim().toLowerCase()
    let found = 0
    for (const el of document.querySelectorAll(
      '#extensions .group label, #actionList .row, #mvList .mvCard',
    )) {
      el.hidden =
        (el.dataset.bitwarden === 'true' &&
          localExtensions.items.some((e) => e.official)) ||
        !el.textContent.toLowerCase().includes(term)
      if (!el.hidden) found++
    }
    $('.mvHeader').hidden = !!term && !$('#mvList .mvCard:not([hidden])')
    $('#mvStatus').hidden = !!term
    $('#openChromeProfile').hidden = !!term
    $('#getBitwarden').hidden =
      localExtensions.items.some((e) => e.official) ||
      (!!term && !'bitwarden'.includes(term))
    $('#actionsTitle').hidden = !list.querySelector('.row:not([hidden])')
    $('#noAddons').hidden = !!found
  }
  const row = $('#pins')
  row.onwheel = (e) => {
    if (row.scrollWidth <= row.clientWidth || !e.deltaY) return
    row.scrollLeft += e.deltaY
    e.preventDefault()
  }
}
function actionPins() {
  for (const b of document.querySelectorAll('#actionList [data-action-pin]')) {
    const i = Number(b.dataset.actionPin),
      fixed = pins.includes(i)
    b.title = b.ariaLabel =
      (fixed ? 'Stacca dalla barra · ' : 'Fissa nella barra · ') +
      addonDefs[i][1]
    b.setAttribute('aria-pressed', String(fixed))
  }
}
function utilityPanel(title, note = '', extra = {}, height = 164) {
  return panel('utility', {
    x: $('#addons').getBoundingClientRect().right - 328,
    height,
    extra: { title, note, ...extra },
  })
}
function inform(title, text) {
  const m = utilityPanel(title, text, {}, 147)
  m.item('check', 'Chiudi', () => {})
  m.show()
}
function cleanedAddress(address) {
  // Preserve byte encoding of all other parameters, including repeated keys.
  const hash = address.indexOf('#'),
    base = hash < 0 ? address : address.slice(0, hash)
  const pos = base.indexOf('?')
  if (pos === -1) return address
  const rest = base
    .slice(pos + 1)
    .split('&')
    .filter((pair) => {
      const key = new URLSearchParams(pair).keys().next().value || ''
      return !/^(utm_.+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|yclid|igshid|igsh|_hsenc|_hsmi|gbraid|wbraid|twclid|ttclid|srsltid)$/i.test(
        key,
      )
    })
  return (
    base.slice(0, pos) +
    (rest.length ? '?' + rest.join('&') : '') +
    (hash < 0 ? '' : address.slice(hash))
  )
}
function runUtility(command, value = 0) {
  const request = ++utilitySerial
  utilityPending = { request, command, value, url: current().url }
  send('utility', JSON.stringify([request, command, value]))
  setTimeout(() => {
    if (utilityPending?.request !== request) return
    utilityPending = null
    if (current().url && !menuActive)
      inform('Strumenti', 'La pagina non ha risposto.')
  }, 5000)
}
function utilityResult(source, request, data) {
  const state = utilityPending
  if (state?.request !== request) return
  utilityPending = null
  if (id !== source || state.url !== current().url || menuActive) return
  const { command, value } = state
  if (command === 'heading') return
  if (command === 'qr') {
    if (!Array.isArray(data))
      return inform('Codice QR', 'Indirizzo troppo lungo per un codice QR.')
    const m = utilityPanel(
      'Codice QR',
      new URL(current().url).hostname,
      { matrix: data },
      356,
    )
    m.item('check', 'Chiudi', () => {})
    m.show()
    return
  }
  const empty =
    'Nessun lettore audio o video disponibile nel documento principale.'
  if (command === 'speed' && Number.isSafeInteger(data))
    return inform(
      'Velocità video',
      data
        ? 'Velocità impostata a ' +
            (value / 100).toLocaleString('it-IT') +
            '× su ' +
            data +
            ' lettori.'
        : empty,
    )
  if (Array.isArray(data)) {
    if (
      command === 'stats' &&
      data.length === 3 &&
      data.every(Number.isSafeInteger)
    ) {
      const [words, links, images] = data
      return inform(
        'Tempo di lettura',
        Math.ceil(words / 220) +
          ' min circa · ' +
          words.toLocaleString('it-IT') +
          ' parole\n' +
          links +
          ' collegamenti · ' +
          images +
          ' immagini',
      )
    }
    if (command === 'mute')
      return inform(
        'Audio della pagina',
        data[0]
          ? data[1]
            ? 'Audio disattivato.'
            : 'Audio riattivato.'
          : empty,
      )
    if (command === 'outline' && data.every((x) => typeof x === 'string')) {
      if (!data.length) return inform('Indice', 'Nessun titolo disponibile.')
      const m = utilityPanel(
        'Indice della pagina',
        '',
        {},
        Math.min(448, 60 + data.length * 31),
      )
      data
        .slice(0, 160)
        .forEach((line, i) =>
          m.item('right', line.slice(0, 120), () => runUtility('heading', i)),
        )
      m.show()
      return
    }
  }
  inform('Strumenti', 'Questa funzione non è disponibile qui.')
}
function activateAddon(i) {
  if (i < styleFields.length) {
    styleFields[i].click()
    return
  }
  const [, , key] = addonDefs[i]
  if (key === 'vault') {
    localExtensions.bitwarden()
    return
  }
  if (key === 'save') {
    captureTabs()
    return
  }
  const p = current()
  if (!p.url || p.loading) {
    inform('Strumenti', 'Apri una pagina web e attendi il caricamento.')
    return
  }
  if (key === 'clean') {
    const copy = cleanedAddress(p.url)
    const m = utilityPanel(
      'Link pulito',
      copy === p.url
        ? 'Non ci sono parametri pubblicitari riconosciuti.'
        : 'Parametri pubblicitari rimossi.',
      { copy },
      247,
    )
    m.show()
    return
  }
  if (key === 'note') {
    const host = new URL(p.url).hostname,
      k = 'note.' + host
    const text = read(k, '')
    const m = utilityPanel(
      'Nota del sito',
      host,
      { memo: typeof text === 'string' ? text : '' },
      314,
    )
    m.item('check', 'Salva sul PC', (v) => {
      if (typeof v !== 'string') return
      if (!v.trim()) localStorage.removeItem('aegis.' + k)
      else persist(k, v.slice(0, 5000))
    })
    m.item('close', 'Annulla', () => {})
    m.show()
    return
  }
  if (key === 'speed') {
    const m = utilityPanel(
      'Velocità video',
      'Audio e video della pagina.',
      {},
      367,
    )
    for (const speed of [50, 75, 100, 125, 150, 175, 200, 250, 300])
      m.item(
        'speed',
        speed === 100
          ? 'Normale · 1×'
          : (speed / 100).toLocaleString('it-IT') + '×',
        () => runUtility('speed', speed),
      )
    m.show()
    return
  }
  runUtility(key)
}

const bitwardenID = 'nngceckbapebfimnlniiiahkandclblb'
function webStoreId(addr) {
  if (!web(addr)) return ''
  const url = new URL(addr)
  return !url.username &&
    !url.password &&
    url.origin === 'https://chromewebstore.google.com'
    ? url.pathname.match(/^\/detail\/(?:[^/]+\/)?([a-p]{32})\/?$/)?.[1] || ''
    : ''
}
function vaultMenu() {
  const m = utilityPanel(
    'Bitwarden Web',
    'Questo lucchetto è un collegamento alla cassaforte web. Per il pannello originale scegli l’estensione Bitwarden.',
    {},
    315,
  )
  m.item('globe', 'Unione europea · bitwarden.eu', () =>
    add('https://vault.bitwarden.eu/'),
  )
  m.item('globe', 'Stati Uniti · bitwarden.com', () =>
    add('https://vault.bitwarden.com/'),
  )
  m.item(
    'vault',
    localExtensions.items.some((e) => e.official)
      ? 'Apri Bitwarden in Aegis'
      : 'Aggiungi Bitwarden ad Aegis…',
    () => localExtensions.bitwarden(),
  )
  m.item('extensions', 'Carica estensione locale…', () =>
    localExtensions.manage(),
  )
  m.item('extensions', 'Pagina ufficiale dell’estensione', () =>
    add(
      'https://chromewebstore.google.com/detail/bitwarden-password-manage/' +
        bitwardenID,
    ),
  )
  m.show()
}
function storeInfo() {
  const p = current(),
    url = p.url,
    ext = webStoreId(url)
  if (!ext) return
  const installed = localExtensions.items.find(
    (e) => e.package?.store_id === ext || (ext === bitwardenID && e.official),
  )
  const m = utilityPanel(
    'Chrome Web Store',
    'Verifica il pacchetto e controlla i permessi prima di installarlo in Aegis.',
    {},
    ext === bitwardenID ? 315 : 275,
  )
  m.item(
    'extensions',
    installed
      ? 'Apri estensione'
      : ext === bitwardenID
        ? 'Aggiungi Bitwarden ad Aegis…'
        : 'Aggiungi ad Aegis…',
    () => {
      if (current() !== p || p.url !== url) return
      if (installed) localExtensions.open(installed)
      else localExtensions.store(ext)
    },
  )
  m.item('right', 'Apri in Google Chrome', () => {
    if (current() === p && p.url === url) send('chromeStore', url)
  })
  if (ext === bitwardenID)
    m.item('vault', 'Usa Bitwarden Web in Aegis', vaultMenu)
  m.item('extensions', 'Gestisci estensioni', () => localExtensions.manage())
  m.item('close', 'Chiudi', () => {})
  m.show()
}
function storeOffer(source, url) {
  const ext = webStoreId(url)
  if (
    !ext ||
    source !== id ||
    current()?.loading ||
    $('#mvDialog').open ||
    editor.open
  )
    return
  syncStore(source, url)
  if (webStoreId(current().url) !== ext) return
  dismiss()
  // A web page can request review only. Download and installation each
  // require explicit, separate interactions inside the trusted shell.
  if (localExtensions.busy) localExtensions.manage()
  else if (
    localExtensions.items.some(
      (e) => e.package?.store_id === ext || (ext === bitwardenID && e.official),
    )
  )
    storeInfo()
  else localExtensions.store(ext)
}
function storeButton(p) {
  $('#chromeStore').hidden = !webStoreId(p.url)
}
$('#chromeStore').onclick = storeInfo
function syncStore(source, url) {
  const p = pages.find((t) => t.id === source)
  if (
    !p ||
    p.loading ||
    p.url === url ||
    !web(url) ||
    new URL(url).origin !== 'https://chromewebstore.google.com'
  )
    return
  p.url = url
  if (source === id) {
    dismiss()
    if (document.activeElement !== addr) addr.value = url
    showState()
  }
  draw()
}
