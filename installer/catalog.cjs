const { chromium, shell } = require('./verify.cjs')
const assert = require('node:assert/strict')
const fs = require('node:fs')
;(async () => {
  const b = await chromium.launch({
    executablePath:
      process.env.ProgramFiles + '/Google/Chrome/Application/chrome.exe',
    headless: true,
  })
  try {
    for (const [w, h, mode] of [
      [640, 460, 'dark'],
      [1200, 880, 'light'],
    ]) {
      const { page: p, faults } = await shell(b, w, h, mode, 1)
      p.setDefaultTimeout(15000)
      await p.click('#more')
      await p.evaluate(() => { dismiss(); library('sessions') })
      assert.equal(await p.evaluate(() => sent.at(-1)[0]), 'sessionList')
      await p.evaluate(() =>
        sessionSources([
          {
            browser: 'Chrome',
            profile: 'Default',
            when: 1796804000000,
            label: 'Sessione',
          },
          {
            browser: 'Thorium',
            profile: 'Profile 2',
            when: 1796804000000,
            label: 'Sessione',
          },
          {
            browser: 'Thorium',
            profile: 'Profile 3',
            when: 1796804035000,
            label: 'Sessione',
          },
          {
            browser: 'Firefox',
            profile: 'Prova',
            when: 1796804035000,
            label: 'Backup',
          },
        ]),
      )
      await p.selectOption('#sourceBrowser', 'Thorium')
      await p.selectOption('#sourceProfile', 'Profile 3')
      await p.click('#readSource')
      assert.equal(await p.evaluate(() => JSON.parse(sent.at(-1)[2])[1]), 2)
      await p.evaluate(() =>
        sessionPreview(sessionToken, {
          tabs: [
            {
              url: 'https://it.wikipedia.org/wiki/Torino',
              title: 'Torino · Wikipedia',
              window: 1,
              pin: true,
            },
            {
              url: 'https://www.openstreetmap.org/',
              title: 'OpenStreetMap',
              window: 1,
              selected: true,
              active: true,
            },
            {
              url: 'https://developer.mozilla.org/',
              title: 'MDN Web Docs',
              window: 2,
              selected: true,
            },
            { url: 'https://www.openstreetmap.org/', title: 'Maps', window: 2 },
            { url: 'file:///C:/Test', window: 3 },
            { url: 'https://example.org/?token=test', window: 3 },
          ],
        }),
      )
      assert.equal(await p.locator('#sourceTabs input').count(), 4)
      assert.equal(
        await p.evaluate(() => sent.some((r) => r[0] === 'go')),
        false,
      )
      await p.check('#skipDuplicates')
      assert.equal(await p.evaluate(() => selectedSession().length), 3)
      await p.screenshot({ path: 'target/ui-qa/' + w + '-sessions.png' })
      await p.selectOption('#sourceWindow', '2')
      assert.equal(await p.evaluate(() => selectedSession().length), 2)
      await p.fill('#sessionFilter', 'MDN')
      await p.uncheck('#chooseAll')
      assert.equal(await p.evaluate(() => selectedSession().length), 1)
      await p.check('#chooseAll')
      await p.fill('#sessionFilter', '')
      await p.selectOption('#sourceWindow', '0')
      await p.fill('#sessionName', 'Prova')
      await p.click('#storeSource')
      await p.reload()
      await p.evaluate(() => {
        library('sessions')
        chooseSource('archive')
      })
      assert.equal(await p.locator('#sourceTabs input').count(), 3)
      await p.click('#openSource')
      assert.deepEqual(
        await p.evaluate(() => [
          pages.filter((t) => t.sleeping).length,
          !!pages[0].pin,
          sent.filter((r) => r[0] === 'go').map((r) => r[2]),
        ]),
        [2, true, ['https://www.openstreetmap.org/']],
      )
      await p.evaluate(() => {
        library('sessions')
        chooseSource('paste')
      })
      await p.fill(
        '#pasteTabs',
        'https://example.org/\nhttp://insecure.local/\nfile:///test\nhttps://example.org/?code=redacted',
      )
      await p.click('#parseTabs')
      assert.equal(await p.locator('#sourceTabs input').count(), 1)
      await p.click('#addons')
      await p.fill('.floating input,#sheet .filter input', 'bitwarden')
      assert.equal(await p.locator('.addonRow:visible').count(), 1)
      await p.locator('.addonRow:visible button:last-child').click()
      await p.keyboard.press('Escape')
      await p.click('[data-pin="24"]')
      assert.equal(
        await p
          .locator('#mvDialog[open] #mvTitle')
          .innerText({ timeout: 1800 }),
        'Bitwarden per Chrome',
      )
      assert.equal(
        await p.locator('#mvAccept').innerText(),
        'Scarica e verifica',
      )
      await p.keyboard.press('Escape')
      await p.evaluate(() => {
        savePins(addonDefs.map((_, i) => i))
        library('extensions')
      })
      assert(
        await p.evaluate(
          () =>
            $('#addr').clientWidth >= 85 &&
            $('#content').scrollWidth <= $('#content').clientWidth + 1,
        ),
      )
      await p.fill('#searchAddons', 'nota')
      assert.equal(await p.locator('#actionList .row:visible').count(), 1)
      assert.equal(
        await p.evaluate(() =>
          cleanedAddress(
            'https://example.org/a?utm_source=x&x=3%20b&gclid=z#test',
          ),
        ),
        'https://example.org/a?x=3%20b#test',
      )
      await p.evaluate(() => {
        add()
        update(
          id,
          'url',
          'https://chromewebstore.google.com/detail/bitwarden/' + bitwardenID,
        )
        update(id, 'visited', true)
        $('#chromeStore').click()
      })
      await p.waitForFunction(() => sent.some((r) => r[0] === 'panel'))
      const result = await p.evaluate(() => {
        const menu = JSON.parse(sent.filter((a) => a[0] === 'panel').at(-1)[2])
        const opened = sent.some((a) => a[0] === 'chromeStore')
        panelResult(
          menu.token,
          menu.items.find((item) => item.text === 'Apri in Google Chrome').id,
        )
        return [
          menu.extra.title,
          menu.items[0].text,
          menu.items.find((item) => item.icon === 'vault').text,
          opened,
          sent.at(-1)[0],
          webStoreId(
            'https://chromewebstore.google.com.invalid/detail/name/' +
              bitwardenID,
          ),
        ]
      })
      assert.deepEqual(result, [
        'Chrome Web Store',
        'Aggiungi Bitwarden ad Aegis…',
        'Usa Bitwarden Web in Aegis',
        false,
        'chromeStore',
        '',
      ])
      assert.deepEqual(faults, [])
      await p.close()
      console.log(
        'Sessions, persistence, toolbar, Chrome Store handoff',
        w,
        'OK',
      )
    }
    const p = await b.newPage()
    await p.setContent(
      '<article><h1>Test</h1><h2>Second</h2><p>Articolo di prova</p><img><a href="/">Test</a><video></video><audio></audio><div class="ad-slot"></div><pre>code</pre></article>',
    )
    const run = (cmd, value = 0) =>
      p.evaluate(
        fs
          .readFileSync('crates/aegis-desktop/src/page_tools.js', 'utf8')
          .replace('__COMMAND__', JSON.stringify(cmd))
          .replace('__VALUE__', value),
      )
    assert.deepEqual(await run('outline'), ['Test', 'Second'])
    assert.deepEqual(await run('stats'), [7, 1, 1])
    assert.equal(await run('heading', 1), true)
    assert.equal(await run('speed', 150), 2)
    assert.deepEqual(await run('mute'), [2, true])
    assert.deepEqual(await run('mute'), [2, false])
    for (const name of [
      'ads',
      'night',
      'warm',
      'mono',
      'contrast',
      'large',
      'column',
      'images',
      'font',
      'wrap',
      'printlinks',
      'cinema',
    ]) {
      await p.addStyleTag({
        path: 'crates/aegis-desktop/src/styles/' + name + '.css',
      })
      await p.evaluate(
        (n) =>
          document.documentElement.toggleAttribute('data-aegis-' + n, true),
        name,
      )
    }
    const computed = await p.evaluate(() => {
      const css = (s) => getComputedStyle(document.querySelector(s))
      return [
        css('.ad-slot').display,
        css('img').visibility,
        css('pre').whiteSpace,
        css('p').fontSize,
        css('p').fontFamily,
        css('body').filter,
        css('html').filter,
        css('p').maxWidth,
      ]
    })
    assert.deepEqual(computed.slice(0, 4), [
      'none',
      'hidden',
      'pre-wrap',
      '20px',
    ])
    assert.match(computed[4], /Verdana/)
    assert.match(computed[5], /grayscale/)
    assert.match(computed[6], /invert.+sepia.+contrast/)
    assert.notEqual(computed[7], 'none')
    await p.emulateMedia({ media: 'print' })
    await p.evaluate(
      () => (document.querySelector('a').href = 'https://example.org/'),
    )
    assert.match(
      await p.evaluate(
        () => getComputedStyle(document.querySelector('a'), '::after').content,
      ),
      /example.org|attr/,
    )
    await p.evaluate(() => {
      document.body.insertAdjacentHTML(
        'beforeend',
        '<ytd-watch-flexy><section id="comments">Comment</section></ytd-watch-flexy>',
      )
    })
    assert.equal(await p.locator('#comments').isVisible(), false)
    console.log('Page tools and 12 extra styles OK')
  } finally {
    await b.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
