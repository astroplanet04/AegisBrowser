// Test the shipped CSS, not downloaded browser extensions. Native installation
// and actual injection are verified separately by the WebView2 online check.
const fs = require('node:fs')
module.exports = async (page, record) => {
  const names = ['links', 'reading', 'motion', 'focus']
  const css = names
    .map((name) =>
      fs.readFileSync(
        'crates/aegis-desktop/src/styles/' + name + '.css',
        'utf8',
      ),
    )
    .join('\n')
  await page.click('#more')
  await page.click('#sheet [title="Estensioni"]')
  await page.click('#style-links')
  await page.click('#style-reading')
  await page.screenshot({ path: 'target/ui-qa/extensions.png', scale: 'css' })
  await page.reload()
  await page.waitForFunction(() => window.sent.some((m) => m[0] === 'styles'))
  const state = await page.evaluate(() => [
    styleMask,
    sent.find((m) => m[0] === 'styles')[2],
    styleFields.map((f) => f.checked),
  ])
  if (
    JSON.stringify(state) !==
    JSON.stringify([3, '3', [true, true, ...Array(14).fill(false)]])
  )
    throw Error('Persistenza estensioni')
  const results = await page.evaluate(
    ({ css, names }) => {
      library('extensions')
      const cases = []
      const tagPairs = [
        ['article', 'p'],
        ['main', 'li'],
        ['article', 'li'],
        ['section', 'blockquote'],
        ['aside', 'p'],
        ['footer', 'p'],
        ['div', 'p'],
        ['main', 'blockquote'],
      ]
      const frame = document.createElement('iframe')
      frame.style.cssText =
        'position:fixed;left:0;top:0;width:400px;height:340px'
      document.body.append(frame)
      const doc = frame.contentDocument
      for (const [wrapper, tag] of tagPairs)
        for (const scheme of ['light', 'dark']) {
          doc.head.innerHTML =
            '<style>body{font:16px/1.2 sans-serif;color-scheme:' +
            scheme +
            '}a{text-decoration:none}input:focus{outline:none}#motion{transition-duration:2s;animation-duration:1s}</style>'
          const style = doc.createElement('style')
          style.textContent = css
          doc.head.append(style)
          doc.body.innerHTML =
            '<' +
            wrapper +
            '><' +
            tag +
            ' id="sample">Testo di lettura <a href="#link">Apri</a></' +
            tag +
            '></' +
            wrapper +
            '><div id="motion">Movimento</div><input aria-label="Test">'
          const styleOf = (s) =>
            frame.contentWindow.getComputedStyle(doc.querySelector(s))
          for (let mask = 0; mask < 16; mask++) {
            for (let i = 0; i < 4; i++)
              if (styleFields[i].checked !== !!(mask & (1 << i)))
                styleFields[i].click()
            const ipc = sent.filter((m) => m[0] === 'styles').at(-1)
            if (+ipc[2] !== mask || read('styles', 0) !== mask)
              throw Error('IPC o salvataggio errato per ' + mask)
            names.forEach((name, i) =>
              doc.documentElement.toggleAttribute(
                'data-aegis-' + name,
                !!(+ipc[2] & (1 << i)),
              ),
            )
            doc.querySelector('input').focus()
            const actual = [
              styleOf('a').textDecorationLine === 'underline',
              Math.abs(parseFloat(styleOf('#sample').lineHeight) - 28.8) < 0.1,
              parseFloat(styleOf('#motion').transitionDuration) < 0.001 &&
                parseFloat(styleOf('#motion').animationDuration) < 0.001,
              styleOf('input').outlineWidth === '3px' &&
                styleOf('input').outlineStyle === 'solid',
            ]
            for (let i = 0; i < 4; i++) {
              const expected = !!(mask & (1 << i))
              cases.push([
                'Stili delle estensioni',
                wrapper +
                  ' / ' +
                  tag +
                  ' · ' +
                  scheme +
                  ' · ' +
                  mask.toString(2).padStart(4, '0') +
                  ' · ' +
                  names[i],
                actual[i] === expected,
                { expected, actual: actual[i] },
              ])
            }
          }
        }
      frame.remove()
      $('#resetStyles').click()
      if (
        styleFields.some((f) => f.checked) ||
        styleMask ||
        read('styles', -1) !== 0
      )
        throw Error('Reset estensioni')
      return cases
    },
    { names, css },
  )
  results.forEach((r) => record(...r))
}
