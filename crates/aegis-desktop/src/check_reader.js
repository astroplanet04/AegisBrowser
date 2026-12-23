;(() => {
  const errors = []
  let checks = 0
  function verify(value, name) {
    checks++
    if (!value) errors.push(name)
  }
  try {
    library('settings')
    $('#readSettings').click()
    verify(
      current().library === 'reader' && !$('#readerSettings').hidden,
      'Accesso dalle impostazioni',
    )
    const preview = $('#readSample').shadowRoot.querySelector('p')
    verify(getComputedStyle(preview).fontSize === '18px', 'Anteprima')
    $('#readSize').selectedIndex = 3
    $('#readSize').onchange()
    verify(
      getComputedStyle(preview).fontSize === '22px' &&
        read('reader', {}).values[1] === 3,
      'Modifica',
    )
    $('#readAuto').click()
    verify(read('reader', {}).auto === true, 'Attivazione automatica')
    $('#readReset').click()
    verify(
      getComputedStyle(preview).fontSize === '18px' && $('#readAuto').checked,
      'Ripristino preferenze',
    )
    $('#readAuto').click()
    const article = document.createElement('article')
    article.innerHTML =
      '<p>Il testo <strong>rimane</strong> <a href="#x">leggibile</a>.</p><pre><code>Codice</code></pre><div contenteditable="true"><p>Nota</p></div><input value="123">'
    document.body.append(article)
    const p = article.querySelector('p'),
      note = article.querySelector('div p'),
      link = article.querySelector('a')
    const original = article.innerHTML,
      before = getComputedStyle(p).fontSize,
      editorSize = getComputedStyle(note).fontSize
    const sheets = document.adoptedStyleSheets.length
    verify(__APPLY__, 'Stile aggiunto')
    const css = getComputedStyle(p)
    verify(
      css.fontSize === '22px' && css.lineHeight === '44px',
      'Dimensione e interlinea',
    )
    verify(
      css.backgroundColor === 'rgb(255, 248, 231)' &&
        css.fontFamily.includes('Verdana'),
      'Sfondo e carattere',
    )
    verify(
      !!parseFloat(css.letterSpacing) && !!parseFloat(css.wordSpacing),
      'Spaziatura',
    )
    verify(
      note.textContent === 'Nota' &&
        getComputedStyle(note).fontSize === editorSize,
      'Editor invariato',
    )
    verify(
      link === article.querySelector('a') &&
        getComputedStyle(link).textDecorationLine === 'underline' &&
        article.innerHTML === original,
      'Nodi e testo invariati',
    )
    const later = document.createElement('p')
    later.textContent = 'Altro testo'
    article.append(later)
    verify(getComputedStyle(later).fontSize === '22px', 'Paragrafo dinamico')
    verify(__RESET__, 'Rimozione stile')
    verify(
      document.adoptedStyleSheets.length === sheets &&
        getComputedStyle(p).fontSize === before,
      'Stile ripristinato',
    )
  } catch (e) {
    errors.push(String(e))
  }
  return { checks, errors }
})()
