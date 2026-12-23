const popup = $('#popup'),
  sheet = $('#sheet')
let menuActive = null,
  menuSerial = 0
function dismiss() {
  if (!menuActive) return
  let old = menuActive
  menuActive = null
  popup.hidden = true
  $('#addons').setAttribute('aria-expanded', 'false')
  if (old.external) send('hidePanel', String(old.token))
  else old.focus?.focus({ preventScroll: true })
}
function panelResult(token, index, input) {
  if (menuActive?.token !== token) return
  const fn = menuActive.actions[index]
  if (menuActive.type === 'addons' && menuActive.keep?.includes(index) && fn) {
    fn()
    const state = addonState()
    if (menuActive.external) send('panelSync', JSON.stringify({ token, state }))
    else sheet.syncAddons(state)
    return
  }
  dismiss()
  if (fn) fn(input)
}
function panel(type, point) {
  const items = [],
    actions = []
  const push = (fn) => actions.push(fn) - 1
  function item(icon, text, fn, disabled = false, hint = '') {
    items.push({ icon, text, id: push(fn), disabled, hint })
  }
  function line() {
    items.push({ type: 'line' })
  }
  function zoom(p) {
    const value = Math.round((p.zoom || 1) * 100)
    const ids = [-10, 0, 10].map((delta) =>
      push(() => {
        p.zoom =
          (delta ? Math.max(50, Math.min(300, value + delta)) : 100) / 100
        send('zoom', String(p.zoom))
        snapshot()
      }),
    )
    items.push({ type: 'zoom', ids, value, disabled: !p.url })
  }
  function show() {
    if (menuActive) {
      let again = menuActive.type === type
      dismiss()
      if (again && type !== 'tab') return
    }
    const token = ++menuSerial,
      external = !!(current().url || current().loading)
    menuActive = {
      token,
      type,
      actions,
      external,
      focus: document.activeElement,
    }
    $('#addons').setAttribute('aria-expanded', String(type === 'addons'))
    const width =
      type === 'search'
        ? 390
        : type === 'addons' || type === 'languages' || type === 'utility'
          ? 328
          : 298
    const left = Math.round(
      Math.max(
        5,
        Math.min(
          innerWidth - width - 5,
          point?.x ?? (type === 'search' ? 7 : innerWidth - width - 8),
        ),
      ),
    )
    const top = point?.y ?? (type === 'search' ? 40 : 83)
    const height =
      type === 'addons'
        ? 441
        : type === 'languages' || type === 'utility'
          ? point.height
          : type === 'search'
            ? Math.min(426, 65 + 50 * items.length)
            : items.reduce(
                (n, r) =>
                  n +
                  (r.type === 'line'
                    ? 11
                    : r.type === 'zoom'
                      ? 36
                      : type === 'main'
                        ? 28
                        : 31),
                14,
              )
    const data = {
      token,
      items,
      type,
      left,
      top,
      width,
      height,
      dark: document.body.classList.contains('dark'),
      extra: point?.extra,
      keep:
        type === 'addons'
          ? items.flatMap((r) =>
              Number.isInteger(r.pin)
                ? r.action
                  ? [r.pin]
                  : [r.id, r.pin]
                : [],
            )
          : [],
    }
    menuActive.keep = data.keep
    if (external) {
      send('panel', JSON.stringify(data))
      return
    }
    sheet.style.cssText =
      'left:' +
      left +
      'px;top:' +
      top +
      'px;width:' +
      width +
      'px;max-height:calc(100vh - ' +
      (top + 8) +
      'px)'
    popup.hidden = false
    renderPanel(sheet, data, (index) => panelResult(token, index))
  }
  return { items, push, item, line, zoom, show }
}
function mainMenu() {
  let p = current()
  const m = panel('main')
  m.item('plus', 'Nuova scheda', () => add(), false, 'Ctrl+T')
  m.item('windows', 'Nuova finestra', () => openWindow(), false, 'Ctrl+N')
  m.item(
    'hide',
    'Finestra privata',
    () => openWindow('', true),
    false,
    'Ctrl+Shift+N',
  )
  m.item('history', 'Cronologia', () => library('recent'), false, 'Ctrl+H')
  m.item('star', 'Preferiti', () => library('saved'), false, 'Ctrl+B')
  m.zoom(p)
  if (p.url && shield.on) m.item('hide', shieldLabel(), toggleSiteShield)
  m.item('print', 'Stampa…', () => send('print'), !p.url)
  m.line()
  m.item('book', 'Download', () => library('downloads'), false, 'Ctrl+J')
  m.item('extensions', 'Estensioni', () => library('extensions'))
  m.item('settings', 'Impostazioni', () => library('settings'))
  m.item('exit', 'Esci', () => send('quit'))
  m.show()
}
function tabMenu(e, p) {
  e.preventDefault()
  const m = panel('tab', { x: e.clientX, y: 38 })
  const url = tabUrl(p)
  m.item('plus', 'Nuova scheda a destra', () => add('', p.id))
  m.item(
    'reload',
    'Ricarica',
    () => post('refresh', p.id),
    !p.url || !!p.sleeping,
  )
  m.item('copy', 'Duplica', () => add(url, p.id), !url)
  m.item(
    'windows',
    'Sposta in una nuova finestra',
    () => {
      openWindow(url)
      closeTab(p.id)
    },
    !url || p.pin,
  )
  if (p.paused && p !== current() && !p.pin && !p.job)
    m.item('minus', 'Libera memoria…', () => releaseTab(p))
  m.item('pin', p.pin ? 'Sblocca scheda' : 'Fissa scheda', () => pinTab(p))
  studio.tabItems(m, p)
  m.line()
  m.item('close', 'Chiudi scheda', () => closeTab(p.id))
  m.item(
    'tab',
    'Chiudi altre schede',
    () => closeGroup((x) => x !== p),
    !pages.some((x) => x !== p && !x.pin),
  )
  m.item(
    'right',
    'Chiudi schede a destra',
    () => closeGroup((x) => pages.indexOf(x) > pages.indexOf(p)),
    !pages.slice(pages.indexOf(p) + 1).some((x) => !x.pin),
  )
  m.show()
}
function searchTabs() {
  const m = panel('search')
  for (const p of pages)
    m.items.push({
      text: tabTitle(p),
      url: tabUrl(p),
      icon: p.library ? 'book' : p.url ? 'globe' : 'logo',
      selected: p.id === id,
      id: m.push(() => select(p.id)),
    })
  m.show()
}
popup.onmousedown = (e) => {
  if (e.target === popup) dismiss()
}
window.addEventListener('resize', () => {
  if (menuActive && !menuActive.external) dismiss()
})
