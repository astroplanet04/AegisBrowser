// Real browser DOM, local events in place of WebView2. External requests are
// blocked by layout.cjs. The separate --check-web test uses native WebViews.
const assert = require('node:assert/strict')

module.exports = async function checkRecovery(page, shot) {
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await page.fill('#q', 'bozza personale')
  await page.click('#newTab')
  assert.equal(await page.inputValue('#q'), '')
  await page.locator('.tab').first().click()
  assert.equal(await page.inputValue('#q'), 'bozza personale')
  await page.locator('.tab').last().click()
  assert.equal(await page.locator('.tab[tabindex="0"]').count(), 1)
  await page.keyboard.press('ArrowRight')
  assert.equal(await page.inputValue('#q'), 'bozza personale')
  await page.keyboard.press('End')
  assert.equal(await page.inputValue('#q'), '')
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowLeft')
  assert.ok(await page.locator('.tab:last-child.active:focus').isVisible())
  await page.keyboard.press('Delete')
  assert.equal(await page.locator('.tab').count(), 1)
  assert.ok(await page.locator('.tab.active:focus').isVisible())
  await page.click('#newTab')

  await page.fill('#addr', 'example.org')
  await page.press('#addr', 'Enter')
  assert.ok(await page.isDisabled('#star'))
  await page.evaluate(() => {
    update(id, 'url', 'https://example.org/')
    update(id, 'title', 'Archivio')
    update(id, 'visited', true)
    addr.focus()
    update(id, 'url', 'https://example.com/guide')
    update(id, 'title', 'Guida di riferimento')
    update(id, 'visited', true)
    addr.blur()
  })
  assert.equal(await page.inputValue('#addr'), 'https://example.com/guide')
  await page.evaluate(() => {
    pinTab(current())
    current().zoom = 1.3
    closeTab(id)
    const visit = (url, title) => {
      add(url)
      update(id, 'url', url)
      update(id, 'title', title)
      update(id, 'visited', true)
    }
    visit('https://it.wikipedia.org/wiki/Alpi', 'Alpi – Wikipedia')
    visit('https://github.com/rust-lang/rust', 'Rust · GitHub')
    removeTabs(pages.filter((p) => p.url))
    mainMenu()
  })
  await page.locator('#sheet').getByText('Cronologia', { exact: true }).click()
  await page.click('#dismissed')
  assert.equal(await page.innerText('#closedCount'), '3')
  assert.equal(await page.locator('#results .row').count(), 3)
  assert.equal(
    await page.evaluate(() => localStorage.getItem('aegis.session')),
    null,
  )
  await shot('recovery')
  assert.deepEqual(
    await page.evaluate(() => {
      const pane = document.querySelector('#library')
      return [
        pane,
        ...pane.querySelectorAll(
          '#historyNav button, #listTools button:not([hidden])',
        ),
      ]
        .filter(
          (b) =>
            b.scrollWidth > b.clientWidth ||
            (b !== pane &&
              b.scrollHeight >
                b.clientHeight +
                  (b.getAttribute('aria-pressed') === 'true' ? 5 : 0)),
        )
        .map((b) => [
          b.id,
          b.scrollWidth,
          b.clientWidth,
          b.scrollHeight,
          b.clientHeight,
        ])
    }),
    [],
    'history layout overflow',
  )
  await page.fill('#filter', 'github')
  assert.equal(await page.locator('#results .row').count(), 1)
  assert.ok(await page.isHidden('#reopenAll'))
  await page.locator('#results .row button:first-child').click()
  assert.equal(
    await page.inputValue('#addr'),
    'https://github.com/rust-lang/rust',
  )
  await page.locator('.tab[aria-label="Cronologia"]').click()
  await page.fill('#filter', '')
  assert.equal(await page.innerText('#closedCount'), '2')
  await page.evaluate(() => {
    window.messages = []
  })
  await page.click('#reopenAll')
  const result = await page.evaluate(() => ({
    first: current().url,
    opened: messages.filter(([op]) => op === 'go').length,
    sleeping: pages.filter((p) => p.sleeping).length,
    pin: pages[0].pin,
    closed: closed.length,
  }))
  assert.deepEqual(result, {
    first: 'https://it.wikipedia.org/wiki/Alpi',
    opened: 1,
    sleeping: 1,
    pin: true,
    closed: 0,
  })
  await page.locator('.tab.pinned').click()
  assert.deepEqual(
    await page.evaluate(() =>
      messages.slice(-2).map(([op, , value]) => [op, value]),
    ),
    [
      ['go', 'https://example.com/guide'],
      ['zoom', '1.3'],
    ],
  )
  await page.evaluate(() => {
    go('example.org:8443#info')
    closeTab(id)
  })
  await page.keyboard.press('Control+Shift+T')
  assert.equal(await page.inputValue('#addr'), 'https://example.org:8443/#info')
  assert.ok(await page.locator('.tab.pinned.active').isVisible())
  await page.evaluate(() => {
    closeTab(id)
    library('closed')
  })
  await page.locator('#results .row button:last-child').click()
  assert.equal(await page.innerText('#closedCount'), '0')
  await page.click('#visits')
  await page.fill('#filter', 'nuovo.test')
  await page.evaluate(() => {
    const p = pages.find((p) => p.url.includes('wikipedia.org'))
    update(p.id, 'url', 'https://nuovo.test/')
    update(p.id, 'visited', true)
    update(p.id, 'title', 'Titolo aggiornato')
  })
  assert.match(await page.innerText('#results'), /Titolo aggiornato/)
  await page.evaluate(() =>
    closeTab(pages.find((p) => p.url === 'https://nuovo.test/').id),
  )
  assert.equal(await page.innerText('#closedCount'), '1')
  await page.locator('#results .row button:last-child').click()
  assert.equal(await page.innerText('#closedCount'), '0')
  await page.evaluate(() => {
    add('https://example.net/')
    closeTab(id)
    library('closed')
  })
  page.once('dialog', (dialog) => dialog.dismiss())
  await page.click('#forgetClosed')
  assert.equal(await page.innerText('#closedCount'), '1')
  page.once('dialog', (dialog) => dialog.accept())
  await page.click('#forgetClosed')
  assert.equal(await page.innerText('#closedCount'), '0')
  assert.ok(await page.evaluate(() => recent.length > 0))
  await page.reload()
  // La cronologia resta salvata; schede chiuse e campo di ricerca no.
  assert.ok(
    await page.evaluate(() => !closed.length && recent.length > 0 && !q.value),
  )
}
