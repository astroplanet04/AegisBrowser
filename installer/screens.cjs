// Real size changes exercise the CSS breakpoints on either side of 740 and 560.
module.exports = async (page, record) => {
  const sizes = [
    [640, 460],
    [670, 500],
    [720, 560],
    [739, 561],
    [740, 560],
    [741, 559],
    [780, 620],
    [900, 630],
    [1024, 768],
    [1240, 820],
    [1366, 720],
    [1920, 1080],
  ]
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme })
    await page.waitForFunction(
      (d) => document.body.classList.contains('dark') === d,
      scheme === 'dark',
    )
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height })
      for (const section of [
        'saved',
        'recent',
        'closed',
        'extensions',
        'settings',
      ]) {
        const checks = await page.evaluate((mode) => {
          const record = []
          const ask = (label, pass, details) =>
            record.push([label, !!pass, details])
          const data = Array.from({ length: 8 }, (_, i) => ({
            url: 'https://' + i + '.example.org/' + 'pagina-'.repeat(65),
            title: 'Una pagina dal titolo molto lungo '.repeat(11) + i,
            pin: i % 2 === 0,
            time: Date.now(),
            index: i,
          }))
          saved = data.slice()
          recent = data.slice()
          closed = data.slice()
          library(mode)
          const form = mode === 'extensions' || mode === 'settings'
          const block = form ? $('#' + mode) : $('#results')
          const controls = [
            ...block.querySelectorAll('button,input,select'),
          ].filter((e) => e.offsetWidth)
          const rect = (n) => n.getBoundingClientRect()
          const title = rect(pane.querySelector('h2'))
          const minW = innerWidth
          const side = rect($('aside'))
          const target = rect(block)
          const area = $('#content')
          const actual = [...pane.querySelectorAll('[aria-current=page]')].map(
            (b) => b.dataset.mode,
          )
          ask(
            'Sezione corrente nella barra laterale',
            actual.length === 1 &&
              actual[0] === (mode === 'closed' ? 'recent' : mode),
            actual,
          )
          ask(
            'Titolo leggibile e in vista',
            title.left >= side.right &&
              title.right <= minW &&
              title.top >= 87 &&
              title.bottom <= innerHeight,
            [title.x, title.y, title.width],
          )
          ask(
            'Larghezza del pannello',
            target.width > 240 &&
              target.right <= minW &&
              target.x >= side.right,
            [target.x, target.width],
          )
          ask(
            'Nessuno scorrimento orizzontale',
            pane.scrollWidth <= pane.clientWidth + 1 &&
              area.scrollWidth <= area.clientWidth + 1,
            [
              pane.scrollWidth - pane.clientWidth,
              area.scrollWidth - area.clientWidth,
            ],
          )
          const groups = [...block.querySelectorAll(form ? 'label' : '.row')]
          const boxes = groups.map(rect)
          ask(
            'Righe separate e allineate',
            boxes.length > 3 &&
              boxes.every(
                (r, i) =>
                  r.width > 230 && (!i || r.top >= boxes[i - 1].bottom - 0.5),
              ),
            boxes.map((b) => [b.y, b.height]),
          )
          ask(
            'Controlli e testi accessibili',
            controls.length >= 4 &&
              controls.every(
                (c) =>
                  c.textContent.trim() ||
                  c.getAttribute('aria-label') ||
                  c.closest('label')?.textContent.trim(),
              ),
            controls.length,
          )
          const clipped = controls.filter((c) => {
            const b = rect(c)
            return (
              b.left < target.x - 1 ||
              b.right > target.right + 1 ||
              b.width < 26 ||
              b.height < 20
            )
          })
          ask(
            'Interruttori e pulsanti entro i bordi',
            !clipped.length,
            clipped.map((c) => c.id || c.title),
          )
          const last = controls.at(-1)
          last.scrollIntoView({ block: 'nearest', inline: 'nearest' })
          const b = rect(last)
          const hit = document.elementFromPoint(
            b.x + b.width / 2,
            b.y + b.height / 2,
          )
          ask(
            'Ultimo comando raggiungibile',
            last.contains(hit) && b.y >= 87 && b.bottom <= innerHeight + 1,
            [b.x, b.y, b.height],
          )
          return record
        }, section)
        for (const [label, ok, details] of checks)
          record(
            'Finestre e pannelli',
            width +
              '×' +
              height +
              ' · ' +
              scheme +
              ' · ' +
              section +
              ' · ' +
              label,
            ok,
            details,
          )
      }
    }
  }
}
