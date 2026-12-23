// Input sequences and expected results derive from the fixture, independent of the UI model.
module.exports = (suite) => {
  const rows = []
  function check(group, label, expected, actual) {
    rows.push([
      group,
      label,
      JSON.stringify(actual) === JSON.stringify(expected),
      { expected, actual },
    ])
  }
  const list = (n) => Array.from({ length: n }, (_, i) => i)
  const url = (i) => 'https://tab-' + i + '.example/p'
  const reset = () => {
    pages = []
    id = 0
    recent = []
    closed = []
    previousState = ''
    q.value = ''
    sent.length = 0
    $('#restoreFlag').checked = false
    $('#historyFlag').checked = true
  }
  const requests = () => sent.filter((c) => c[0] === 'go').map((c) => c[2])
  if (suite === 'sessions') {
    for (const n of [4, 5, 6, 7, 10])
      for (const mask of list(8))
        for (const active of [-1, 0, 1, 2, 3, 99])
          for (const damage of [
            'valida',
            'schema',
            'record nullo',
            'titolo assente',
            'zoom eccessivo',
            'zoom minimo',
          ]) {
            reset()
            const pin = (i) => !!((1 << i) & mask)
            const data = list(n).map((i) => ({
              title: 'T' + i,
              url: url(i),
              pin: pin(i),
              zoom: 1.25,
            }))
            if (damage === 'schema') data[2].url = 'file:///esempio'
            if (damage === 'record nullo') data[1] = null
            if (damage === 'titolo assente') delete data[0].title
            if (damage === 'zoom eccessivo') data[n - 1].zoom = 4
            if (damage === 'zoom minimo') data[n - 1].zoom = 0.5
            const good = list(n).filter(
              (i) =>
                !(
                  (damage === 'schema' && i === 2) ||
                  (damage === 'record nullo' && i === 1)
                ),
            )
            const expectedOrder = good
              .filter(pin)
              .concat(good.filter((i) => !pin(i)))
            const selected = good.includes(active) ? url(active) : ''
            const expected = expectedOrder.map((i) => [
              url(i),
              i === 0 && damage === 'titolo assente' ? url(i) : 'T' + i,
              pin(i),
              i === n - 1 && damage === 'zoom minimo'
                ? 0.5
                : i === n - 1 && damage === 'zoom eccessivo'
                  ? 1
                  : 1.25,
              i !== active,
            ])
            localStorage.setItem(
              'aegis.session',
              JSON.stringify({ active, items: data }),
            )
            $('#restoreFlag').checked = true
            begin()
            const actual = pages
              .filter((p) => p.url)
              .map((p) => [p.url, p.title, p.pin, p.zoom, !!p.sleeping])
            check(
              'Ripristino sessioni',
              n +
                ' schede · fissate ' +
                mask.toString(2).padStart(3, '0') +
                ' · indice ' +
                active +
                ' · ' +
                damage,
              [expected, selected, selected ? [selected] : []],
              [actual, current().url, requests()],
            )
          }
  }
  if (suite === 'keyboard') {
    for (let n = 8; n <= 15; n++)
      for (const start of list(8))
        for (const count of [0, 3])
          for (const [key, ctrlKey, shiftKey, destination] of [
            ['ArrowLeft', false, false, (start + n - 1) % n],
            ['ArrowRight', false, false, (start + 1) % n],
            ['Home', false, false, 0],
            ['End', false, false, n - 1],
            ['Tab', true, false, (start + 1) % n],
            ['Tab', true, true, (start + n - 1) % n],
            ['1', true, false, 0],
            ['4', true, false, 3],
            ['8', true, false, 7],
            ['9', true, false, n - 1],
            ['Delete', false, false, Math.min(start, n - 2)],
            ['w', true, false, Math.min(start, n - 2)],
          ]) {
            reset()
            const items = list(n).map((i) => ({
              ...makeTab(),
              title: 'T' + i,
              pin: i < count,
            }))
            pages = items.slice()
            select(items[start].id)
            const target = $('.tab.active')
            target.focus({ preventScroll: true })
            target.dispatchEvent(
              new KeyboardEvent('keydown', {
                key,
                ctrlKey,
                shiftKey,
                bubbles: true,
                cancelable: true,
              }),
            )
            const remove = key === 'w' || key === 'Delete'
            const expected = items
              .filter((_, i) => !(remove && start === i))
              .map((p) => p.title)
            const a = $('.tab.active')
            const box = a.getBoundingClientRect(),
              clip = tabs.getBoundingClientRect()
            check(
              'Tastiera e schede',
              n +
                ' schede · ' +
                count +
                ' fissate · posizione ' +
                (start + 1) +
                ' · ' +
                (ctrlKey ? 'Ctrl+' : '') +
                (shiftKey ? 'Maiusc+' : '') +
                key,
              [expected, expected[destination], 1, true, true],
              [
                pages.map((p) => p.title),
                current().title,
                tabs.querySelectorAll('[aria-selected=true]').length,
                document.activeElement === a,
                box.left >= clip.left - 1 && box.right <= clip.right + 1,
              ],
            )
          }
  }
  if (suite === 'closed') {
    for (let n = 4; n <= 10; n++)
      for (const mode of [
        'prima',
        'ultima',
        'pari',
        'dispari',
        'centrali',
        'tutte',
      ])
        for (const action of ['una', 'gruppo', 'disattivata', 'elenco'])
          for (const [pinned, z] of [
            [0, 1],
            [1, 0.5],
            [2, 1.3],
            [3, 3],
            [0, 2],
            [1, 1.75],
          ]) {
            reset()
            const chosen = {
              prima: (i) => i === 0,
              ultima: (i) => i === n - 1,
              pari: (i) => i % 2 === 0,
              dispari: (i) => i % 2 === 1,
              centrali: (i) => i > 0 && i !== n - 1,
              tutte: () => true,
            }[mode]
            const numbers = list(n)
            const victims = numbers.filter(chosen)
            const keep = numbers.filter((i) => !chosen(i))
            const enabled = action !== 'disattivata'
            $('#historyFlag').checked = enabled
            pages = numbers.map((i) => ({
              ...makeTab(),
              url: url(i),
              title: 'T' + i,
              pin: i < pinned,
              zoom: z,
            }))
            id = pages.at(-1).id
            removeTabs(pages.filter((_, i) => chosen(i)))
            sent.length = 0
            if (action === 'gruppo') restoreClosed(closed)
            if (action === 'una' || !enabled) reopen()
            const restored =
              action === 'una'
                ? victims.slice(0, 1)
                : action === 'gruppo'
                  ? victims
                  : []
            const open = keep.concat(restored).sort((a, b) => a - b)
            const remaining = enabled
              ? victims.slice(restored.length).reverse().map(url)
              : []
            check(
              'Recupero schede',
              n +
                ' schede · ' +
                mode +
                ' · ' +
                action +
                ' · fissate ' +
                pinned +
                ' · zoom ' +
                Math.round(z * 100) +
                '%',
              [
                open.map((i) => [url(i), i < pinned, z]),
                remaining,
                restored.slice(0, 1).map(url),
              ],
              [
                pages.filter((p) => p.url).map((p) => [p.url, p.pin, p.zoom]),
                closed.map((r) => r.url),
                requests(),
              ],
            )
          }
  }
  if (suite === 'suggest') {
    const titles = [
      'Caffè',
      'Manuale',
      'Γειά',
      '東京',
      'Файл',
      'Déjà',
      'Lago blu',
      '🔎 Guide',
      'Verde',
      'C#',
      'Piazza',
      'Résumé',
      'Menù',
      'Roma 2026',
      'Straße',
      'Piñata',
      'İstanbul',
      'Мир',
      '朝',
      'Cartella',
      'A+B',
      'R&D',
      'Tè',
      'Lettera',
      'Δελτα',
      '<test>',
      '✨',
      'Torna qui',
      '100%',
      'Parigi',
    ]
    for (const title of titles)
      for (const domain of [
        'example.org',
        'en.example.net',
        '127.0.0.1',
        'xn--bcher-kva.example',
        '[::1]:8080',
      ])
        for (const source of ['preferiti', 'recenti'])
          for (const query of ['titolo', 'dominio', 'nessuna']) {
            reset()
            const hit = { title, url: 'https://' + domain + '/ref' }
            saved = source === 'preferiti' ? [hit] : []
            recent = source === 'recenti' ? [hit] : []
            shortcuts = []
            const input = source === 'preferiti' ? addr : q
            input.value =
              query === 'titolo'
                ? '  ' + title.toLowerCase() + '  '
                : query === 'dominio'
                  ? domain.toUpperCase()
                  : 'introvabile'
            input.dispatchEvent(new Event('input', { bubbles: true }))
            check(
              'Suggerimenti locali',
              title + ' · ' + domain + ' · ' + source + ' · ' + query,
              query === 'nessuna' ? [] : [[title, hit.url]],
              [...$('#suggestions').options].map((o) => [o.text, o.value]),
            )
          }
  }
  return rows
}
