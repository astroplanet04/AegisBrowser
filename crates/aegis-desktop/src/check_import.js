;(async () => {
  const errors = []
  let checks = 0
  const verify = (value, name) => {
    checks++
    if (!value) errors.push(name)
  }
  const until = async (fn) => {
    for (let i = 0; i < 120; i++) {
      if (fn()) return
      await new Promise((r) => setTimeout(r, 60))
    }
    throw Error($('#sourceStatus').textContent || 'Timeout sorgenti')
  }
  try {
    library('sessions')
    await until(() => sources !== null)
    verify(
      sources.length >= 1 && $('#sourceBrowser').value === 'Chrome',
      'Nessun salvataggio Chrome',
    )
    $('#readSource').click()
    await until(() => !$('#sessionChoice').hidden)
    verify(previewRows.length === 2, 'schede recuperate')
    verify(
      previewRows.some((t) => t.url === 'https://example.org/current') &&
        previewRows.some((t) => t.url === 'https://example.org/second'),
      'indice navigazione',
    )
    verify(
      previewRows.some(
        (t) =>
          t.url.endsWith('/current') && t.title === 'Prova di importazione',
      ) &&
        previewRows.every((t) =>
          ['Prova di importazione', 'example.org'].includes(t.title),
        ),
      'titoli',
    )
    verify(pages.length === 2, 'nessuna scheda prima della conferma')
    $('#sessionName').value = 'Sessione di prova'
    $('#storeSource').click()
    verify(
      archiveData()[0]?.tabs.length === 2 && sessionMode === 'archive',
      'archivio',
    )
    $('#openSource').click()
    verify(
      pages.length === 4 && pages.filter((x) => x.sleeping).length === 1,
      'caricamento differito',
    )
  } catch (e) {
    errors.push(String(e))
  }
  send(
    'report',
    JSON.stringify({ chrome: true, checks, tabs: previewRows.length, errors }),
  )
})()
