;(async () => {
  let checks = 0
  const app = localExtensions
  const wait = async (f, label, limit = 12000) => {
    const deadline = Date.now() + limit
    while (!f()) {
      if (app.error) throw Error(app.error)
      if (Date.now() > deadline) throw Error(label)
      await new Promise((resolve) => setTimeout(resolve, 80))
    }
    checks++
  }
  const assert = (ok, label) => {
    if (!ok) throw Error(label)
    checks++
  }
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  try {
    app.manage()
    await delay(260)
    if (window.packageProbe) {
      $('#getBitwarden').click()
      $('#mvAccept').click()
    } else $('#pickExtension').click()
    await wait(
      () =>
        $('#mvDialog').open &&
        $('#mvAccept').textContent === 'Aggiungi estensione',
      'permissions',
      window.packageProbe ? 95000 : 7000,
    )
    assert(
      $('#mvContent').textContent.includes('storage'),
      'storage permission',
    )
    assert(app.items.length === 0, 'not installed before consent')
    $('#mvAccept').click()
    await wait(() => app.items.length === 1 && app.items[0].enabled, 'install')
    const ext = app.items[0]
    assert(!!ext.package.popup, 'manifest popup')
    showAddons()
    if (!pins.includes(ext.id))
      $('#sheet .localRow button:nth-child(2)').click()
    assert(!!$('#pins [data-pin="' + ext.id + '"]'), 'pin')
    dismiss()
    $('#pins [data-pin="' + ext.id + '"]').click()
    if (window.packageProbe) {
      await delay(6400)
      send('addonsTestPopup')
      return
    }
    await delay(900)
    send('addonsTestPopup')
    await wait(() => app.popupOK, 'popup storage')
    app.popupOK = false
    app.open(ext, 'options')
    await delay(750)
    send('addonsTestPopup')
    await wait(() => app.popupOK, 'options')
    app.popupOK = false
    app.open(ext, 'side')
    await delay(750)
    send('addonsTestPopup')
    await wait(() => app.popupOK, 'side panel document')
    add('https://example.org/')
    await wait(() => current().visited && !current().loading, 'example.org')
    await delay(500)
    send('fixturePage')
    await wait(() => app.marker === ext.id, 'content script')
    app.manage()
    $('#mvList .mvSwitch').click()
    await wait(() => !app.busy && !app.items[0].enabled, 'disable')
    assert(!$('#pins [data-pin="' + ext.id + '"]'), 'disabled pin')
    $('#mvList .mvSwitch').click()
    await wait(() => !app.busy && app.items[0].enabled, 'enable')
    assert(!!$('#pins [data-pin="' + ext.id + '"]'), 're-enabled pin')
    app.remove(app.items[0])
    $('#mvCancel').click()
    assert(!app.busy && app.items.length === 1, 'cancel removal')
    app.remove(app.items[0])
    $('#mvAccept').click()
    await wait(() => !app.busy && !app.items.length, 'remove')
    assert(!pins.includes(ext.id), 'pin removed')
    send(
      'report',
      JSON.stringify({
        checks,
        errors: [],
        popup: true,
        options: true,
        sidePanel: true,
        storage: true,
        contentScript: true,
        pin: true,
        disable: true,
        enable: true,
        remove: true,
      }),
    )
  } catch (e) {
    send(
      'report',
      JSON.stringify({
        checks,
        errors: [String(e)],
        detail: app.error,
        busy: app.busy,
        items: app.items.map((e) => [e.name, e.enabled, !!e.package]),
      }),
    )
  }
})()
