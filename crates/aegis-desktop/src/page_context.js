// A page can only request a menu. The host pulls coordinates from a trusted event.
;(() => {
  // Escape also works in a full-screen embedded video document.
  window.addEventListener(
    'keydown',
    (event) => {
      if (
        event.isTrusted &&
        event.key === 'Escape' &&
        document.fullscreenElement
      )
        document.exitFullscreen().catch(() => {})
    },
    true,
  )
  if (window !== window.top) return
  // The Web Store changes listings with same-document navigation.
  if (location.origin === 'https://chromewebstore.google.com') {
    // The Web Store's native installer is not available in WebView2.
    // Ask the trusted toolbar for a review. A click never grants permissions.
    window.addEventListener(
      'click',
      (event) => {
        if (
          !event.isTrusted ||
          event.button !== 0 ||
          !window.ipc ||
          !/^\/detail\/(?:[^/]+\/)?[a-p]{32}\/?$/.test(location.pathname)
        )
          return
        const button = event
          .composedPath()
          .find(
            (node) =>
              node instanceof Element && node.matches('button,[role="button"]'),
          )
        if (!button || button.matches(':disabled,[aria-disabled="true"]'))
          return
        const label =
          /^(?:aggiungi(?: a (?:google chrome|chrome|microsoft edge|edge))?|installa(?: estensione)?|add to (?:google chrome|chrome|microsoft edge|edge)|install(?: extension)?|ajouter à chrome|zu chrome hinzufügen|añadir a chrome|adicionar ao chrome)$/i
        if (
          ![button.innerText, button.getAttribute('aria-label')].some(
            (s) => s && label.test(s.trim().replace(/\s+/g, ' ')),
          )
        )
          return
        event.preventDefault()
        event.stopImmediatePropagation()
        window.ipc.postMessage('storeOffer')
      },
      true,
    )
    let timer
    const notify = () => {
      clearTimeout(timer)
      timer = setTimeout(() => window.ipc?.postMessage('storeChanged'), 100)
    }
    window.navigation?.addEventListener('currententrychange', notify)
    window.addEventListener('popstate', notify)
  }
  let point
  const time = performance.now.bind(performance)
  Object.defineProperty(window, '__aegisReadPoint', {
    value: () => {
      const p = point
      point = null
      return p && time() - p.at < 1500 ? [p.x, p.y] : null
    },
  })
  window.addEventListener('contextmenu', (e) => {
    if (!e.isTrusted || e.defaultPrevented || e.shiftKey || !window.ipc) return
    if (
      e
        .composedPath()
        .some(
          (el) =>
            el instanceof Element &&
            (el.isContentEditable ||
              el.matches(
                'a[href],input,textarea,select,option,img,video,audio,canvas,object,embed,[role="textbox"]',
              )),
        )
    )
      return
    if (!getSelection()?.isCollapsed) return
    e.preventDefault()
    point = {
      x: Math.max(0, Math.round((e.clientX / Math.max(1, innerWidth)) * 10000)),
      y: Math.max(
        0,
        Math.round((e.clientY / Math.max(1, innerHeight)) * 10000),
      ),
      at: time(),
    }
    window.ipc.postMessage('context')
  })
})()
