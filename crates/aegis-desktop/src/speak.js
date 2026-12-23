// Lettura vocale con le voci di Windows. Restituisce true se sta leggendo.
;(() => {
  const voice = window.speechSynthesis
  if (!voice) return false
  if (__STOP__ || voice.speaking) {
    voice.cancel()
    return false
  }
  const root =
    document.querySelector('article') ||
    document.querySelector('main') ||
    document.body
  const chosen = String(getSelection() || '').trim()
  const parts = chosen
    ? [chosen]
    : [...root.querySelectorAll('h1,h2,h3,p,li,blockquote')]
        .filter((el) => el.offsetParent)
        .map((el) => el.innerText.trim())
        .filter(Boolean)
  let left = 200000
  const lang = document.documentElement.lang || navigator.language
  for (const text of parts) {
    // Frasi brevi: le voci di sistema si interrompono sui testi lunghi.
    for (const piece of text.match(/[\s\S]{1,220}(?:[.!?;:]\s|\s|$)/g) || []) {
      if (left <= 0) break
      left -= piece.length
      const say = new SpeechSynthesisUtterance(piece)
      say.lang = lang
      voice.speak(say)
    }
  }
  return parts.length > 0
})()
