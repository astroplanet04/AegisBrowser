// Real renderer tests with intercepted navigation and a restrictive document policy.
const { chromium, shell } = require('./verify.cjs')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const read = (n) => fs.readFileSync('crates/aegis-desktop/src/' + n, 'utf8')
;(async () => {
  const b = await chromium.launch({
    executablePath:
      process.env.ProgramFiles + '/Google/Chrome/Application/chrome.exe',
    headless: true,
  })
  try {
    for (const [w, h, mode] of [
      [1200, 820, 'light'],
      [640, 460, 'dark'],
      [950, 850, 'dark'],
    ]) {
      const { page: p, faults } = await shell(b, w, h, mode, 1)
      p.setDefaultTimeout(15000)
      await p.click('#more')
      await p.click('#sheet [title="Impostazioni"]')
      await p.focus('#readSettings')
      await p.keyboard.press('Enter')
      assert(await p.locator('#readerSettings').isVisible())
      assert.equal(
        await p.evaluate(() => document.activeElement.id),
        'readAuto',
      )
      const preview = p.locator('#readSample p')
      const size = () => preview.evaluate((el) => getComputedStyle(el).fontSize)
      assert.equal(await size(), '18px')
      await p.screenshot({ path: 'target/ui-qa/' + w + '-dsa.png' })
      await p.selectOption('#readFont', { label: 'OpenDyslexic' })
      await p.waitForFunction(() =>
        [...document.fonts].some(
          (f) => f.family === 'Aegis OpenDyslexic' && f.status === 'loaded',
        ),
      )
      assert(
        (
          await preview.evaluate((e) => getComputedStyle(e).fontFamily)
        ).includes('OpenDyslexic'),
      )
      await p.screenshot({ path: 'target/ui-qa/' + w + '-opendyslexic.png' })
      await p.focus('#readAuto')
      await p.keyboard.press('Space')
      assert(await p.isChecked('#readAuto'))
      for (const [key, index] of [
        ['readHeight', 4],
        ['readFont', 3],
        ['readSize', 6],
        ['readWidth', 1],
        ['readLetters', 4],
        ['readWords', 4],
        ['readPaper', 3],
      ])
        await p.selectOption('#' + key, { index })
      assert.equal(await size(), '32px')
      assert.equal(
        await preview.evaluate((el) => getComputedStyle(el).lineHeight),
        '70.4px',
      )
      assert(
        await p.evaluate(
          () =>
            pane.scrollWidth <= pane.clientWidth + 1 &&
            $('#readSample').scrollWidth <= $('#readSample').clientWidth + 1,
        ),
      )
      assert(
        await p.evaluate(() =>
          [
            ...document.querySelectorAll(
              '#readerSettings input,#readerSettings select',
            ),
          ].every(
            (e) =>
              e.labels.length && e.offsetWidth >= 24 && e.offsetHeight >= 24,
          ),
        ),
      )
      await p.reload()
      await p.evaluate(() => openReading(null))
      assert.equal(await size(), '32px')
      assert(await p.isChecked('#readAuto'))
      await p.click('#readReset')
      assert.equal(await size(), '18px')
      await p.click('#readBack')
      assert.equal(
        await p.evaluate(() => document.activeElement.id),
        'readSettings',
      )
      const status = await p.evaluate(() => {
        const visit = (url) => {
          add()
          update(id, 'url', url)
          update(id, 'visited', true)
        }
        visit('https://example.org/')
        const original = current()
        const first = sent.filter((m) => m[0] === 'reading').at(-1)
        webMenu(12, 21)
        const hit = (label) => {
          const model = JSON.parse(
            sent.filter((a) => a[0] === 'panel').at(-1)[2],
          )
          const item = model.items.find((r) => r.text === label)
          if (!item) throw Error('Missing ' + label)
          panelResult(model.token, item.id)
        }
        hit('Disattiva lettura DSA')
        const stopped = sent.filter((m) => m[0] === 'reading').at(-1)
        visit('https://example.com/')
        const active = current()
        const check1 = readingEnabled(active) && !readingEnabled(original)
        select(original.id)
        $('#readPage').click()
        hit('Attiva in questa scheda')
        const check2 =
          readingEnabled(original) &&
          $('#readPage').getAttribute('aria-pressed') === 'true'
        $('#readPage').click()
        hit('Personalizza lettura')
        const check3 = current().library === 'reader' && !$('#readApply').hidden
        $('#readAuto').click()
        const check4 = !readingEnabled(active) && !readingEnabled(original)
        $('#readApply').click()
        const check5 =
          current() === original &&
          readingEnabled(original) &&
          !readingEnabled(active)
        return [
          JSON.parse(first[2]),
          stopped[2],
          check1,
          check2,
          check3,
          check4,
          check5,
        ]
      })
      assert.deepEqual(status, [
        [0, 1, 1, 2, 2, 2, 1],
        'off',
        true,
        true,
        true,
        true,
        true,
      ])
      assert.deepEqual(faults, [])
      console.log(w, mode, 'preview, keyboard, tabs, menu and storage OK')
      await p.close()
    }
    const p = await b.newPage({ viewport: { width: 720, height: 740 } })
    const html =
      '<meta http-equiv="Content-Security-Policy" content="default-src \u0027none\u0027"><html><body><main><article><h1>Un sentiero nel bosco</h1><p id="a">Un testo con <strong>grassetto</strong> e un <a href="#b">collegamento</a>.</p><blockquote>Secondo paragrafo.</blockquote><nav><p>Menu</p></nav><pre><code>let a=1</code></pre><div contenteditable="true"><p>Nota personale</p></div><textarea>Prova</textarea><input value="123"></article></main></body></html>'
    await p.setContent(html)
    const result = await p.evaluate(
      (source) => {
        const mount = eval('(' + source + ')')
        const css = (s) => getComputedStyle(document.querySelector(s))
        const blocked = [
          'nav p',
          'code',
          '[contenteditable] p',
          'input',
          'textarea',
        ]
        const original = document.body.innerHTML
        const lens = () =>
          blocked.map((s) => [
            css(s).fontSize,
            css(s).fontFamily,
            css(s).lineHeight,
            css(s).letterSpacing,
            css(s).backgroundColor,
          ])
        const baseline = JSON.stringify(lens())
        const link = document.querySelector('a')
        let events = 0
        link.onclick = (e) => {
          events++
          e.preventDefault()
        }
        function luma(rgb) {
          return rgb
            .match(/\d+/g)
            .slice(0, 3)
            .map((n) => n / 255)
            .map((v) =>
              v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4,
            )
            .reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0)
        }
        let count = 0,
          minContrast = 100
        for (const f of [0, 1, 2, 3, 4, 5])
          for (const paper of [1, 2, 3, 4])
            for (const level of [0, 2, 4]) {
              if (!mount([f, level, level, level, level, 2, paper]))
                throw Error('style failed')
              if (
                document.adoptedStyleSheets.length !== 1 ||
                JSON.stringify(lens()) !== baseline ||
                document.body.innerHTML !== original
              )
                throw Error('Unexpected edits')
              if (
                css('#a').fontSize !== [16, 18, 20, 22, 24][level] + 'px' ||
                css('strong').fontSize !== css('#a').fontSize
              )
                throw Error('Font size')
              for (const selector of ['#a', 'a']) {
                const fg = luma(css(selector).color),
                  bg = luma(css('#a').backgroundColor)
                minContrast = Math.min(
                  minContrast,
                  (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05),
                )
              }
              count++
            }
        link.click()
        const next = document.createElement('p')
        next.id = 'next'
        next.textContent = 'Altro testo'
        document.body.append(next)
        const dynamic = css('#next').fontSize === '24px'
        const changed = document.querySelector('#a').firstChild
        changed.data = 'Translated'
        mount(null)
        return {
          count,
          events,
          dynamic,
          minContrast,
          restored:
            document.adoptedStyleSheets.length === 0 &&
            css('#a').fontSize === '16px' &&
            changed.data === 'Translated',
        }
      },
      read('reader_style.js').replace(
        '__READFONT__',
        fs
          .readFileSync('crates/aegis-desktop/lang/OpenDyslexic-Regular.woff2')
          .toString('base64'),
      ),
    )
    console.log(result)
    assert(
      result.events === 1 &&
        result.dynamic &&
        result.restored &&
        result.minContrast >= 4.5,
    )
  } finally {
    await b.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
