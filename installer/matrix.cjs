module.exports = async (p, ck, faults, w, h, theme, dpr) => {
  const snap = async (name) => {
    if ([640, 1240, 1536].includes(w))
      await p.screenshot({
        path: 'target/ui-qa/' + theme + '-' + w + '-' + name + '.png',
        scale: 'css',
      })
  }
  const a = await p.evaluate(() => {
    const rect = (e) => e.getBoundingClientRect().toJSON()
    const rgb = (s) =>
      s
        .match(/[0-9.]+/g)
        .slice(0, 3)
        .map(Number)
    function light(v) {
      return v
        .map((x) => x / 255)
        .map((t) => (t <= 0.04045 ? t / 12.92 : ((t + 0.055) / 1.055) ** 2.4))
        .reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0)
    }
    function contrast(a, b) {
      const x = light(rgb(a)),
        y = light(rgb(b))
      return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
    }
    const field = getComputedStyle(q, '::placeholder').color,
      bg = getComputedStyle($('#search')).backgroundColor
    const rows = [...document.querySelectorAll('.shortcut')].map(rect)
    const controls = [...document.querySelectorAll('header button,nav button')]
      .filter((e) => e.offsetWidth)
      .map(rect)
    const hit = (e) => {
      const r = rect(e)
      return e.contains(
        document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
      )
    }
    return {
      width: innerWidth,
      height: innerHeight,
      dpr: devicePixelRatio,
      dark: document.body.classList.contains('dark'),
      heading: rect($('h1')),
      search: rect($('#search')),
      addr: rect(addr),
      bar: rect($('nav')),
      tabs: rect(tabs),
      controls,
      rows,
      gap: rect($('#customize')).y - rect(links).bottom,
      scroll: [
        start.scrollHeight - start.clientHeight,
        start.scrollWidth - start.clientWidth,
      ],
      plain: !canvas.offsetWidth,
      ratio: contrast(field, bg),
      textRatio: contrast(
        getComputedStyle($('.shortcut>button')).color,
        getComputedStyle(start).backgroundColor,
      ),
      hit: ['#more', '#newTab', '#customize', '#tabSearch', '#q'].every((s) =>
        hit($(s)),
      ),
    }
  })
  ck(
    'Dimensione e scala effettive',
    a.width === w && a.height === h && a.dpr === dpr,
    [a.width, a.height, a.dpr],
  )
  ck(
    'Tema di sistema e sfondo uniforme',
    a.dark === (theme === 'dark') && a.plain,
    [a.dark, a.plain],
  )
  ck(
    'Allineamento barra con WebView',
    a.bar.bottom === 88 && a.tabs.bottom === a.bar.top,
    [a.tabs.bottom, a.bar.top, a.bar.bottom],
  )
  ck(
    'Controlli della barra senza sovrapposizioni',
    a.controls.every(
      (r, i) =>
        r.width >= 28 &&
        r.right <= w &&
        r.left >= 0 &&
        a.controls
          .slice(i + 1)
          .every(
            (b) =>
              b.left >= r.right ||
              b.top >= r.bottom ||
              b.right <= r.left ||
              b.bottom <= r.top,
          ),
    ),
    a.controls.map((r) => [r.x, r.y, r.width]),
  )
  ck('Spazio utile per indirizzo', a.addr.width >= 260 && a.addr.height >= 16, [
    a.addr.width,
    a.addr.height,
  ])
  ck(
    'Ricerca centrata sotto il marchio',
    Math.abs(a.search.x + a.search.width / 2 - w / 2) < 1 &&
      a.search.top > a.heading.bottom &&
      a.search.height >= 44,
    [a.search.x, a.search.width, a.search.y],
  )
  ck('Contrasto segnaposto della ricerca', a.ratio >= 4.5, a.ratio)
  ck('Contrasto testi dei collegamenti', a.textRatio >= 4.5, a.textRatio)
  ck(
    'Collegamenti visibili su una riga',
    a.rows.length === 6 &&
      a.rows.every(
        (r, i) =>
          r.y === a.rows[0].y &&
          r.y >= a.search.bottom &&
          r.width > 60 &&
          (!i || r.x >= a.rows[i - 1].right),
      ),
    a.rows.map((r) => [r.x, r.y]),
  )
  ck(
    'Nessuno scorrimento o collisione con Personalizza',
    a.scroll.every((x) => x <= 1) && a.gap >= 12,
    [a.scroll, a.gap],
  )
  ck('Bersagli interattivi accessibili al puntatore', a.hit)
  await snap('home')
  await p.click('#more')
  const m = await p.evaluate(() => {
    const rect = (e) => e.getBoundingClientRect().toJSON()
    return {
      box: rect(sheet),
      fixed: getComputedStyle(popup).position,
      search: rect($('#search')),
      delta: sheet.scrollHeight - sheet.clientHeight,
      zoom: [...sheet.querySelectorAll('.zoomRow button')].map(rect),
      titleClip: [...sheet.querySelectorAll('button span')]
        .filter((n) => n.scrollWidth > n.clientWidth)
        .map((n) => n.textContent),
    }
  })
  ck(
    'Menu sovrapposto senza spostare la ricerca',
    m.fixed === 'fixed' &&
      m.search.y === a.search.y &&
      m.search.x === a.search.x,
    [m.fixed, m.search.y, a.search.y],
  )
  ck(
    'Menu compatto ancorato a destra',
    m.box.width === 298 &&
      m.box.right === w - 8 &&
      m.box.top >= 80 &&
      m.box.bottom <= h,
    [m.box.x, m.box.y, m.box.width, m.box.height],
  )
  ck('Azioni menu non troncate', m.delta <= 1 && !m.titleClip.length, [
    m.delta,
    m.titleClip,
  ])
  ck(
    'Tre pulsanti zoom affiancati',
    m.zoom.length === 3 &&
      m.zoom.every(
        (r, i) =>
          r.y === m.zoom[0].y &&
          r.right <= m.box.right &&
          (!i || r.x >= m.zoom[i - 1].right),
      ),
    m.zoom.map((r) => [r.x, r.y]),
  )
  await snap('menu')
  await p.locator('#sheet button[title="Impostazioni"]').click()
  const s = await p.evaluate(() => ({
    side: $('aside').getBoundingClientRect().right,
    content: $('#content').getBoundingClientRect().x,
    scroll: pane.scrollWidth - pane.clientWidth,
    // I pulsanti nascosti (sfondo, sincronizzazione spenta) non contano.
    items: [...$('#settings').querySelectorAll('input,select,button')]
      .filter((b) => !b.closest('[hidden]'))
      .map((b) => [b.id, b.getBoundingClientRect().right, b.clientWidth]),
  }))
  ck(
    'Barra laterale separata dai contenuti',
    s.content >= s.side && s.scroll <= 1,
    [s.side, s.content, s.scroll],
  )
  ck(
    'Opzioni raggiungibili senza tagli orizzontali',
    s.items.length >= 8 &&
      s.items.every(([, x, width]) => x <= w && width >= 30),
    s.items,
  )
  await snap('settings')
  await p.click('#newTab')
  await p.click('#links .shortcut:last-child button')
  const d = await p.locator('#editor').boundingBox()
  ck(
    'Editor interamente nella finestra',
    d && d.x > 0 && d.y > 0 && d.x + d.width < w && d.height + d.y < h,
    d,
  )
  await p.keyboard.press('Escape')
  await p.click('#tabSearch')
  const search = await p.locator('#sheet').boundingBox()
  ck(
    'Ricerca schede nei limiti e con focus',
    search.x > 0 &&
      search.x + search.width <= w &&
      search.y + search.height <= h &&
      (await p
        .locator('#tabquery')
        .evaluate((el) => document.activeElement === el)),
    search,
  )
  await p.keyboard.press('Escape')
  await p.evaluate(() => {
    for (let i = 0; i < 16; i++) add()
    tabMenu({ preventDefault() {}, clientX: innerWidth - 1 }, current())
  })
  const r = await p.locator('#sheet').boundingBox()
  ck(
    'Menu contestuale sul bordo destro con 19 schede',
    r.x >= 0 && r.x + r.width <= w && r.y + r.height <= h && !faults.length,
    [r, faults],
  )
}
