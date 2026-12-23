;(() => {
  let checks = 0,
    errors = []
  function check(v, label) {
    if (!v) throw Error(label)
    checks++
  }
  try {
    check(!document.querySelector('#desk,#commands'), 'no palette')
    check(
      normalizeAddress('http://example.org') === 'https://example.org/',
      'upgrade',
    )
    check(!normalizeAddress('https://user:pass@example.org'), 'credentials')
    check(!normalizeAddress('https://@example.org'), 'empty user')
    check(!normalizeAddress('https://exa mple.org'), 'space in host')
    check(!normalizeAddress('https://exa%20mple.org'), 'escaped space in host')
    check(!normalizeAddress('file:///test'), 'local')
    check(!normalizeAddress('javascript:alert(1)'), 'script')
    check(normalizeAddress('a b').endsWith('a%20b'), 'query')
    check(normalizeAddress('example.org') === 'https://example.org/', 'domain')
    check(!read('session', null), 'default session off')
    addr.value = 'wiki'
    suggest(addr)
    check(
      $('#suggestions option')?.value === 'https://it.wikipedia.org/',
      'local results',
    )
    addr.value = ''
    suggest(addr)
    let a = id
    add()
    let b = id
    add()
    let c = id
    add()
    let d = id
    select(b)
    closeTab(b)
    check(id === c, 'neighbor')
    reorder(a, d)
    check(pages.at(-1).id === a, 'drag')
    pinTab(current())
    check(pages[0].id === c, 'pin')
    reorder(c, a)
    check(pages[0].id === c, 'pin stays')
    pinTab(current())
    update(c, 'title', '<b>Prova</b>')
    searchTabs()
    $('#tabquery').value = 'prova'
    $('#tabquery').dispatchEvent(new Event('input'))
    check(
      $('#findRows').childElementCount === 1 && !$('#findRows b'),
      'filter text',
    )
    select(c)
    check(popup.hidden, 'switch')
    current().loading = true
    showState()
    check(start.hidden, 'loading')
    update(c, 'url', 'https://example.org/')
    update(c, 'visited', true)
    check(
      getComputedStyle(start).display === 'none' && !current().loading,
      'overlap',
    )
    check(recent.length === 1, 'history')
    $('#restoreFlag').checked = true
    toggleRestore()
    check(
      read('session', {}).items[0].url === 'https://example.org/',
      'save tabs',
    )
    $('#restoreFlag').checked = false
    toggleRestore()
    check(!read('session', null), 'erase tabs')
    favorite()
    check(read('saved', []).length === 1, 'favorite write')
    favorite()
    check(read('saved', []).length === 0, 'favorite remove')
    library('recent')
    check(
      !pane.hidden &&
        $('#results small').textContent === 'https://example.org/',
      'library',
    )
    closeTab(c)
    check(closed.at(-1)?.url === 'https://example.org/', 'closed')
    $('#dismissed').click()
    check(
      $('#closedCount').textContent === '1' && !$('#recoveryHint').hidden,
      'closed history',
    )
    check($('#results small')?.textContent === closed[0].url, 'closed URL')
    check(!$('#results b'), 'closed titles are text')
    $('#filter').value = 'nessuna'
    $('#filter').dispatchEvent(new Event('input'))
    check(!$('#results .row'), 'closed filter')
    $('#visits').click()
    check(!$('#filter').value && $('#recoveryHint').hidden, 'visited history')
    check(
      normalizeAddress('site:example.org prova') ===
        engines[engine] + 'site%3Aexample.org%20prova',
      'operator',
    )
    check(
      normalizeAddress('example.org:8443#info') ===
        'https://example.org:8443/#info',
      'port',
    )
    select(a)
    const pos = $('#search').getBoundingClientRect()
    $('#more').focus()
    mainMenu()
    check(!popup.hidden && sheet.textContent.includes('Preferiti'), 'menu')
    const size = sheet.getBoundingClientRect()
    check(getComputedStyle(popup).position === 'fixed', 'fixed overlay')
    check(size.width === 298 && size.right === innerWidth - 8, 'anchor')
    check(size.bottom <= innerHeight && size.top >= 80, 'menu bounds')
    check(sheet.scrollHeight <= sheet.clientHeight + 1, 'no clipped menu')
    check($('#search').getBoundingClientRect().y === pos.y, 'no layout shift')
    check($('#sheet .zoomRow').getBoundingClientRect().height <= 38, 'zoom row')
    document.activeElement.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      }),
    )
    check(document.activeElement === $('#more'), 'restore menu focus')
    check(popup.hidden, 'dismiss')
    library('settings')
    check(!$('#settings').hidden && $('#results').hidden, 'settings')
    tabMenu(
      new MouseEvent('contextmenu', { clientX: innerWidth - 3 }),
      current(),
    )
    check(sheet.textContent.includes('Fissa scheda'), 'tab menu')
    check(sheet.getBoundingClientRect().right <= innerWidth, 'right edge')
    dismiss()
    add()
    check(links.childElementCount === 6, 'home shortcuts')
    q.value = 'ricerca in corso'
    const draftId = id
    add()
    check(!q.value, 'separate drafts')
    closeTab(id)
    check(
      current().id === draftId && q.value === 'ricerca in corso',
      'restore draft',
    )
    q.value = ''
    $('#links .shortcut:last-child button').click()
    $('#editName').value = 'Esempio'
    $('#editUrl').value = 'example.org'
    $('#editForm').requestSubmit()
    check(read('shortcuts', []).length === 6, 'shortcut persisted')
    check(links.lastChild.textContent.includes('Esempio'), 'shortcut rendered')
    $('#theme').value = 'dark'
    $('#theme').dispatchEvent(new Event('change'))
    check(document.body.classList.contains('dark'), 'theme')
    $('#wall').value = 'plain'
    syncPrefs()
    check(getComputedStyle(canvas).display === 'none', 'wallpaper off')
    mainMenu()
    sheet.querySelector('[title="Estensioni"]').click()
    check(
      current().library === 'extensions' && !$('#extensions').hidden,
      'extensions menu',
    )
    check(!styleMask && styleFields.length === 16, 'styles off')
    for (const [i, f] of styleFields.entries()) {
      f.click()
      check(
        f.checked && read('styles', 0) === (1 << (i + 1)) - 1,
        'enable ' + f.id,
      )
    }
    $('#resetStyles').click()
    check(!styleMask && styleFields.every((f) => !f.checked), 'disable all')
    add()
    $('#quickEngine').value = 'Bing'
    $('#quickEngine').dispatchEvent(new Event('change'))
    check(
      engine === 'Bing' && $('#engine').value === engine,
      'quick search engine',
    )
    check(
      q.placeholder.includes('Bing') && document.activeElement === q,
      'new tab search target',
    )
    $('#more').click()
    document.activeElement.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'l',
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      }),
    )
    check(
      popup.hidden && document.activeElement === addr,
      'address keyboard focus',
    )
    $('#addons').click()
    check(sheet.querySelectorAll('.addonRow').length === 25, 'menu estensioni')
    sheet.querySelector('.addonRow button:last-child').click()
    check(
      !popup.hidden && read('pins', [])[0] === 0 && styleMask === 0,
      'pin indipendente',
    )
    dismiss()
    $('#pins button').click()
    check(
      styleMask === 1 &&
        $('#pins button').getAttribute('aria-pressed') === 'true',
      'icona fissata',
    )
    $('#pins button').click()
    togglePin(0)
    check(!styleMask && $('#pins').hidden, 'stacca')
  } catch (e) {
    errors.push(['shell', String(e)])
  }
  send('report', JSON.stringify({ checks, errors }))
})()
