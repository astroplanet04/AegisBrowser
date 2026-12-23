// Use only the temporary WebView2 profile created by this debug instance.
// Default: stop before downloading anything. --package exercises the
// approved Aegis test package in the throwaway profile. No sign-in.
const fs = require('node:fs'),
  path = require('node:path')
const { spawn } = require('node:child_process')
const { chromium } = require('../target/ui-qa/node_modules/playwright-core')
const assert = require('node:assert/strict')
const delay = (ms) => new Promise((r) => setTimeout(r, ms))
async function until(test, timeout = 24000) {
  const start = Date.now()
  do {
    const ok = await test()
    if (ok) return ok
    await delay(100)
  } while (Date.now() - start < timeout)
  throw Error('Timed out waiting for isolated WebView2')
}
async function otherPackages(ui, folder, until, delay, chromium) {
  const ids = [
    ['darkreader', 'eimadpbcbfnmbkopoojfekhnkhdbieeh'],
    ['translate', 'aapbdbdomjkkjkaonfhkkikfgjllcleb'],
    ['ublock', 'ddkjiahejlhfcafbddmgiahcphecmpfh'],
  ]
  if (process.argv.includes('--ublock')) ids.splice(0, 2)
  const hasError = async () => {
    const error = await ui.evaluate(() => localExtensions.error)
    if (error) throw Error(error)
  }
  const busy = async () => {
    await until(async () => {
      await hasError()
      return await ui.evaluate(() => !localExtensions.busy)
    }, 30000)
  }
  let browser
  try {
    await ui.evaluate(() => localExtensions.manage())
    await ui.click('#installFromStore', { timeout: 6000 })
    for (const input of [
      'abc',
      'https://fake.com/detail/' + ids[0][1],
      'https://x@chromewebstore.google.com/detail/' + ids[0][1],
    ]) {
      await ui.fill('#storeURL', input)
      assert(await ui.isDisabled('#mvAccept'))
    }
    await ui.click('#mvCancel')
    for (const [name, id] of ids) {
      console.log('Testing', name)
      await ui.click('#installFromStore', { timeout: 6000 })
      if (name === 'darkreader')
        await ui.screenshot({ path: 'target/ui-qa/webstore-0140.png' })
      await ui.fill(
        '#storeURL',
        name === 'translate'
          ? id
          : 'https://chromewebstore.google.com/detail/extension/' +
              id +
              '?hl=it',
      )
      assert(await ui.isEnabled('#mvAccept'))

      await ui.click('#mvAccept')
      await until(async () => {
        await hasError()
        return await ui.locator('#mvDialog[open] #mvPinOnInstall').count()
      }, 135000)
      assert(await ui.isChecked('#mvPinOnInstall'))
      assert((await ui.locator('#mvContent').innerText()).includes(id))
      assert(
        (await ui.locator('#mvContent').innerText()).includes(
          'Firme verificate',
        ),
      )
      assert(
        !(await ui.evaluate(
          (id) => localExtensions.items.some((e) => e.id === id),
          id,
        )),
      )
      await ui.screenshot({ path: 'target/ui-qa/' + name + '-review-0140.png' })
      await ui.click('#mvAccept')
      await busy()
      const ext = await ui.evaluate(
        (id) => localExtensions.items.find((e) => e.id === id),
        id,
      )
      assert(
        ext && ext.enabled && ext.package.store_id === id && ext.package.popup,
      )
      console.log(
        'Installed',
        ext.name,
        ext.package.version,
        ext.package.popup,
        !!ext.package.icon,
      )
      assert.equal(await ui.locator('#pins [data-pin="' + id + '"]').count(), 1)
      await ui.evaluate(() => add('https://example.org/'))
      await until(
        () =>
          ui.evaluate(
            () =>
              current().extensionProfile &&
              current().visited &&
              !current().loading &&
              current().title.includes('Example Domain'),
          ),
        55000,
      ).catch(async (e) => {
        console.log(
          'Test navigation',
          await ui.evaluate(() => ({
            profile: current().extensionProfile,
            visited: current().visited,
            loading: current().loading,
            example: current().title?.includes('Example Domain'),
            error: !!current().error,
          })),
        )
        throw e
      })
      await delay(2300)
      await ui.locator('#pins [data-pin="' + id + '"]').click({ timeout: 8000 })
      // Closing the last tab can stop the separate WebView2 process.
      // Re-read that test profile's DevToolsActivePort for each new website.
      if (browser) await browser.close().catch(() => {})
      {
        const endpoint = path.join(
          folder,
          'PagesWithExtensions',
          'EBWebView',
          'DevToolsActivePort',
        )
        const port = Number(
          fs.readFileSync(endpoint, 'utf8').trim().split(/\r?\n/)[0],
        )
        assert.ok(port > 0 && port <= 65535)
        browser = await chromium.connectOverCDP('http://127.0.0.1:' + port, {
          timeout: 10000,
        })
      }
      const panel = await until(
        () =>
          browser
            .contexts()
            .flatMap((c) => c.pages())
            .find((p) => p.url().startsWith('chrome-extension://' + id + '/')),
        25000,
      ).catch(async (e) => {
        await hasError()
        console.log(
          'Panel availability',
          browser
            .contexts()
            .flatMap((c) => c.pages())
            .map((p) => p.url().split(':')[0]),
        )
        throw e
      })
      await panel.waitForLoadState('domcontentloaded')
      await delay(2400)
      const state = await panel.evaluate(() => ({
        id: chrome.runtime?.id,
        title: document.title,
        items: document.querySelectorAll(
          'button,a,input,select,[role="button"]',
        ).length,
        chars: document.body.innerText.trim().length,
        storage: !!chrome.storage?.local,
      }))
      console.log('Panel', state)
      console.log(
        'Active query',
        await panel.evaluate(async () => {
          try {
            return [
              chrome.tabs.query.name,
              (
                await chrome.tabs.query({ currentWindow: true, active: true })
              ).map((t) =>
                t.url?.startsWith('https://example.org/')
                  ? 'example'
                  : t.url?.split(':')[0] || 'no URL',
              ),
            ]
          } catch {
            return 'unsupported'
          }
        }),
      )
      console.log(
        'QA profile tabs',
        await panel.evaluate(async () => {
          if (!chrome.tabs?.query) return 'API unavailable'
          try {
            return (await chrome.tabs.query({})).map((t) => [
              t.active,
              t.url?.startsWith('https://example.org/')
                ? 'example'
                : t.url?.split(':')[0] || 'no URL',
            ])
          } catch {
            return 'unsupported'
          }
        }),
      )
      console.log(
        'Layout',
        await panel.evaluate(() => [
          innerWidth,
          innerHeight,
          ...[document.body, document.documentElement].flatMap((e) => [
            e.offsetWidth,
            e.offsetHeight,
            e.scrollWidth,
            e.scrollHeight,
          ]),
        ]),
      )
      const example = browser
        .contexts()
        .flatMap((c) => c.pages())
        .find((p) => p.url() === 'https://example.org/')
      assert.ok(example)
      console.log(
        'Website',
        await example.evaluate(() => ({
          dark: !!document.querySelector('.darkreader'),
          theme: document.documentElement.dataset.darkreaderScheme || null,
        })),
      )
      if (name === 'darkreader' || name === 'ublock')
        console.log(
          'Page status',
          await panel.evaluate(() =>
            document.body.innerText.trim().slice(0, 98),
          ),
        )
      await panel.screenshot({
        path: 'target/ui-qa/' + name + '-popup-0140.png',
        timeout: 8500,
      })
      if (name === 'ublock')
        assert(
          (await panel.locator('body').innerText()).includes('example.org'),
        )
      assert.equal(state.id, id)
      assert(state.chars > 0 || state.items > 0)
      await ui.evaluate(() =>
        document.body.dispatchEvent(
          new PointerEvent('pointerdown', { bubbles: true }),
        ),
      )
      await until(() => panel.isClosed(), 8000)
      await browser.close().catch(() => {})
      browser = null
      await ui.evaluate(() => closeTab(id))
      await until(
        () => ui.evaluate(() => current().library === 'extensions'),
        6000,
      )
      const row = ui
        .locator('.mvCard')
        .filter({ has: ui.locator('[data-mv-pin="' + id + '"]') })
      for (const value of [false, true]) {
        await row.locator('.mvSwitch').click({ timeout: 6000 })
        await busy()
        assert.equal(
          await ui.evaluate(
            (id) => localExtensions.items.find((e) => e.id === id)?.enabled,
            id,
          ),
          value,
        )
      }
      console.log('Pin, popup, disable and re-enable OK', name)
    }
    if (ids.length === 3) {
      await ui.screenshot({ path: 'target/ui-qa/gestione-0140.png' })
      const oldId = ids[0][1]
      const entry = ui
        .locator('.mvCard')
        .filter({ has: ui.locator('[data-mv-pin="' + oldId + '"]') })
      await entry.locator('button').nth(2).click({ timeout: 5000 })
      await ui.getByText('Cerca aggiornamenti', { exact: true }).click()
      await ui.click('#mvAccept')
      await until(() => ui.evaluate(() => !localExtensions.busy), 100000)
      assert.match(
        await ui.evaluate(() => localExtensions.error),
        /già aggiornata/,
      )
      assert(await ui.evaluate(() => localExtensions.items.length === 3))
      console.log('Same version skipped, original installation retained')
    }
    for (const [name, id] of ids) {
      const row = ui
        .locator('.mvCard')
        .filter({ has: ui.locator('[data-mv-pin="' + id + '"]') })
      await row.locator('button').nth(2).click({ timeout: 5000 })
      await ui.getByText('Rimuovi da Aegis…', { exact: true }).click()
      await ui.click('#mvAccept')
      await busy()
      assert.equal(await row.count(), 0)
      assert.equal(await ui.locator('#pins [data-pin="' + id + '"]').count(), 0)
      console.log('Removal OK', name)
    }
  } finally {
    if (browser) await browser.close().catch(() => {})
  }
}
;(async () => {
  const others = process.argv.includes('--others')
  const full = others || process.argv.includes('--package')
  const started = Date.now()
  const child = spawn(
    path.resolve('target/qa/debug/aegis-desktop.exe'),
    [
      '--check-shell',
      '--site=chromewebstore.google.com',
      ...(full ? ['--probe-package'] : []),
    ],
    {
      windowsHide: true,
      env: {
        ...process.env,
        WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=0',
      },
    },
  )
  let browser, ui, popupBrowser
  try {
    const temp = process.env.TEMP
    let folder
    const port = await until(() => {
      const root = fs
        .readdirSync(temp)
        .find(
          (n) =>
            n.startsWith('AegisQA-' + child.pid + '-') &&
            Number(n.split('-').at(-1)) >= started &&
            fs.statSync(path.join(temp, n)).isDirectory(),
        )
      if (!root) return
      folder = path.join(temp, root)
      const info = path.join(temp, root, 'EBWebView', 'DevToolsActivePort')
      try {
        const [port, ws] = fs.readFileSync(info, 'utf8').trim().split(/\r?\n/)
        if (ws?.startsWith('/devtools/browser/')) return Number(port)
      } catch (e) {
        if (!['EBUSY', 'ENOENT', 'EACCES'].includes(e.code)) throw e
      }
    })
    console.log('Isolated profile ready')
    browser = await chromium.connectOverCDP('http://127.0.0.1:' + port, {
      timeout: 10000,
    })
    const pages = () => browser.contexts().flatMap((c) => c.pages())
    ui = await until(() =>
      pages().find((p) => p.url() === 'http://aegis.localhost/'),
    )
    await ui.waitForFunction(
      () =>
        typeof localExtensions !== 'undefined' &&
        typeof current === 'function' &&
        !!current() &&
        document.readyState === 'complete',
      null,
      { timeout: 26000 },
    )
    console.log('Shell ready')
    if (others) {
      await otherPackages(ui, folder, until, delay, chromium)
      return
    }
    const consent = await until(
      () =>
        pages().find((p) =>
          /^https:\/\/(consent\.google\.com|chromewebstore\.google\.com)\//.test(
            p.url(),
          ),
        ),
      16000,
    )
    if (new URL(consent.url()).host === 'consent.google.com') {
      console.log('Rejecting optional cookies for this test session')
      await consent
        .getByRole('button', { name: /^(Rifiuta tutto|Reject all)$/i })
        .first()
        .click({ timeout: 7500 })
    }
    const page = await until(
      () =>
        pages().find(
          (p) =>
            p.url().startsWith('https://chromewebstore.google.com/detail/') &&
            p.url().includes('nngceckbapebfimnlniiiahkandclblb'),
        ),
      20000,
    )
    console.log('Listing loaded')
    const button = page
      .getByRole('button', { name: /^(Aggiungi|Add to|Installa)/i })
      .first()
    await button.waitFor({ state: 'visible', timeout: 15500 })
    await delay(800)
    console.log(
      'Official listing',
      await button.innerText(),
      await button.isEnabled(),
    )
    assert.equal(
      await ui.evaluate(() => webStoreId(current().url) === bitwardenID),
      true,
    )
    assert.equal(await ui.evaluate(() => !!menuActive), false)
    await ui.evaluate(() => savePins([0, 24, 1]))
    await delay(200)
    await button.click({ timeout: 9500 })
    const result = await until(async () => {
      if (await ui.locator('#mvDialog[open]').count())
        return await ui.locator('#mvTitle').textContent()
      const msg = await page.evaluate(
        () =>
          document.body.innerText.match(
            /(?:Errore di download: *|Download failed: *)?Download interrupted/i,
          )?.[0],
      )
      if (msg) return msg
    }, 8500)
    console.log('Aggiungi →', result)
    assert.equal(result, 'Bitwarden per Chrome')
    assert.equal(
      await ui.locator('#mvAccept').textContent(),
      'Scarica e verifica',
    )
    assert(!fs.existsSync(path.join(folder, 'Bitwarden-Chrome-2026.11.1')))
    console.log('Confirmation before download OK')
    if (full) {
      await ui.click('#mvAccept', { timeout: 8000 })
      console.log('Checking official archive')
      await until(async () => {
        const error = await ui.evaluate(() => localExtensions.error)
        if (error) throw Error(error)
        return await ui.locator('#mvDialog[open] #mvPinOnInstall').count()
      }, 95000)
      console.log('Checking permission review')
      assert(
        (await ui.locator('#mvContent').innerText()).includes(
          'Firme verificate',
        ),
      )
      assert(
        (await ui.locator('#mvContent').innerText()).includes(
          'nngceckbapebfimnlniiiahkandclblb',
        ),
      )
      assert.equal(await ui.isChecked('#mvPinOnInstall'), true)
      assert(await ui.evaluate(() => localExtensions.items.length === 0))
      await ui.click('#mvAccept', { timeout: 5000 })
      await until(async () => {
        const error = await ui.evaluate(() => localExtensions.error)
        if (error) throw Error(error)
        return await ui.locator('#pins .packageIcon').count()
      }, 18000)
      assert(
        await ui.evaluate(
          () =>
            pins.length === 3 &&
            pins[0] === 0 &&
            pins[2] === 1 &&
            pins[1] === localExtensions.items.find((e) => e.official).id,
        ),
      )
      console.log('Verified package and migrated pin OK')
      await ui.locator('.tab').first().click({ timeout: 3200 })
      await delay(400)
      await ui.locator('#pins .packageIcon').click({ timeout: 4500 })
      console.log('Clicked pinned shield')
      // Wait for the real extension to finish booting instead of assuming
      // its service worker and the login view start in a fixed time.
      const id = await ui.evaluate(
        () => localExtensions.items.find((e) => e.official).id,
      )
      assert.equal(id, 'nngceckbapebfimnlniiiahkandclblb')
      const endpoint = path.join(
        folder,
        'PagesWithExtensions',
        'EBWebView',
        'DevToolsActivePort',
      )
      const extPort = Number(
        fs.readFileSync(endpoint, 'utf8').trim().split(/\r?\n/)[0],
      )
      assert.ok(extPort > 0 && extPort <= 65535)
      popupBrowser = await chromium.connectOverCDP(
        'http://127.0.0.1:' + extPort,
        { timeout: 10000 },
      )
      const panel = await until(
        () =>
          popupBrowser
            .contexts()
            .flatMap((c) => c.pages())
            .find((p) =>
              p.url().startsWith('chrome-extension://' + id + '/popup/'),
            ),
        12000,
      )
      console.log('Original extension view attached')
      const state = () =>
        panel.evaluate(() => ({
          title: document.title === 'Bitwarden',
          welcome: /Bitwarden/i.test(document.body.innerText),
          login: /Accedi|Log in/i.test(document.body.innerText),
          buttons: document.querySelectorAll('button').length,
          width: innerWidth,
          height: innerHeight,
        }))
      try {
        const skip = panel
          .getByRole('button', { name: /^(Salta|Skip)$/i })
          .first()
        await until(
          async () => (await state()).login || (await skip.isVisible()),
          30000,
        )
        if (await skip.isVisible()) {
          console.log(
            'Original onboarding · skip default password manager in isolated test',
          )
          await panel
            .screenshot({
              path: 'target/ui-qa/bitwarden-first-0140.png',
              timeout: 4500,
            })
            .catch(() => {})
          await skip.click({ timeout: 8000 })
        }
        await until(async () => (await state()).login, 20000)
        const rendered = await state()
        console.log('Welcome screen', rendered)
        assert.equal(rendered.width, 480)
        assert.equal(rendered.height, 600)
        assert.equal(rendered.login, true)
      } finally {
        console.log('Popup still open', !panel.isClosed())
        if (!panel.isClosed()) {
          console.log(await state())
          await panel
            .screenshot({
              path: 'target/ui-qa/bitwarden-panel-0140.png',
              timeout: 4500,
            })
            .catch(() => {})
        }
      }
      console.log(
        'Panel status',
        await ui.evaluate(() => ({
          error: localExtensions.error,
          busy: localExtensions.busy,
          menu: menuActive?.type,
          official: !!localExtensions.items.find((e) => e.official),
          review: $('#mvDialog').open,
        })),
      )
      assert.equal(await ui.evaluate(() => !!menuActive), false)
      const report = path.join(temp, 'AegisQA-' + child.pid + '.json')
      await ui.evaluate(() => send('addonsTestPopup')).catch(() => {})
      await until(
        () =>
          fs.existsSync(report) &&
          fs.statSync(report).mtimeMs >= started &&
          fs.statSync(report).size > 0,
        13000,
      ).catch(async (e) => {
        console.log(
          'After panel check',
          await ui
            .evaluate(() => ({
              error: localExtensions.error,
              busy: localExtensions.busy,
              menu: menuActive?.type,
              review: $('#mvDialog').open,
            }))
            .catch(() => '(ended)'),
        )
        throw e
      })
      const check = JSON.parse(fs.readFileSync(report, 'utf8'))
      console.log(check)
      assert.equal(check.bitwarden?.login, true)
      assert.deepEqual(check.errors, [])
    }
  } finally {
    if (ui) await ui.evaluate(() => send('quit')).catch(() => {})
    if (popupBrowser) await popupBrowser.close().catch(() => {})
    if (browser) await browser.close().catch(() => {})
    if (child.exitCode === null) {
      await delay(400)
      if (child.exitCode === null) child.kill()
    }
  }
})().catch((err) => {
  console.error(err.stack)
  process.exitCode = 1
})
