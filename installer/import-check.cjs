// An isolated Chrome writes its own session on disk. Aegis reads only that test profile.
const { chromium } = require('./verify.cjs')
const fs = require('node:fs'),
  path = require('node:path')
const { execFileSync } = require('node:child_process')
;(async () => {
  const root = fs.mkdtempSync(path.resolve('target/ui-qa/test-source-'))
  const c = await chromium.launchPersistentContext(root, {
    executablePath:
      process.env.ProgramFiles + '/Google/Chrome/Application/chrome.exe',
    headless: true,
  })
  try {
    await c.route('**/*', (r) =>
      r.fulfill({
        contentType: 'text/html',
        body: '<title>Prova di importazione</title>Example',
      }),
    )
    const p = c.pages()[0]
    await p.goto('https://example.org/previous')
    await p.goto('https://example.org/current')
    // Navigating away commits the title. Going back exercises selected history.
    await p.goto('https://example.org/next')
    await p.goBack()
    const b = await c.newPage()
    await b.goto('https://example.org/second')
    await b.bringToFront()
    // On the second tab Chrome can write an empty title until the next navigation.
    await Promise.all(
      [p, b].map((tab) =>
        tab.waitForFunction(() => document.title === 'Prova di importazione'),
      ),
    )
  } finally {
    await c.close()
  }
  const sessions = fs
    .readdirSync(path.join(root, 'Default', 'Sessions'))
    .filter((f) => f.startsWith('Session_'))
  console.log(root, sessions.length)
  if (!sessions.length) throw Error('Profilo senza sessione')
  if (process.argv.includes('--generate')) return
  execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-File',
      'installer/check-shell.ps1',
      '-Release',
      '-ImportCheck',
    ],
    {
      stdio: 'inherit',
      windowsHide: true,
      env: { ...process.env, AEGIS_FIXTURE_DIR: root },
    },
  )
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
