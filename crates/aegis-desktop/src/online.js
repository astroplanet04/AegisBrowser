;(() => {
  const errors = []
  if (current().library !== 'recent' || pane.hidden || menuActive)
    errors.push('menu selection')
  if (
    !document
      .querySelector('#results small')
      ?.textContent.includes('example.org')
  )
    errors.push('live history')
  const p = pages.find((p) => p.url === 'https://example.org/')
  if (!p) errors.push('original tab missing')
  if (errors.length) return send('report', JSON.stringify({ errors }))
  select(p.id)
  if (!start.hidden || !pane.hidden || addr.value !== p.url)
    errors.push('return to page')
  pinTab(p)
  closeTab(p.id)
  $('#dismissed').click()
  const row = $('#results .row button')
  if (!row || closed.length !== 1 || closed[0].url !== p.url)
    errors.push('recovery list')
  if (errors.length) return send('report', JSON.stringify({ errors }))
  window.aegisCheck = 'reopening'
  row.click()
  if (current().id === p.id || current().pending !== p.url)
    send('report', JSON.stringify({ errors: ['restore request'] }))
})()
