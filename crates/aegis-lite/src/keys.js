// Scorciatoie premute dentro una pagina: arrivano alla barra come "key:…".
;(() => {
  const mac = navigator.platform.startsWith('Mac')
  addEventListener(
    'keydown',
    (e) => {
      if (!e.isTrusted || e.altKey || !(mac ? e.metaKey : e.ctrlKey)) return
      const key = e.key.toLowerCase()
      if (!/^([ltwdhbjr1-9]|tab)$/.test(key) && !(key === 'a' && e.shiftKey)) return
      e.preventDefault()
      window.ipc?.postMessage('key:' + key + ':' + (e.shiftKey ? 1 : 0))
    },
    true,
  )
})()
