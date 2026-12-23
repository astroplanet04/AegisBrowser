// Text only. Keep the nodes and their event handlers intact, including on restore.
;((token) => {
  const entries = [],
    blocks = []
  let total = 0
  const skip =
    'script,style,noscript,code,pre,kbd,samp,textarea,input,select,option,svg,math,template,[translate="no"],.notranslate,[contenteditable]:not([contenteditable=false]),[aria-hidden=true],[hidden],[role=textbox]'
  function visit(root) {
    const it = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let node = it.nextNode(); node; node = it.nextNode()) {
      const el = node.parentElement
      if (!el || el.closest(skip) || el.isContentEditable) continue
      const section = el.closest('[lang]')
      if (
        section &&
        section !== document.documentElement &&
        section.lang &&
        !/^en(?:-|$)/i.test(section.lang)
      )
        continue
      const original = node.data
      const text = original.trim()
      if (
        !text ||
        !/[a-zA-Z]{2}/.test(text) ||
        /^(?:https?:\/\/|www\.|[^@\s]+@[^@\s]+$)/i.test(text)
      )
        continue
      if ((total += text.length) > 1000000 || blocks.length > 18000)
        return false
      const pieces = []
      let remaining = text
      while (remaining.length > 1400) {
        const prefix = remaining.slice(0, 1400)
        let n = Math.max(
          prefix.lastIndexOf('. '),
          prefix.lastIndexOf('! '),
          prefix.lastIndexOf('? '),
        )
        if (n < 500) n = prefix.lastIndexOf(' ')
        if (n < 1) n = 1398
        pieces.push(remaining.slice(0, n + 1).trimEnd())
        remaining = remaining.slice(n + 1).trimStart()
      }
      if (remaining) pieces.push(remaining)
      const entry = {
        node,
        original,
        translated: original,
        parts: pieces.slice(),
        left: original.match(/^\s*/)[0],
        right: original.match(/\s*$/)[0],
      }
      pieces.forEach((s, i) => {
        entries.push({ entry, i })
        blocks.push(s)
      })
    }
    return true
  }
  if (!document.body || !visit(document.body)) return []
  const restore = () => {
    for (const { entry: e, i } of entries)
      if (i === 0 && e.node.isConnected && e.node.data === e.translated)
        e.node.data = e.original
  }
  window.__aegisPage = (job, index, values) => {
    if (job !== token) return
    if (index < 0) {
      restore()
      delete window.__aegisPage
      return
    }
    for (const [j, value] of values.entries()) {
      const item = entries[index + j]
      if (!item || !value) continue
      const { entry: e, i } = item
      if (!e.node.isConnected || e.node.data !== e.translated) continue
      e.parts[i] = value.trim()
      e.translated = e.left + e.parts.join(' ') + e.right
      e.node.data = e.translated
    }
  }
  return blocks
})(__JOB__)
