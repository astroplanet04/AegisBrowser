// Prova guidata eseguita nella barra dalla CI (feature `qa`).
;(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  const say = (value) => send('qaLog', JSON.stringify(value))
  const probe = (script) =>
    new Promise((resolve) => {
      window.qaAnswer = (raw) => resolve(JSON.parse(raw))
      send('qaProbe', script)
    })
  const rulesActive = () =>
    new Promise((resolve) => {
      window.qaAnswer = resolve
      send('qaRules')
    })
  const failed = []
  const check = (name, ok) => {
    say({ check: name, ok: !!ok })
    if (!ok) failed.push(name)
  }
  try {
    go('https://example.org/')
    await wait(8000)
    check('pagina caricata', current().visited && /example/i.test(current().title))

    // Un tracciatore va fermato, un file normale di terze parti no.
    const load = `(()=>{if(!window.__aegis){window.__aegis={};
      for(const [k,u] of [['tracker','https://www.google-analytics.com/analytics.js'],
                          ['normal','https://code.jquery.com/jquery-3.7.1.min.js']]){
        const s=document.createElement('script');s.src=u;
        s.onload=()=>window.__aegis[k]='loaded';s.onerror=()=>window.__aegis[k]='blocked';
        document.head.append(s)}}
      return window.__aegis})()`
    if (!document.body.classList.contains('os-windows')) {
      let active = false
      for (let i = 0; i < 60 && !active; i++) {
        active = await rulesActive()
        if (!active) await wait(2000)
      }
      check('blocco attivo', active)
      await wait(3000)
      send('reload')
      await wait(8000)
    }
    await probe(load)
    await wait(10000)
    const result = await probe(load)
    say(result)
    if (document.body.classList.contains('os-windows'))
      say({ note: 'blocco non presente nel guscio di prova su Windows' })
    else {
      check('tracciatore bloccato', result.tracker === 'blocked')
      check('file normale caricato', result.normal === 'loaded')
    }

    favorite()
    check('preferito salvato', saved.some((x) => x.url.includes('example.org')))
    add('https://www.wikipedia.org/')
    for (let i = 0; i < 20 && !/wikipedia/i.test(current().title); i++)
      await wait(2000)
    check('seconda scheda', pages.length === 2 && /wikipedia/i.test(current().title))

    mainMenu()
    await wait(6000)
    check('menu sopra la pagina', !!menuActive)
    dismiss()

    for (const id of ['verticalFlag', 'barFlag']) {
      const box = document.getElementById(id)
      box.checked = true
      box.onchange({ target: box })
    }
    await wait(7000)
    say({ shot: 'schede verticali e barra' })
    await wait(6000)

    library('settings')
    await wait(7000)
    say({ shot: 'impostazioni' })
    await wait(5000)
    add('')
    await wait(7000)
    say({ shot: 'nuova scheda' })
    await wait(5000)
    select(pages[0].id)
    await wait(3000)
    check('ritorno alla prima scheda', current().url.includes('example.org'))
  } catch (error) {
    check('errore: ' + error, false)
  }
  say({ done: true, failed })
  await wait(2000)
  send('qaQuit')
})()
