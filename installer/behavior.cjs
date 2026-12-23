module.exports = () => {
  const results = []
  const A = (group, label, got, want) =>
    results.push([
      group,
      label,
      JSON.stringify(got) === JSON.stringify(want),
      { atteso: want, effettivo: got },
    ])
  const ev = (n, k = 'change') =>
    n.dispatchEvent(new Event(k, { bubbles: true }))
  const keyboard = (key, extra = {}) =>
    document.dispatchEvent(
      new KeyboardEvent('keydown', {
        key,
        ...extra,
        bubbles: true,
        cancelable: true,
      }),
    )
  window.confirm = () => true
  let alerts = []
  window.alert = (m) => alerts.push(m)
  const visit = (url, title) => {
    add()
    go(url)
    update(id, 'url', url)
    update(id, 'title', title)
    update(id, 'visited', true)
  }
  function reset() {
    if (editor.open) editor.close()
    dismiss()
    pages = []
    id = 0
    recent = []
    closed = []
    saved = []
    q.value = ''
    alerts = []
    localStorage.clear()
    $('#historyFlag').checked = true
    $('#restoreFlag').checked = false
    previousState = ''
    add()
    window.sent = []
  }
  // 10 transitions x 4 independent invariants.
  for (let [action, order, active, pins] of [
    ['prima a destra', 'BCDA', 'B', ''],
    ['ultima a sinistra', 'DABC', 'B', ''],
    ['adiacenti', 'ACBD', 'B', ''],
    ['stessa posizione', 'ABCD', 'B', ''],
    ['fissa attiva', 'BACD', 'B', 'B'],
    ['non oltrepassa fissata', 'ABCD', 'B', 'A'],
    ['chiudi attiva', 'ACD', 'C', ''],
    ['chiudi a sinistra', 'BCD', 'B', ''],
    ['chiudi altre', 'AB', 'B', 'A'],
    ['nuova accanto', 'ABXCD', 'X', ''],
  ]) {
    reset()
    current().title = 'A'
    for (let name of ['B', 'C', 'D']) {
      add()
      current().title = name
    }
    let [a, b, c, d] = pages
    select(b.id)
    switch (action) {
      case 'prima a destra':
        reorder(a.id, d.id)
        break
      case 'ultima a sinistra':
        reorder(d.id, a.id)
        break
      case 'adiacenti':
        reorder(c.id, b.id)
        break
      case 'stessa posizione':
        reorder(b.id, b.id)
        break
      case 'fissa attiva':
        pinTab(b)
        break
      case 'non oltrepassa fissata':
        pinTab(a)
        reorder(c.id, a.id)
        break
      case 'chiudi attiva':
        closeTab(b.id)
        break
      case 'chiudi a sinistra':
        closeTab(a.id)
        break
      case 'chiudi altre':
        pinTab(a)
        closeGroup((x) => x !== b)
        break
      case 'nuova accanto':
        add('', b.id)
        current().title = 'X'
        draw()
        break
    }
    const test = (label, g, w) => A('Schede', action + ' · ' + label, g, w)
    test('ordine delle schede', pages.map((x) => x.title).join(''), order)
    test('scheda attiva', current().title, active)
    test(
      'fissate nella barra',
      Array.from(
        tabs.querySelectorAll('.pinned span'),
        (x) => x.textContent,
      ).join(''),
      pins,
    )
    test(
      'unica destinazione da tastiera',
      Array.from(
        tabs.querySelectorAll('[tabindex="0"][aria-selected="true"] span'),
        (x) => x.textContent,
      ),
      [active],
    )
  }
  // Corrupt, suspended and pinned session rows.
  for (const [name, items, index, ordered, selected, zoom] of [
    ['Due pagine', ['a', 'b'], 0, 'ab', 'a', 1],
    ['Prima non valida', ['!', 'b'], 1, 'b', 'b', 1],
    ['Indice mancante', ['a', 'b'], -1, 'ab', '', 1],
    ['Indice oltre lista', ['a', 'b'], 6, 'ab', '', 1],
    ['Selezione eliminata', ['!', 'b'], 0, 'b', '', 1],
    ['Fissata in coda', ['a', 'B'], 0, 'ba', 'a', 1],
    ['Zoom minimo', ['a'], 0, 'a', 'a', 0.5],
    ['Zoom massimo', ['a'], 0, 'a', 'a', 3],
    ['Zoom fuori limite', ['a'], 0, 'a', 'a', 1],
    ['Dati assenti', [], 0, '', '', 1],
  ]) {
    reset()
    pages = []
    id = 0
    const z =
      { 'Zoom minimo': 0.5, 'Zoom massimo': 3, 'Zoom fuori limite': 9 }[name] ??
      1
    const entries = items.map((x) => ({
      url: x === '!' ? 'file:///x' : 'https://' + x.toLowerCase() + '.example/',
      pin: x === x.toUpperCase(),
      zoom: z,
      title: x.toLowerCase(),
    }))
    persist('session', { active: index, items: entries })
    $('#restoreFlag').checked = true
    begin()
    const test = (label, g, w) => A('Sessioni', name + ' · ' + label, g, w)
    test(
      'ordine e scarto voci non valide',
      pages
        .filter((p) => p.url)
        .map((p) => p.title)
        .join(''),
      ordered,
    )
    test(
      'richieste al ripristino',
      sent.filter((m) => m[0] === 'go').map((m) => m[2]),
      selected ? ['https://' + selected + '.example/'] : [],
    )
    test(
      'numero di schede sospese',
      pages.filter((p) => p.sleeping).length,
      ordered.length - (selected ? 1 : 0),
    )
    test('zoom valido della scheda attiva', current().zoom ?? 1, zoom)
  }
  // Save, render, search and remove real storage entries.
  for (const [label, title, url] of [
    ['Accenti', 'Università', 'https://uni.example/'],
    ['Cirillico', 'Пример', 'https://ru.example/'],
    ['Ideogrammi', '東京', 'https://jp.example/'],
    ['Emoji', '🌊 lago', 'https://lake.example/'],
    ['Testo HTML', '<b>test</b>', 'https://markup.example/'],
    ['Titolo lungo', 'Indice'.repeat(80), 'https://long.example/'],
    ['Porta', 'Portale', 'https://dev.example:8443/'],
    ['Parametri', 'Ricerca', 'https://example.org/?q=a+b'],
    ['Ancora', 'Capitolo', 'https://book.example/#link'],
    ['Sottodominio', 'Archivio', 'https://a.b.c.example/'],
  ]) {
    reset()
    visit(url, title)
    favorite()
    const test = (key, g, w) => A('Preferiti', label + ' · ' + key, g, w)
    test(
      'scrittura in archivio',
      read('saved', []).map((x) => x.url),
      [url],
    )
    test('indicatore stella', $('#star').classList.contains('marked'), true)
    library('saved')
    $('#filter').value = title.slice(0, 12)
    ev($('#filter'), 'input')
    test(
      'filtro e resa come testo',
      [
        $('#results .row span')?.firstChild?.textContent,
        $('#results b') === null,
      ],
      [title, true],
    )
    $('#results .row button:last-child')?.click()
    test('rimozione su disco', read('saved', []), [])
  }
  // Check individual history/closed behavior at boundary sizes.
  for (let count of [1, 2, 3, 5, 10, 19, 20, 21, 24, 30]) {
    reset()
    const u = (i) => 'https://history.example/' + i
    for (let i = 1; i <= count; i++) {
      visit(u(i), 'Pagina ' + i)
      closeTab(id)
    }
    const expected = Math.min(count, 20)
    const test = (label, g, w) =>
      A('Cronologia', count + ' chiusure · ' + label, g, w)
    test('limite delle schede recuperabili', closed.length, expected)
    test(
      'visite in ordine inverso',
      recent.map((r) => r.url),
      Array.from({ length: count }, (_, i) => u(count - i)),
    )
    library('closed')
    test(
      'contatore della vista',
      $('#closedCount').textContent,
      String(expected),
    )
    reopen()
    test(
      'riapertura singola lascia le altre disponibili',
      [current().pending, closed.length],
      [u(count), expected - 1],
    )
  }

  // Preference changes followed by a simulated quota failure.
  for (let [key, value, initial] of [
    ['theme', 'dark', 'system'],
    ['theme', 'light', 'system'],
    ['wall', 'lake', 'plain'],
    ['wall', 'sun', 'plain'],
    ['engine', 'Google', 'DuckDuckGo'],
    ['engine', 'Bing', 'DuckDuckGo'],
    ['homeFlag', true, false],
    ['suggestFlag', false, true],
    ['historyFlag', false, true],
    ['shortcutsFlag', false, true],
  ]) {
    reset()
    engine = 'DuckDuckGo'
    setupPrefs()
    const test = (label, g, w) =>
      A('Preferenze', key + ' = ' + value + ' · ' + label, g, w)
    const field = $('#' + key),
      prop = typeof value === 'boolean' ? 'checked' : 'value'
    test('valore iniziale', field[prop], initial)
    field[prop] = value
    ev(field)
    test('salvataggio', read(key, null), value)
    const state = () => ({
      theme: document.body.classList.contains('dark') ? 'dark' : 'light',
      wall: wall.value,
      engine,
      homeFlag: !$('#home').hidden,
      suggestFlag: $('#suggestFlag').checked,
      historyFlag: $('#historyFlag').checked,
      shortcutsFlag: !links.hidden,
    })
    test('effetto sullo stato', state()[key], value)
    const set = Storage.prototype.setItem
    try {
      Storage.prototype.setItem = () => {
        throw new DOMException('Quota', 'QuotaExceededError')
      }
      field[prop] = initial
      ev(field)
    } finally {
      Storage.prototype.setItem = set
    }
    test(
      'ripristino dopo memoria piena',
      [field[prop], read(key, null), alerts.length],
      [value, value, 1],
    )
  }
  // Keyboard traversal, click dispatch and tab context menus.
  for (let [label, setup, action, get, expected] of [
    [
      'Nuova scheda',
      () => mainMenu(),
      () => sheet.querySelector('[title="Nuova scheda"]').click(),
      () => pages.length,
      2,
    ],
    [
      'Cronologia',
      () => mainMenu(),
      () => sheet.querySelector('[title="Cronologia"]').click(),
      () => current().library,
      'recent',
    ],
    [
      'Preferiti',
      () => mainMenu(),
      () => sheet.querySelector('[title="Preferiti"]').click(),
      () => current().library,
      'saved',
    ],
    [
      'Impostazioni',
      () => mainMenu(),
      () => sheet.querySelector('[title="Impostazioni"]').click(),
      () => current().library,
      'settings',
    ],
    [
      'Escape',
      () => {
        $('#more').focus()
        mainMenu()
      },
      () =>
        document.activeElement.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'Escape',
            bubbles: true,
            cancelable: true,
          }),
        ),
      () => [document.activeElement === $('#more'), sent.length],
      [true, 0],
    ],
    [
      'Nuova a destra',
      () => tabMenu(new MouseEvent('contextmenu'), current()),
      () => sheet.querySelector('[title="Nuova scheda a destra"]').click(),
      () => pages.indexOf(current()),
      1,
    ],
    [
      'Fissa',
      () => tabMenu(new MouseEvent('contextmenu'), current()),
      () => sheet.querySelector('[title="Fissa scheda"]').click(),
      () => current().pin,
      true,
    ],
    [
      'Chiudi',
      () => tabMenu(new MouseEvent('contextmenu'), current()),
      () => sheet.querySelector('[title="Chiudi scheda"]').click(),
      () => sent.some((a) => a[0] === 'drop'),
      true,
    ],
    [
      'Cerca',
      () => searchTabs(),
      () =>
        $('#tabquery').dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
        ),
      () => current().title,
      'Nuova scheda',
    ],
    [
      'Esci',
      () => mainMenu(),
      () => sheet.querySelector('[title="Esci"]').click(),
      () => sent.at(-1)[0],
      'quit',
    ],
  ]) {
    reset()
    setup()
    const test = (key, g, w) => A('Menu e tastiera', label + ' · ' + key, g, w)
    test('apertura', !popup.hidden, true)
    test('focus dentro il menu', sheet.contains(document.activeElement), true)
    action()
    test('azione', get(), expected)
    test(
      'chiusura senza bloccare la barra',
      [popup.hidden, menuActive],
      [true, null],
    )
  }
  return results
}
