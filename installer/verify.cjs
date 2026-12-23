// Isolated Chromium DOM. No traffic goes to the test domains.
const fs = require('node:fs'),
  path = require('node:path')
const { chromium } = require('../target/ui-qa/node_modules/playwright-core')
const src = 'crates/aegis-desktop/src',
  output = 'target/ui-qa'
const read = (n) => fs.readFileSync(path.join(src, n), 'utf8')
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
const results = []
function record(group, name, passed, detail) {
  const id = String(results.length + 1).padStart(3, '0')
  results.push({
    id,
    group,
    name,
    passed: !!passed,
    detail: JSON.stringify(detail ?? passed),
  })
}
async function shell(browser, width, height, colorScheme, deviceScaleFactor) {
  const page = await browser.newPage({
    viewport: { width, height },
    colorScheme,
    deviceScaleFactor,
    locale: 'it-IT',
  })
  const faults = []
  page.on('pageerror', (e) => faults.push(e.message))
  page.setDefaultTimeout(5000)
  await page.route('**/*', (r) =>
    r.request().url() === 'https://aegis.test/'
      ? r.fulfill({ contentType: 'text/html', body: html })
      : r.abort(),
  )
  await page.addInitScript(() => {
    window.sent = []
    window.ipc = { postMessage: (s) => window.sent.push(JSON.parse(s)) }
  })
  await page.goto('https://aegis.test/')
  await page.locator('.tab.active').waitFor()
  return { page, faults }
}
async function main() {
  const browser = await chromium.launch({
    executablePath: path.join(
      process.env.ProgramFiles,
      'Google/Chrome/Application/chrome.exe',
    ),
    headless: true,
    args: ['--disable-background-networking', '--no-first-run'],
  })
  try {
    for (const [w, h, dpr] of [
      [640, 460, 1],
      [740, 540, 1.25],
      [900, 620, 1.5],
      [1240, 820, 1],
      [1536, 816, 1.25],
      [1920, 1080, 2],
    ])
      for (const theme of ['light', 'dark']) {
        const { page, faults } = await shell(browser, w, h, theme, dpr)
        try {
          const context =
            w +
            '×' +
            h +
            ' / ' +
            (theme === 'dark' ? 'scuro' : 'chiaro') +
            ' / ' +
            dpr * 100 +
            '%'
          const ck = (name, ok, detail) =>
            record('Interfaccia', context + ' · ' + name, ok, detail)
          await require('./matrix.cjs')(page, ck, faults, w, h, theme, dpr)
        } finally {
          await page.close()
        }
      }
    console.log(results.length, 'layout')
    if (process.argv.includes('--layout')) return
    for (const file of ['addresses', 'behavior']) {
      const { page, faults } = await shell(browser, 1100, 705, 'light', 1)
      const checks = await page.evaluate(require('./' + file + '.cjs'))
      for (const row of checks) record(...row)
      if (faults.length) throw Error(faults.join(' / '))
      console.log(file, checks.length)
      await page.close()
    }
  } finally {
    await browser.close()
  }
}
module.exports = { shell, chromium }
if (require.main === module)
  main()
    .then(() => {
      const bad = results.filter((r) => !r.passed)
      const expected = process.argv.includes('--layout') ? 240 : 600
      const unique = new Set(results.map((r) => r.group + ' / ' + r.name))
      const report = JSON.stringify(results, null, 2)
      fs.writeFileSync(
        output + '/' + (expected === 600 ? 'audit' : 'matrix') + '.json',
        report,
      )
      console.log(
        { count: results.length, unique: unique.size, failed: bad.length },
        bad.slice(0, 8),
      )
      if (unique.size !== expected || bad.length || results.length !== expected)
        process.exitCode = 1
    })
    .catch((e) => {
      console.error(e)
      process.exitCode = 1
    })
