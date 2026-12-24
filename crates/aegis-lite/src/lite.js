// Adattamenti per Linux e macOS: si nasconde ciò che il motore WebKit non ha.
;(() => {
  document.body.classList.add('lite', 'os-__OS__')
  const hidden = ['Estensioni']
  const original = panel
  panel = (...args) => {
    const menu = original(...args)
    const item = menu.item
    menu.item = (icon, text, ...rest) => {
      if (!hidden.includes(text)) item(icon, text, ...rest)
    }
    return menu
  }
  // Su macOS le scorciatoie usano il tasto Comando.
  if ('__OS__' === 'macos')
    document.addEventListener('keydown', (e) => {
      if (!e.metaKey || e.altKey || e.isComposing) return
      if (shortcut(e.key.toLowerCase(), e.shiftKey)) e.preventDefault()
    })
})()
