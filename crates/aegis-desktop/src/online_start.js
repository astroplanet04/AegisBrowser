if (
  current().visited &&
  current().title === 'Example Domain' &&
  start.hidden &&
  addr.value === 'https://example.org/' &&
  !menuActive
) {
  if (!window.aegisCheck) {
    window.aegisCheck = 'menu'
    mainMenu()
  } else if (window.aegisCheck === 'reopening') {
    window.aegisCheck = 'done'
    const errors = []
    if (
      closed.length ||
      recent.length !== 1 ||
      !current().pin ||
      pages[0] !== current() ||
      current().sleeping ||
      current().loading
    )
      errors.push('recovered tab state')
    if (errors.length) send('report', JSON.stringify({ errors }))
    else {
      const source = id
      library('extensions')
      const masks = Array.from({ length: 16 }, (_, i) => i ^ (i >> 1)).concat(
        0,
        ...styleFields.map((_, i) => 1 << i),
        65535,
        21845,
        43690,
        0,
      )
      const observed = []
      const next = () => {
        const mask = masks[observed.length]
        styleFields.forEach((f, i) => {
          if (f.checked !== !!(mask & (1 << i))) f.click()
        })
        post('probeStyles', source)
      }
      window.styleProbeDone = (mask) => {
        const expected = masks[observed.length]
        if (
          mask !== expected ||
          styleMask !== expected ||
          read('styles', 0) !== expected
        )
          errors.push('Stili MV3 attesi ' + expected + ', rilevati ' + mask)
        observed.push(mask)
        if (!errors.length && observed.length < masks.length) next()
        else
          send(
            'report',
            JSON.stringify({
              online: true,
              popup: true,
              history: true,
              reopened: true,
              styles: observed,
              errors,
            }),
          )
      }
      next()
    }
  }
}
