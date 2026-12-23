// Run the focused regression loop against the same shell used in the full matrix.
module.exports = async (page, record) => {
  const probe = (name, fn) =>
    page
      .evaluate(fn)
      .then(({ actual, expected }) =>
        record(
          'Regressioni',
          name,
          JSON.stringify(actual) === JSON.stringify(expected),
          { actual, expected },
        ),
      )
  await probe('Ctrl+L dal menu restituisce la barra', () => {
    mainMenu()
    document.activeElement.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'l',
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      }),
    )
    const actual = [popup.hidden, document.activeElement === addr]
    dismiss()
    return { actual, expected: [true, true] }
  })
  await probe('Fissa a sinistra e conserva la selezione visibile', () => {
    for (let i = 0; i < 18; i++) add()
    pinTab(current())
    const b = $('.tab.active').getBoundingClientRect(),
      r = tabs.getBoundingClientRect()
    return { actual: b.left >= r.left && b.right <= r.right, expected: true }
  })
  await probe('Caricamento interrompibile al primo indirizzo', () => {
    add()
    go('example.org')
    return {
      actual: [$('#reload').disabled, $('#reload').title],
      expected: [false, 'Interrompi caricamento'],
    }
  })
  await probe('Ctrl+Shift+B non apre i preferiti al posto di Ctrl+B', () => {
    add()
    document.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'B',
        ctrlKey: true,
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    )
    return { actual: current().library || '', expected: '' }
  })
  await probe('La ricerca tra le schede ignora gli spazi esterni', () => {
    add()
    current().title = 'Manuale Aegis'
    searchTabs()
    $('#tabquery').value = '  manuale  '
    $('#tabquery').dispatchEvent(new Event('input'))
    const actual = $('#findRows').querySelectorAll('button').length
    dismiss()
    return { actual, expected: 1 }
  })
  await probe(
    'Errore di navigazione mantiene la pagina delle impostazioni',
    () => {
      library('settings')
      window.alert = () => {}
      go('example.org')
      update(id, 'error', true)
      return {
        actual: [current().library, pane.hidden],
        expected: ['settings', false],
      }
    },
  )
  const extra = await page.evaluate(() => {
    const out = []
    const ck = (label, expected, actual) =>
      out.push([
        'Comandi e preferenze',
        label,
        JSON.stringify(actual) === JSON.stringify(expected),
        { expected, actual },
      ])
    for (const [name, base] of Object.entries({
      Google: 'https://www.google.com/search?q=',
      DuckDuckGo: 'https://duckduckgo.com/?q=',
      Bing: 'https://www.bing.com/search?q=',
    })) {
      for (const field of [q, addr]) {
        add()
        const label = name + ' · ' + field.id + ' · '
        const quick = $('#quickEngine')
        quick.value = name
        quick.dispatchEvent(new Event('change'))
        ck(
          label + 'sincronizzazione del motore',
          [name, name, name],
          [engine, $('#engine').value, read('engine', '')],
        )
        ck(
          label + 'ritorno al campo centrale',
          [true, true],
          [document.activeElement === q, q.placeholder.includes(name)],
        )
        field.value = 'dove andare?'
        field.form.requestSubmit()
        ck(
          label + 'invio della ricerca',
          ['go', id, base + 'dove%20andare%3F'],
          sent.at(-1),
        )
      }
    }
    library('extensions')
    for (const [i, f] of styleFields.entries()) {
      const title = f.id + ' · '
      f.click()
      ck(
        title + 'attivazione',
        [1 << i, String(1 << i), true],
        [read('styles', 0), sent.at(-1)[2], f.checked],
      )
      const setter = Storage.prototype.setItem
      const len = sent.length
      try {
        Storage.prototype.setItem = () => {
          throw new DOMException('Quota', 'QuotaExceededError')
        }
        f.click()
      } finally {
        Storage.prototype.setItem = setter
      }
      ck(
        title + 'scrittura fallita preserva lo stato',
        [true, true, 1 << i],
        [f.checked, len === sent.length, styleMask],
      )
      f.click()
      ck(
        title + 'disattivazione',
        [false, 0, '0'],
        [f.checked, read('styles', null), sent.at(-1)[2]],
      )
    }
    for (const source of [
      'home',
      'settings',
      'recent',
      'saved',
      'closed',
      'extensions',
    ]) {
      if (source === 'home') add()
      else library(source)
      go('example.org')
      const old = id
      $('#reload').click()
      update(old, 'url', 'https://example.org/')
      ck(
        'Stop prima del caricamento · ' + source,
        [source, false, true, '', false],
        [
          current().library || 'home',
          current().loading,
          id !== old,
          current().url,
          $('nav').classList.contains('loading'),
        ],
      )
    }
    for (const [key, shift, index] of [
      ['ArrowUp', false, -1],
      ['ArrowDown', false, 1],
      ['Tab', false, 1],
      ['Tab', true, -1],
      ['ArrowDown', true, 1],
      ['ArrowUp', true, -1],
    ]) {
      add()
      mainMenu()
      const options = [...sheet.querySelectorAll('button:enabled')]
      document.activeElement.dispatchEvent(
        new KeyboardEvent('keydown', {
          key,
          shiftKey: shift,
          bubbles: true,
          cancelable: true,
        }),
      )
      ck(
        'Menu · ' + (shift ? 'Maiusc+' : '') + key,
        options.at(index).title,
        document.activeElement.title,
      )
      dismiss()
    }
    return out
  })
  extra.forEach((row) => record(...row))
}
if (require.main === module) {
  const { chromium, shell } = require('./verify.cjs')
  ;(async () => {
    const b = await chromium.launch({
      executablePath:
        process.env.ProgramFiles + '/Google/Chrome/Application/chrome.exe',
      headless: true,
    })
    try {
      const { page } = await shell(b, 740, 540, 'light', 1)
      await module.exports(page, (g, n, p, d) => {
        console.log(n, p, d)
        if (!p) process.exitCode = 1
      })
    } finally {
      await b.close()
    }
  })()
}
