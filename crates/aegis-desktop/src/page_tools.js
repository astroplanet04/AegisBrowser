// Runs in the visible document only, in response to a toolbar command.
;((command, value) => {
  const visibleHeadings = () =>
    Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,h6'))
      .filter((el) => el.getClientRects().length && el.innerText.trim())
      .slice(0, 160)
  if (command === 'outline')
    return visibleHeadings().map((el) => el.innerText.trim().slice(0, 120))
  if (command === 'heading') {
    visibleHeadings()[value]?.scrollIntoView({ block: 'start' })
    return true
  }
  if (command === 'stats') {
    const body =
      document.querySelector('article') ||
      document.querySelector('main') ||
      document.body
    const words = (
      body?.innerText.match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu) || []
    ).length
    return [
      words,
      body?.querySelectorAll('a[href]').length || 0,
      body?.querySelectorAll('img').length || 0,
    ]
  }
  const media = Array.from(document.querySelectorAll('video,audio'))
  if (command === 'mute') {
    const mute = media.some((m) => !m.muted)
    media.forEach((m) => {
      m.muted = mute
    })
    return [media.length, mute]
  }
  if (command === 'speed') {
    for (const m of media) m.playbackRate = value / 100
    return media.filter((m) => m.playbackRate === value / 100).length
  }
  return null
})(__COMMAND__, __VALUE__)
