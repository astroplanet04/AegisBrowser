// WebView2 reports each child view as a separate active tab, including the
// popup itself. Only run when the host has exactly one routed website.
// Native tabs.query supplies all data and enforces the extension's permissions.
// No URL from Aegis and no IPC bridge are supplied to this document.
;(() => {
  if (
    top !== self ||
    location.protocol !== 'chrome-extension:' ||
    location.host !== '__EXTENSION__'
  )
    return
  const apis = new Set([globalThis.chrome?.tabs, globalThis.browser?.tabs])
  for (const tabs of apis) {
    if (typeof tabs?.query !== 'function') continue
    const query = tabs.query.bind(tabs)
    const narrow = (result) => {
      const web = result.filter(
        (tab) =>
          tab.active &&
          typeof tab.url === 'string' &&
          tab.url.startsWith('https://'),
      )
      return web.length === 1 ? web : []
    }
    const queryActive = (filter, callback) => {
      if (
        !filter ||
        filter.active !== true ||
        !(filter.currentWindow === true || filter.lastFocusedWindow === true) ||
        Object.keys(filter).some(
          (key) =>
            !['active', 'currentWindow', 'lastFocusedWindow'].includes(key),
        )
      ) {
        return typeof callback === 'function'
          ? query(filter, callback)
          : query(filter)
      }
      if (typeof callback === 'function') {
        return query({ active: true }, (result) => {
          if (!Array.isArray(result)) return callback(result)
          const page = narrow(result)
          if (page.length) callback(page)
          else query(filter, callback)
        })
      }
      return query({ active: true }).then((result) => {
        const page = narrow(result)
        return page.length ? page : query(filter)
      })
    }
    try {
      tabs.query = queryActive
    } catch {}
  }
})()
