// Browser shell tests use synthetic extension records. WebView2 --check-extensions
// independently verifies real install, storage, page script, popup and removal.
const { chromium, shell } = require('./verify.cjs')
const assert = require('node:assert/strict')
const path = require('node:path')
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
    for (const [w, h, mode] of [
      [1150, 770, 'dark'],
      [950, 680, 'light'],
      [640, 460, 'dark'],
    ]) {
      const { page, faults } = await shell(browser, w, h, mode, 1)
      const click = (selector) => page.locator(selector).first().click()
      const shot = (label) =>
        page.screenshot({ path: 'target/ui-qa/' + w + '-' + label + '.png' })
      const ext = {
        id: 'abcdefghijklmnopefghijklmnopabcd',
        name: 'Lettore di esempio',
        enabled: true,
        package: {
          name: 'Lettore di esempio',
          folder: 'Cartella locale',
          version: '1.0',
          access: ['Permesso · storage', 'Contenuti · https://example.org/*'],
          popup: 'popup.html',
          options: 'options.html',
        },
      }
      const event = () => page.evaluate(() => sent.at(-1))
      await page.evaluate(() => localExtensions.manage())
      await click('#getBitwarden')
      assert.equal(
        await page.locator('#mvAccept').textContent(),
        'Scarica e verifica',
      )
      await shot('bitwarden')
      await click('#mvCancel')
      await click('#pickExtension')
      assert.equal((await event())[0], 'addonsPick')
      await page.evaluate((x) => localExtensions.review(x.package), ext)
      assert(
        (await page.locator('#mvContent').textContent()).includes('storage'),
      )
      await shot('permission')
      await click('#mvAccept')
      assert.equal((await event())[0], 'addonsInstall')
      await page.evaluate((x) => localExtensions.receive([x], ''), ext)
      assert.ok(await page.locator('#pickExtension').isEnabled())
      await click('[data-mv-pin]')
      await shot('extensions')
      await click('#pins [data-pin]')
      assert.deepEqual(JSON.parse((await event())[2]).slice(0, 2), [
        ext.id,
        'popup',
      ])
      await click('#addons')
      await shot('puzzle')
      assert(await page.locator('.localRow').isVisible())
      await click('.localRow button:nth-child(2)')
      assert.equal(await page.locator('#pins button').count(), 0)
      await click('.localRow button:nth-child(2)')
      await click('.localRow button:nth-child(3)')
      await click('#mvContent button')
      assert.deepEqual(JSON.parse((await event())[2]).slice(0, 2), [
        ext.id,
        'options',
      ])
      await page.reload()
      await page.evaluate((x) => localExtensions.receive([x], ''), ext)
      assert.equal(await page.locator('#pins button').count(), 1)
      await click('#addons')
      await click('.localRow button:last-child')
      await click('#mvContent button:last-child')
      await click('#mvAccept')
      assert.deepEqual((await event()).slice(0, 1), ['addonsRemove'])
      await page.evaluate(
        (x) =>
          localExtensions.receive(
            [{ ...x, name: '<img src=x onerror=alert(1)>' + 'X'.repeat(220) }],
            '',
          ),
        ext,
      )
      assert.equal(await page.locator('#mvList img').count(), 0)
      assert.ok(
        await page.evaluate(() =>
          ['#extensions', '#mvList', '.mvCard'].every(
            (s) => $(s).scrollWidth <= $(s).clientWidth + 1,
          ),
        ),
      )
      if (process.env.AEGIS_TEST_META) {
        const entries = JSON.parse(
          require('node:fs').readFileSync(process.env.AEGIS_TEST_META, 'utf8'),
        )
        const [id, pack] = Object.entries(entries)[0]
        assert.equal(pack.name, 'Bitwarden')
        pack.folder = 'Bitwarden-Chrome-' + pack.version
        await page.evaluate((pack) => {
          localExtensions.receive([], '')
          savePins([addonDefs.findIndex((d) => d[2] === 'vault')])
          localExtensions.review(pack, true)
        }, pack)
        await page.check('#mvPinOnInstall')
        await shot('bitwarden-review')
        await click('#mvAccept')
        assert.equal((await event())[0], 'addonsInstall')
        await page.evaluate((ext) => localExtensions.receive([ext], ''), {
          id,
          package: pack,
          name: pack.name,
          enabled: true,
          official: true,
        })
        assert.deepEqual(await page.evaluate(() => pins), [id])
        assert.equal(await page.locator('#pins img').count(), 1)
        await shot('bitwarden-manager')
        await click('#addons')
        await shot('bitwarden-puzzle')
        await click('.localRow button:first-child')
        assert.deepEqual(JSON.parse((await event())[2]).slice(0, 2), [
          id,
          'popup',
        ])
      }
      assert.deepEqual(faults, [])
      console.log(
        w,
        mode,
        'popup, pin, settings, permissions, persistence, layout OK',
      )
      await page.close()
    }
  } finally {
    await browser.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
