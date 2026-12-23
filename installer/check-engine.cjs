const { chromium } = require('./verify.cjs')
const fs = require('node:fs')
;(async () => {
  const b = await chromium.launch({
    executablePath:
      process.env.ProgramFiles + '/Google/Chrome/Application/chrome.exe',
    headless: true,
  })
  try {
    const p = await b.newPage()
    p.on('console', (m) => console.log(m.text().slice(0, 200)))
    p.on('pageerror', (e) => console.log(e.message))
    await p.route('**/*', (r) => {
      const name = new URL(r.request().url()).pathname
      if (name === '/')
        return r.fulfill({
          contentType: 'text/html',
          headers: {
            'Content-Security-Policy':
              "default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:; worker-src blob:; connect-src 'self' blob:",
          },
          body:
            // Il motore legge solo l'opzione del risparmio memoria.
            '<script>const $ = () => ({ checked: true })</script><script>' +
            fs.readFileSync(
              'crates/aegis-desktop/src/local_engine.js',
              'utf8',
            ) +
            '</script>',
        })
      return r.fulfill({ path: 'crates/aegis-desktop' + name })
    })
    await p.goto('https://aegis.test/')
    const result = await p.evaluate(
      async () =>
        await localEngine().translate([
          'Hello world!',
          'This is a book.',
          'Welcome to the library. You can borrow books here.',
          'More information',
        ]),
    )
    console.log(result)
    if (
      !/mondo/i.test(result[0]) ||
      !/libro/i.test(result[1]) ||
      !/biblioteca/i.test(result[2])
    )
      throw Error('Wrong language')
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
