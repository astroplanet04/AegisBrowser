// Exercise the real panel renderer with the exact models emitted by the shell.
const { chromium, shell } = require('./verify.cjs')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const read = (f) => fs.readFileSync('crates/aegis-desktop/src/' + f, 'utf8')
const template = read('floating.html')
  .replace('__STYLE__', () => read('browser.css') + read('panel.css') + read('studio.css'))
  .replace('__ICONS__', () => read('icons.js'))
  .replace('__PANEL__', () => read('panel.js'))
  .replace('__CHECK__', 'false')
;(async () => {
  const b = await chromium.launch({
    executablePath:
      process.env.ProgramFiles + '/Google/Chrome/Application/chrome.exe',
    headless: true,
  })
  try {
    for (const [w, h, mode] of [
      [640, 460, 'light'],
      [1080, 728, 'dark'],
    ]) {
      const { page: p, faults } = await shell(b, w, h, mode, 1)
      await p.evaluate(() => {
        update(id, 'url', 'https://example.org/')
        update(id, 'visited', true)
        update(id, 'lang', 'en')
        savePins([0, 1, 2, 3])
      })
      const popup = await b.newPage()
      popup.on('pageerror', (e) => faults.push(e.message))
      async function render(type, model) {
        assert.equal(model.type, type)
        await popup.setViewportSize({
          width: model.width,
          height: Math.min(model.height, h - 96),
        })
        await popup.goto('about:blank')
        await popup.evaluate(() => {
          window.ipc = { postMessage: (s) => (window.response = Number(s)) }
        })
        await popup.setContent(
          template.replace('__DATA__', () => JSON.stringify(model)),
        )
        const dims = await popup
          .locator('#sheet')
          .evaluate((s) => [
            s.scrollWidth - s.clientWidth,
            s.scrollHeight - s.clientHeight,
          ])
        assert(
          dims[0] <= 1 &&
            (dims[1] <= 1 || (h === 460 && type === 'chooseLanguage')),
          JSON.stringify({ type, mode, dims, extra: model.extra }),
        )
      }
      const latest = () =>
        p.evaluate(() =>
          JSON.parse(sent.filter((a) => a[0] === 'panel').at(-1)[2]),
        )
      async function click(title) {
        await popup.getByTitle(title, { exact: true }).click()
        const i = await popup.evaluate(() => window.response)
        assert(Number.isInteger(i))
        await p.evaluate((i) => panelResult(menuActive.token, i), i)
      }
      await p.click('#translate')
      await render('languages', await latest())
      await click('Lingua di traduzione')
      await render('chooseLanguage', await latest())
      assert.equal(await popup.locator('button').count(), 13)
      await click('Ucraino')
      await render('languages', await latest())
      assert.equal(await p.evaluate(() => language), 'uk')
      assert.equal(
        await p.evaluate(() => sent.some((a) => a[0] === 'go')),
        false,
      )
      await click('Lingua di traduzione')
      await render('chooseLanguage', await latest())
      await click('Italiano')
      await render('languages', await latest())
      await click('Traduci dall’inglese')
      const first = await p.evaluate(() => current().job)
      assert(first > 0)
      await p.click('#translate')
      await render('languages', await latest())
      await click('Interrompi traduzione')
      assert.equal(await p.evaluate(() => current().job), 0)
      await p.evaluate((token) => translateSegments(id, token, ['late']), first)
      assert.equal(
        await p.evaluate(() => sent.some((a) => a[0] === 'translated')),
        false,
      )
      await p.evaluate(() => {
        current().translated = 1
        showState()
      })
      await p.click('#translate')
      await render('languages', await latest())
      await popup.screenshot({
        path: 'target/ui-qa/translated-' + mode + '.png',
      })
      await click('Ritraduci pagina')
      assert(await p.evaluate((token) => current().job > token, first))
      await p.evaluate(() => {
        restoreText(current())
        languagePanel(true)
      })
      await render('languages', await latest())
      await p.evaluate(() => {
        dismiss()
        syncStore(
          id,
          'https://chromewebstore.google.com/detail/bitwarden-password-manage/' +
            bitwardenID,
        )
      })
      await p.click('#chromeStore')
      await p.waitForFunction(() => menuActive?.type === 'utility')
      await render('utility', await latest())
      await popup.screenshot({ path: 'target/ui-qa/store-' + mode + '.png' })
      await click('Usa Bitwarden Web in Aegis')
      await render('utility', await latest())
      await click('Unione europea · bitwarden.eu')
      assert.equal(
        await p.evaluate(() => sent.filter((a) => a[0] === 'go').at(-1)?.[2]),
        'https://vault.bitwarden.eu/',
      )
      await p.evaluate(() => {
        update(id, 'url', 'https://example.org/')
        update(id, 'visited', true)
        activateAddon(22)
      })
      await render('utility', await latest())
      await popup.evaluate(
        () =>
          (window.ipc.postMessage = (s) => (window.response = JSON.parse(s))),
      )
      await popup.fill('#memo', 'Promemoria di prova')
      await popup.getByTitle('Salva sul PC', { exact: true }).click()
      const answer = await popup.evaluate(() => window.response)
      await p.evaluate(([i, v]) => panelResult(menuActive.token, i, v), answer)
      assert.equal(
        await p.evaluate(() => read('note.example.org', '')),
        'Promemoria di prova',
      )
      assert.deepEqual(faults, [])
      await popup.close()
      await p.close()
      console.log(
        '13 languages, confirmation, cancel, delayed results, retranslate',
        w,
        mode,
        'OK',
      )
    }
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
