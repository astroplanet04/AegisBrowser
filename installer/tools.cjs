// UI, context and restoration tests. No real search or translation request leaves this suite.
const { chromium, shell } = require('./verify.cjs')
const fs = require('node:fs'),
  assert = require('node:assert/strict')
const script = (name) =>
  fs.readFileSync('crates/aegis-desktop/src/' + name + '.js', 'utf8')
;(async () => {
  const b = await chromium.launch({
    executablePath:
      process.env.ProgramFiles + '/Google/Chrome/Application/chrome.exe',
    headless: true,
  })
  try {
    for (const [w, h, theme] of [
      [640, 460, 'light'],
      [1000, 700, 'light'],
      [1280, 800, 'dark'],
    ]) {
      const { page: p, faults } = await shell(b, w, h, theme, 1)
      await p.click('#addons')
      assert.equal(await p.locator('.addonRow').count(), 25)
      for (const i of [1, 3, 0, 2]) {
        await p.locator('.addonRow button:last-child').nth(i).click()
        assert.equal(
          await p
            .locator('#pins button[data-pin="' + i + '"]')
            .getAttribute('aria-pressed'),
          'false',
        )
        assert(await p.locator('#sheet').isVisible())
      }
      await p.locator('.addonRow button:first-child').nth(1).click()
      assert.equal(
        await p.locator('[data-pin="1"]').getAttribute('aria-pressed'),
        'true',
      )
      assert(
        await p.evaluate(
          () =>
            sheet.scrollHeight <= sheet.clientHeight + 1 &&
            sheet.getBoundingClientRect().bottom <= innerHeight,
        ),
      )
      await p.screenshot({ path: 'target/ui-qa/' + w + '-puzzle.png' })
      await p.keyboard.press('Escape')
      await p.reload()
      assert.deepEqual(await p.evaluate(() => [pins, styleMask]), [
        [1, 3, 0, 2],
        2,
      ])
      await p.click('[data-pin="1"]')
      assert.equal(await p.evaluate(() => styleMask), 0)
      await p.click('[data-pin="1"]', { button: 'right' })
      await p.click('[title="Sposta a destra"]')
      assert.deepEqual(await p.evaluate(() => pins), [3, 1, 0, 2])
      await p.click('[data-pin="1"]', { button: 'right' })
      await p.click('[title="Stacca dalla barra"]')
      assert.deepEqual(await p.evaluate(() => pins), [3, 0, 2])
      await p.click('#addons')
      await p.click('#sheet [title="Gestisci estensioni"]')
      assert.equal(await p.evaluate(() => current().library), 'extensions')
      await p.click('aside [data-mode=settings]')
      await p.selectOption('#targetLang', 'fr')
      await p.reload()
      assert.equal(await p.evaluate(() => language), 'fr')
      const online = await p.evaluate(() => {
        const restricted = [
          'https://localhost/',
          'https://[::1]/',
          'https://user@a.example.org/',
          'https://team.local/',
          'https://192.168.0.1/',
          'https://example.org/?token=test',
          'https://intranet/',
        ]
        if (restricted.some(publicAddress)) return 'private URL'
        const site = 'https://example.org/page?x=1&y=two#section'
        update(id, 'url', site)
        update(id, 'visited', true)
        webMenu(42, 32)
        const click = (label) => {
          const data = JSON.parse(sent.at(-1)[2])
          const item = data.items.find((r) => r.text === label)
          panelResult(data.token, item.id)
        }
        click('Traduci pagina in francese')
        if (sent.some((m) => m[0] === 'go')) return 'premature request'
        click('Traduci in francese con Google')
        return sent.filter((m) => m[0] === 'go').at(-1)?.[2]
      })
      const u = new URL(online)
      assert.equal(u.hostname, 'translate.google.com')
      assert.equal(
        u.searchParams.get('u'),
        'https://example.org/page?x=1&y=two',
      )
      assert.equal(u.searchParams.get('tl'), 'fr')
      assert.deepEqual(faults, [])
      await p.close()
      console.log('Toolbar', w, h, theme, 'OK')
    }
    const p = await b.newPage()
    await p.setContent(
      '<h1>Example Domain</h1><p>Hello world!</p><p id="later">Original text</p><p translate="no">Do not translate</p><pre>Sample code</pre><input value="private"><a href="#target">Read more</a><p contenteditable>Draft text</p>',
    )
    await p.evaluate(() => {
      window.calls = 0
      window.ipc = {
        postMessage: (s) => {
          if (s === 'context') calls++
        },
      }
    })
    await p.addScriptTag({ content: script('page_context') })
    await p.click('h1', { button: 'right' })
    assert.equal(await p.evaluate(() => calls), 1)
    assert.equal(await p.evaluate(() => window.__aegisReadPoint()?.length), 2)
    assert.equal(await p.evaluate(() => window.__aegisReadPoint()), null)
    for (const selector of ['input', 'a', '[contenteditable]'])
      await p.click(selector, { button: 'right' })
    await p.click('h1', { button: 'right', modifiers: ['Shift'] })
    assert.equal(await p.evaluate(() => calls), 1)
    const texts = await p.evaluate(script('page_text').replace('__JOB__', '5'))
    assert.deepEqual(texts, [
      'Example Domain',
      'Hello world!',
      'Original text',
      'Read more',
    ])
    await p.evaluate(() => {
      document.querySelector('#later').textContent = 'Updated'
      window.__aegisPage(5, 0, ['Esempio', 'Ciao mondo', 'Prima', 'Leggi'])
    })
    assert.equal(await p.locator('h1').innerText(), 'Esempio')
    assert.equal(await p.locator('#later').innerText(), 'Updated')
    assert.equal(await p.locator('a').getAttribute('href'), '#target')
    await p.evaluate(() => window.__aegisPage(5, -1, []))
    assert.equal(await p.locator('h1').innerText(), 'Example Domain')
    assert.equal(await p.locator('a').innerText(), 'Read more')
    console.log('Context, editable controls, skipped text, original OK')
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
