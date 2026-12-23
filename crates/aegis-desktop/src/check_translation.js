;(() => {
  if (
    !current().job ||
    pins[0] !== 0 ||
    read('pins', [])[0] !== 0 ||
    !$('#pins button') ||
    styleMask !== 0
  )
    return send(
      'report',
      JSON.stringify({ errors: ['Estensione fissata o traduzione assente'] }),
    )
  const test = setInterval(() => {
    const p = current()
    if (p.job) return
    clearInterval(test)
    if (!p.translated)
      return send(
        'report',
        JSON.stringify({
          errors: [p.translationError || 'Traduzione fallita'],
        }),
      )
    toggleReading(p)
    send('verifyTranslation')
  }, 120)
})()
