const fs = require('node:fs'),
  path = require('node:path')
const { chromium, shell } = require('./verify.cjs')
const output = 'target/ui-qa'
const results = []
function record(group, name, passed, detail) {
  results.push({
    group,
    name,
    passed: !!passed,
    detail: JSON.stringify(detail ?? passed),
  })
}
async function run() {
  const browser = await chromium.launch({
    executablePath: path.join(
      process.env.ProgramFiles,
      'Google/Chrome/Application/chrome.exe',
    ),
    headless: true,
    args: ['--disable-background-networking', '--no-first-run'],
  })
  const partial = process.argv.slice(2)
  try {
    for (const suite of [
      'routes',
      'sessions',
      'keyboard',
      'closed',
      'suggest',
      'regressions',
      'extensions',
      'screens',
    ]) {
      if (partial.length && !partial.includes(suite)) continue
      const { page, faults } = await shell(browser, 1000, 700, 'light', 1)
      const count = results.length
      try {
        if (['extensions', 'screens', 'regressions'].includes(suite))
          await require('./' + suite + '.cjs')(page, record)
        else {
          const batch = await page.evaluate(
            require(suite === 'routes' ? './routes.cjs' : './models.cjs'),
            suite,
          )
          for (const x of batch) record(...x)
        }
        if (faults.length) throw Error(suite + ' / ' + faults.join(' / '))
        const failures = results.slice(count).filter((r) => !r.passed)
        console.log(
          suite,
          results.length - count,
          failures.length,
          'errori',
          failures.slice(0, 1),
        )
      } finally {
        await page.close()
      }
    }
  } finally {
    await browser.close()
  }
  if (!partial.length) {
    const baseline = JSON.parse(fs.readFileSync(output + '/audit.json', 'utf8'))
    if (baseline.length !== 600) throw Error('Missing baseline')
    results.unshift(...baseline)
  }
  results.forEach((v, i) => (v.id = String(i + 1).padStart(5, '0')))
  const unique = new Set(results.map((r) => r.group + ' / ' + r.name))
  const bad = results.filter((r) => !r.passed)
  console.log({
    total: results.length,
    unique: unique.size,
    errors: bad.length,
  })
  const dest = partial.length ? 'partial-' + partial.join('-') : 'full'
  fs.writeFileSync(output + '/' + dest + '.json', JSON.stringify(results))
  if (
    unique.size !== results.length ||
    bad.length ||
    (!partial.length && results.length !== 11008)
  )
    process.exitCode = 1
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
