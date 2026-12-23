// Run from the repository root with playwright-core installed under target/ui-qa.
const fs = require('node:fs'),
  path = require('node:path')
const { chromium } = require('../target/ui-qa/node_modules/playwright-core')
const checkRecovery = require('./recovery.cjs')
const read = (file) =>
  fs.readFileSync(path.join('crates/aegis-desktop/src', file), 'utf8')
let html = read('shell.html').replace(
  '__STYLE__',
  () => read('browser.css') + read('panel.css') + read('studio.css'),
)
html = html.replace('__READER_STYLE__', () =>
  read('reader_style.js').replace(
    '__READFONT__',
    fs
      .readFileSync('crates/aegis-desktop/lang/OpenDyslexic-Regular.woff2')
      .toString('base64'),
  ),
)
for (let f of [
  'icons',
  'panel',
  'scene',
  'library',
  'tabs',
  'menu',
  'session',
  'transfer',
  'engine',
  'tools',
  'actions',
  'addons',
  'extras',
  'studio',
  'reader',
  'app',
])
  html = html.replace('__' + f.toUpperCase() + '__', () =>
    read((f === 'engine' ? 'local_engine' : f) + '.js').replace('__MODE__', ''),
  )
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
    const sizes = [
      [1240, 820],
      [640, 460],
      [1536, 816],
      [900, 630],
    ]
    for (let [width, height] of sizes) {
      const page = await browser.newPage({
        viewport: { width, height },
        colorScheme: 'light',
      })
      let errors = []
      page.on('pageerror', (e) => {
        errors.push(e.message)
        console.error(e.message)
      })
      await page.route('**/*', (route) =>
        route.request().url() === 'https://aegis.test/'
          ? route.fulfill({ contentType: 'text/html', body: html })
          : route.abort(),
      )
      await page.addInitScript(() => {
        window.messages = []
        window.ipc = {
          postMessage: (s) => {
            window.lastIPC = s
            window.messages.push(JSON.parse(s))
          },
        }
      })
      await page.goto('https://aegis.test/')
      page.setDefaultTimeout(2200)
      const shot = async (n) => {
        await page.screenshot({
          path: 'target/ui-qa/' + width + '-' + n + '.png',
        })
      }
      await page.locator('.tab.active').waitFor()
      await shot('home')
      const before = await page.locator('#search').boundingBox()
      await page.click('#more')
      const after = await page.locator('#search').boundingBox(),
        box = await page.locator('#sheet').boundingBox()
      if (
        before.y !== after.y ||
        box.width > 310 ||
        box.x + box.width > width ||
        box.y + box.height > height ||
        box.x < width - 320
      )
        throw Error('Menu is out of bounds')
      await shot('menu')
      await page
        .getByText('Impostazioni', { exact: true })
        .filter({ visible: true })
        .first()
        .click()
      await page.locator('#theme').selectOption('dark')
      await shot('settings')
      await page.click('#newTab')
      await shot('dark')
      await page.click('#tabSearch')
      await page.fill('#tabquery', 'impost')
      await page.keyboard.press('Enter')
      await page.locator('#theme').waitFor()
      await page.click('#newTab')
      await page.locator('.tab.active').click({ button: 'right' })
      await page.getByText('Fissa scheda', { exact: true }).click()
      await page.locator('.tab.pinned').waitFor()
      await page.click('#links .shortcut:last-child button')
      await page.fill('#editName', 'Esempio')
      await page.fill('#editUrl', 'example.org')
      await page.click('#editor .primary')
      await page.getByText('Esempio', { exact: true }).waitFor()
      await page.reload()
      await page.getByText('Esempio', { exact: true }).waitFor()
      await page.locator('body.dark').waitFor()
      await page.fill('#addr', 'esempio')
      if (
        !(await page
          .locator('#suggestions option[value="https://example.org/"]')
          .count())
      )
        throw Error('Suggestions missing')
      await page.evaluate(() => {
        localStorage.setItem('aegis.restoreFlag', 'true')
        localStorage.setItem(
          'aegis.session',
          JSON.stringify({
            active: -1,
            items: [
              {
                title: 'Pagina salvata',
                url: 'https://example.org/',
                pin: true,
              },
            ],
          }),
        )
      })
      await page.reload()
      await page.locator('.tab.pinned').waitFor()
      if (
        !(await page.evaluate(
          () => pages[0].sleeping && pages[0].pin && start.hidden === false,
        ))
      )
        throw Error('Lazy session')
      await page.click('#customize')
      await page.uncheck('#restoreFlag')
      if (await page.evaluate(() => localStorage.getItem('aegis.session')))
        throw Error('Session not cleared')
      await checkRecovery(page, shot)
      if (errors.length) throw Error(errors.join(','))
      console.log(width, height, 'OK', box)
      await page.close()
    }
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
