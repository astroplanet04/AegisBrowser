// Exercise the real early script with trusted clicks, keyboard activation, and
// same-document navigation. Never reach the network or connect to a real store.
const assert = require('node:assert/strict')
const path = require('node:path')
const { chromium, shell } = require('./verify.cjs')
;(async () => {
  const browser = await chromium.launch({
    executablePath: path.join(
      process.env.ProgramFiles,
      'Google/Chrome/Application/chrome.exe',
    ),
    headless: true,
    args: ['--disable-background-networking', '--no-first-run'],
  })
  try {
    const page = await browser.newPage()
    const id = 'nngceckbapebfimnlniiiahkandclblb'
    const link = 'https://chromewebstore.google.com/detail/bitwarden/' + id
    await page.route('**/*', (r) =>
      r.fulfill({
        contentType: 'text/html',
        body: '<button id="install"><span>Aggiungi</span></button><button id="other">Aggiungi alla lista</button><script>window.clicked=0; document.addEventListener("click",()=>window.clicked++)</script>',
      }),
    )
    await page.addInitScript(() => {
      window.sent = []
      window.ipc = { postMessage: (s) => sent.push(s) }
    })
    await page.addInitScript({
      content: require('node:fs')
        .readFileSync('crates/aegis-desktop/src/page_context.js', 'utf8')
        .replace('chromewebstore.google.com', 'store.example.test'),
    })
    const state = () =>
      page.evaluate(() => [
        sent.filter((s) => s === 'storeOffer').length,
        clicked,
      ])
    const fixture = link.replace(
      'chromewebstore.google.com',
      'store.example.test',
    )
    await page.goto(fixture + '?hl=it')
    await page.click('#install span')
    assert.deepEqual(await state(), [1, 0])
    await page.locator('#install').press('Enter')
    assert.deepEqual(await state(), [2, 0])
    await page.click('#other')
    await page.evaluate(() => document.getElementById('install').click())
    assert.deepEqual(await state(), [2, 2])
    await page.evaluate(() => history.pushState(null, '', '/search/test'))
    await page.click('#install')
    assert.deepEqual(await state(), [2, 3])
    await page.evaluate((id) => {
      history.pushState(null, '', '/detail/' + id)
      document.getElementById('install').innerText = 'Add to Chrome'
    }, id)
    await page.click('#install')
    assert.deepEqual(await state(), [3, 3])
    for (const url of [
      fixture.replace('.test/', '.test.example/'),
      fixture.replace('https', 'http'),
      fixture.replace(id, 'invalid'),
      fixture.replace('/detail/', '/home/'),
    ]) {
      await page.goto(url)
      await page.click('#install')
      assert.deepEqual(await state(), [0, 1])
    }
    await page.close()
    const { page: ui, faults } = await shell(browser, 1120, 760, 'dark', 1)
    await ui.evaluate((url) => {
      update(id, 'url', url)
      update(id, 'visited', true)
      storeOffer(id + 1, url)
    }, link)
    assert.equal(await ui.locator('#mvDialog[open]').count(), 0)
    await ui.evaluate((url) => storeOffer(id, url), link)
    assert.equal(
      await ui.locator('#mvTitle').textContent(),
      'Bitwarden per Chrome',
    )
    await ui.click('#mvCancel')
    assert(
      await ui.evaluate(
        () =>
          !sent.some((x) =>
            [
              'addonsStore',
              'addonsChromeWindow',
              'addonsBitwarden',
              'chromeStore',
            ].includes(x[0]),
          ),
      ),
    )
    const generic = 'abcdefghijklmnopabcdefghijklmnop'
    const future =
      'https://chromewebstore.google.com/detail/extension/' +
      generic +
      '/?hl=it'
    await ui.evaluate((url) => {
      add()
      update(id, 'url', url)
      update(id, 'visited', true)
      storeOffer(id, url)
    }, future)
    assert.equal(
      await ui.locator('#mvTitle').textContent(),
      'Dal Chrome Web Store',
    )
    assert((await ui.locator('#mvContent').innerText()).includes(generic))
    assert(!(await ui.evaluate(() => sent.some((x) => x[0] === 'addonsStore'))))
    await ui.click('#mvAccept')
    assert.deepEqual(
      await ui.evaluate(() => [sent.at(-1)[0], sent.at(-1)[2]]),
      ['addonsStore', generic],
    )
    await ui.evaluate(() => localExtensions.receive([], 'Errore di rete'))
    assert(await ui.isVisible('#retryStore'))
    await ui.click('#retryStore')
    await ui.locator('#mvContent').getByText('Apri in Chrome separato').click()
    assert.deepEqual(
      await ui.evaluate(() => [sent.at(-1)[0], sent.at(-1)[2]]),
      ['addonsChromeWindow', generic],
    )
    await ui.evaluate(() => localExtensions.receive([], ''))
    await ui.click('#installFromStore')
    await ui.fill('#storeURL', future)
    await ui.press('#storeURL', 'Enter')
    assert.deepEqual(
      await ui.evaluate(() => [sent.at(-1)[0], sent.at(-1)[2]]),
      ['addonsStore', generic],
    )
    await ui.evaluate(
      (id) =>
        localExtensions.review({
          name: 'Test',
          access: ['Siti · https://example.org/*'],
          store_id: id,
          folder: 'test',
          version: '1.0',
          side: 'panel.html',
        }),
      generic,
    )
    assert(await ui.isChecked('#mvPinOnInstall'))
    await ui.click('#mvCancel')
    assert.equal(await ui.evaluate(() => sent.at(-1)[0]), 'addonsCancel')
    await ui.evaluate((id) => {
      const pack = {
        name: 'Test',
        access: [],
        store_id: id,
        folder: 'test',
        version: '1.0',
        side: 'panel.html',
      }
      const item = { id, enabled: true, name: 'Test', package: pack }
      localExtensions.receive([item], '')
      localExtensions.open(item)
    }, generic)
    assert.deepEqual(
      await ui.evaluate(() => JSON.parse(sent.at(-1)[2]).slice(0, 2)),
      [generic, 'side'],
    )
    await ui.evaluate(() => localExtensions.details(localExtensions.items[0]))
    await ui.locator('#mvContent').getByText('Cerca aggiornamenti').click()
    assert.equal(await ui.locator('#mvTitle').innerText(), 'Aggiorna Test')
    await ui.click('#mvCancel')
    await ui.evaluate(() => {
      const metadata = {
        name: 'Bitwarden',
        folder: 'qa',
        version: '1.0',
        access: [],
        popup: 'popup.html',
      }
      const installed = {
        id: bitwardenID,
        enabled: true,
        official: true,
        name: metadata.name,
        package: metadata,
      }
      savePins([0, 24, 1])
      localExtensions.receive([installed], '')
    })
    assert.deepEqual(await ui.evaluate(() => pins), [0, id, 1])
    await ui.click('[data-pin="' + id + '"]')
    assert.equal(await ui.evaluate(() => sent.at(-1)[0]), 'addonsOpen')
    assert.deepEqual(
      await ui.evaluate(() => JSON.parse(sent.at(-1)[2]).slice(0, 2)),
      [id, 'popup'],
    )
    assert.deepEqual(faults, [])
    await ui.close()
    console.log(
      'Store click, keyboard, navigation, origins, cancel and migrated pin OK',
    )
  } finally {
    await browser.close()
  }
})().catch((err) => {
  console.error(err.message)
  process.exitCode = 1
})
