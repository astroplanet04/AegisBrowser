// The browser process owns the installation and the list of enabled packages.
// Only the two trusted menus see these records. Extension documents have no shell IPC.
const localExtensions = {
  items: [],
  busy: false,
  error: '',
  init() {
    $('#pickExtension').onclick = () => this.request('addonsPick')
    $('#getBitwarden').onclick = () => this.bitwarden()
    $('#installFromStore').onclick = () => this.store()
    $('#openChromeProfile').onclick = () => send('addonsChromeWindow', '')
    $('#retryStore').onclick = () => this.store(this.lastStore)
    this.render()
    send('addonsList')
  },
  manage() {
    library('extensions')
    $('#searchAddons').value = ''
    $('#searchAddons').dispatchEvent(new Event('input'))
    $('#pickExtension').focus({ preventScroll: true })
  },
  route(id, value) {
    const p = pages.find((t) => t.id === id)
    if (p) {
      p.extensionProfile = value
      if (current() === p) this.indicate(p)
    }
  },
  indicate(p) {
    const el = $('#addons')
    const on = !!p.extensionProfile && !!p.url
    el.classList.toggle('hasLocal', on)
    el.title = on ? 'Estensioni · Profilo separato' : 'Estensioni'
    el.ariaLabel = el.title
  },
  request(op, id = '') {
    if (this.busy) return
    if (!['addonsStore', 'addonsInstall'].includes(op)) this.lastStore = ''
    $('#retryStore').hidden = true
    this.busy = true
    this.error = ''
    $('#mvStatus').hidden = false
    $('#mvStatus').textContent =
      op === 'addonsStore'
        ? 'Download e verifica delle firme del Chrome Web Store…'
        : op === 'addonsBitwarden'
          ? 'Scarico e verifico il pacchetto ufficiale di Bitwarden…'
          : op === 'addonsPick'
            ? 'Scegli una cartella con manifest.json…'
            : 'Aggiornamento delle estensioni…'
    this.lock()
    send(op, id)
  },
  lock() {
    for (const el of document.querySelectorAll(
      '.mvHeader button, #mvList button, #getBitwarden, #openChromeProfile, #retryStore',
    )) {
      if (this.busy) el.disabled = true
      else if (!el.hasAttribute('data-inactive')) el.disabled = false
    }
  },
  receive(rows, error) {
    this.busy = false
    this.error = error
    $('#retryStore').hidden = !(
      error &&
      this.lastStore &&
      !error.includes('già aggiornata')
    )
    if (!error) this.lastStore = ''
    this.items = rows
    if (!error) {
      const official = rows.find((e) => e.official)
      const old = addonDefs.findIndex((d) => d[2] === 'vault')
      const replace = !!official && pins.includes(old)
      // A pinned Web shortcut in 0.13.0 should become the real package,
      // in its original position. Respect opting out on the consent screen.
      const next = [
        ...new Set(
          pins.flatMap((key) => {
            if (replace && key === old) return this.skipPin ? [] : [official.id]
            return typeof key !== 'string' || rows.some((e) => e.id === key)
              ? [key]
              : []
          }),
        ),
      ]
      const chosen =
        this.pinFolder && rows.find((e) => e.package?.folder === this.pinFolder)
      if (chosen && !next.includes(chosen.id)) next.push(chosen.id)
      if (next.length !== pins.length || next.some((v, i) => v !== pins[i]))
        savePins(next)
    }
    if (!error && this.unpinOnSuccess && pins.includes(this.unpinOnSuccess))
      savePins(pins.filter((id) => id !== this.unpinOnSuccess))
    this.unpinOnSuccess = null
    this.pinFolder = null
    this.skipPin = false
    this.render()
    this.lock()
    drawPins()
    if (error && current()?.library !== 'extensions')
      inform('Estensioni', error)
    if ($('#searchAddons').value)
      $('#searchAddons').dispatchEvent(new Event('input'))
  },
  watchOutside(token) {
    this.outside?.abort()
    const controller = (this.outside = new AbortController())
    const close = () => {
      controller.abort()
      send('closePopup', String(token))
    }
    const options = { signal: controller.signal, capture: true }
    window.addEventListener('pointerdown', close, options)
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Escape') close()
      },
      options,
    )
  },
  open(ext, type = 'popup', anchor) {
    if (!ext.enabled || !ext.package?.[type]) {
      if (type === 'popup' && ext.enabled && ext.package?.side)
        this.open(ext, 'side', anchor)
      else if (type === 'popup' && ext.enabled && ext.package?.options)
        this.open(ext, 'options', anchor)
      else this.details(ext)
      return
    }
    dismiss()
    const pinned =
      anchor || [...$('#pins').children].find((b) => b.dataset.pin === ext.id)
    const right = Math.round(
      (pinned || $('#addons')).getBoundingClientRect().right,
    )
    send('addonsOpen', JSON.stringify([ext.id, type, right]))
  },
  dialog(title, accept, callback, cancel) {
    if (current()?.library !== 'extensions') this.manage()
    const dialog = $('#mvDialog'),
      content = $('#mvContent')
    if (dialog.open) dialog.close()
    content.replaceChildren()
    $('#mvTitle').textContent = title
    $('#mvCancel').textContent = cancel ? 'Annulla' : 'Chiudi'
    $('#mvAccept').disabled = false
    $('#mvAccept').textContent = accept
    $('#mvAccept').hidden = !accept
    $('#mvAccept').onclick = () => {
      dialog.close()
      callback?.()
    }
    const reject = () => {
      dialog.close()
      cancel?.()
    }
    $('#mvCancel').onclick = reject
    dialog.oncancel = (e) => {
      e.preventDefault()
      reject()
    }
    dialog.showModal()
    $('#mvCancel').focus()
    return content
  },
  access(body, pack, previous) {
    if (!pack) return
    const list = elem('ul', 'accessList')
    const meanings = {
      '<all_urls>': 'Tutti i siti',
      '*://*/*': 'Tutti i siti HTTP e HTTPS',
      'https://*/*': 'Tutti i siti HTTPS',
      activeTab: 'Accedere alla scheda attiva dopo un tuo gesto',
      tabs: 'Vedere gli indirizzi e i titoli delle schede',
      scripting: 'Eseguire script sui siti consentiti',
      cookies: 'Gestire i cookie dei siti consentiti',
      bookmarks: 'Leggere e modificare i preferiti',
      history: 'Leggere e modificare la cronologia',
      downloads: 'Gestire i download',
      clipboardRead: 'Leggere gli appunti',
      clipboardWrite: 'Scrivere negli appunti',
      storage: 'Salvare dati dell’estensione',
      nativeMessaging: 'Comunicare con programmi locali compatibili',
      declarativeNetRequest: 'Filtrare le richieste di rete',
      contextMenus: 'Aggiungere voci al menu contestuale',
      sidePanel: 'Mostrare un pannello laterale',
      alarms: 'Pianificare attività',
      fontSettings: 'Modificare i caratteri del browser',
      notifications: 'Mostrare notifiche',
    }
    if (
      pack.access.some((value) =>
        / · (?:activeTab|tabs|nativeMessaging|identity|sidePanel|tabGroups)$/.test(
          value,
        ),
      )
    )
      body.append(
        elem(
          'p',
          'sourcePath',
          'Alcune funzioni, come il riconoscimento della scheda attiva o il collegamento ad altre app, possono richiedere Chrome.',
        ),
      )
    const before = new Set(previous?.access || [])
    const added = previous
      ? pack.access.filter((label) => !before.has(label))
      : []
    if (added.length)
      body.append(
        elem('p', '', 'Nuovi permessi o siti dichiarati · ' + added.length),
      )
    for (const label of [
      ...added,
      ...pack.access.filter((label) => !added.includes(label)),
    ]) {
      const key = label.split(' · ')[1]
      const text = Object.hasOwn(meanings, key) ? meanings[key] : ''
      const item = elem('li')
      if (previous && !before.has(label))
        item.append(elem('strong', '', 'Nuovo · '))
      item.append(document.createTextNode(text || label))
      if (text) item.append(elem('small', '', label))
      list.append(item)
    }
    body.append(
      elem('h4', '', 'Permessi e siti dichiarati'),
      pack.access.length
        ? list
        : elem('p', '', 'Nessun permesso aggiuntivo dichiarato.'),
    )
    if (!pack.store_id) body.append(elem('p', 'sourcePath', pack.folder))
  },
  store(id = '') {
    if (this.busy) return
    const installed = this.items.find((e) => e.package?.store_id === id)
    const body = this.dialog(
      installed
        ? 'Aggiorna ' + installed.name
        : id === bitwardenID
          ? 'Bitwarden per Chrome'
          : 'Dal Chrome Web Store',
      'Scarica e verifica',
      () => {
        this.lastStore = selected
        this.request('addonsStore', selected)
      },
      () => {},
    )
    let selected = id
    const chrome = elem('button', 'outline', 'Apri in Chrome separato')
    const catalog = elem(
      'button',
      'outline',
      id ? 'Vedi nello Store' : 'Sfoglia lo Store',
    )
    const actions = elem('div', 'storeLinks')
    const select = (value) => {
      const s = value.trim()
      selected = /^[a-p]{32}$/.test(s) ? s : webStoreId(s)
      catalog.textContent = selected ? 'Vedi nello Store' : 'Sfoglia lo Store'
      $('#mvAccept').disabled = chrome.disabled = !selected
    }
    if (!id) {
      const field = elem('input')
      field.type = 'text'
      field.id = 'storeURL'
      field.autocomplete = 'off'
      field.spellcheck = false
      field.maxLength = 4096
      field.placeholder = 'https://chromewebstore.google.com/detail/…'
      const label = elem('label', 'storeField', 'Link o ID dell’estensione')
      label.htmlFor = field.id
      const feedback = elem('small', 'storeHint')
      feedback.setAttribute('role', 'status')
      field.oninput = () => {
        select(field.value)
        feedback.textContent =
          !selected && field.value.trim()
            ? 'Usa un link alla scheda dell’estensione o il suo ID di 32 lettere.'
            : ''
      }
      field.onkeydown = (e) => {
        if (e.key === 'Enter' && selected) {
          e.preventDefault()
          $('#mvAccept').click()
        }
      }
      body.append(label, field, feedback)
      field.focus()
    } else {
      body.append(elem('p', 'sourcePath', 'ID · ' + id))
    }
    select(id)
    body.append(
      elem(
        'p',
        '',
        installed
          ? 'Versione installata ' +
              installed.package.version +
              '. Potrai controllare i nuovi permessi prima di aggiornare.'
          : 'Aegis verifica le firme del pacchetto e ti mostra i permessi prima di installarlo.',
      ),
      elem(
        'p',
        'sourcePath',
        'Sono supportate le estensioni Manifest V3 compatibili con WebView2. Se serve Chrome, puoi usare una finestra separata con un profilo dedicato.',
      ),
    )
    catalog.onclick = () => {
      $('#mvDialog').close()
      add(
        'https://chromewebstore.google.com/' +
          (selected ? 'detail/' + selected : ''),
      )
    }
    chrome.onclick = () => {
      if (!selected) return
      $('#mvDialog').close()
      send('addonsChromeWindow', selected)
    }
    actions.append(catalog, chrome)
    body.append(actions)
  },
  bitwarden() {
    const ext = this.items.find((e) => e.official)
    if (ext) {
      if (ext.enabled) this.open(ext)
      else this.details(ext)
      return
    }
    this.manage()
    const body = this.dialog(
      'Bitwarden per Chrome',
      'Scarica e verifica',
      () => this.request('addonsBitwarden'),
      () => {},
    )
    body.append(
      elem(
        'p',
        '',
        'Aegis scaricherà il pacchetto originale 2026.11.1 da GitHub (35 MB). Dopo la verifica del file potrai controllare i permessi e scegliere se installarlo.',
      ),
      elem(
        'p',
        '',
        'Compatibilità sperimentale. Il pannello si apre in Aegis. Accesso, compilazione automatica e passkey potrebbero non funzionare. Gli aggiornamenti non sono automatici.',
      ),
    )
    const link = elem('button', 'outline', 'Vedi la versione su GitHub')
    link.onclick = () => {
      $('#mvDialog').close()
      add(
        'https://github.com/bitwarden/clients/releases/tag/browser-v2026.11.1',
      )
    }
    body.append(link)
  },
  review(pack, official = false) {
    this.busy = false
    this.lock()
    this.render()
    const updating =
      pack.store_id &&
      this.items.find((e) => e.package?.store_id === pack.store_id)
    const vault = official || pack.store_id === bitwardenID
    const body = this.dialog(
      (updating ? 'Aggiornare ' : 'Aggiungere ') + pack.name + '?',
      updating ? 'Aggiorna estensione' : 'Aggiungi estensione',
      () => {
        this.skipPin = vault && !pin.checked
        this.unpinOnSuccess = updating && !pin.checked ? updating.id : null
        this.pinFolder = pin.checked ? pack.folder : null
        this.request('addonsInstall')
      },
      () => send('addonsCancel'),
    )
    body.append(
      elem(
        'p',
        'mvSource',
        (pack.store_id
          ? 'Chrome Web Store · Firme verificate'
          : official
            ? 'GitHub · bitwarden/clients · SHA-256 verificato'
            : 'Cartella locale · Origine non verificata') +
          ' · ' +
          pack.version,
      ),
      elem(
        'p',
        '',
        this.items.some((e) => e.enabled)
          ? 'Per applicare le modifiche, riapri la pagina in una nuova scheda.'
          : 'Le nuove schede useranno un profilo separato. Potrebbe servirti un nuovo accesso ai siti.',
      ),
      elem(
        'p',
        '',
        'Un’estensione può leggere e modificare i dati dei siti autorizzati. Aggiungi solo estensioni di cui ti fidi.',
      ),
    )
    if (pack.store_id) {
      body.append(elem('p', 'sourcePath', 'ID · ' + pack.store_id))
      if (updating)
        body.append(
          elem(
            'p',
            '',
            'Versione ' + updating.package.version + ' → ' + pack.version,
          ),
        )
      if (!pack.popup && !pack.side)
        body.append(
          elem(
            'p',
            '',
            'Questa estensione non dichiara un popup. Le azioni della barra potrebbero non funzionare.',
          ),
        )
    } else if (pack.keyed)
      body.append(
        elem(
          'p',
          '',
          'Una chiave identica sostituisce la versione già installata.',
        ),
      )
    const pin = elem('input')
    pin.id = 'mvPinOnInstall'
    pin.type = 'checkbox'
    pin.checked = updating
      ? pins.includes(updating.id)
      : !!pack.store_id || official
    const replace = vault && pins.some((i) => addonDefs[i]?.[2] === 'vault')
    const label = elem(
      'label',
      'mvPinCheck',
      replace
        ? 'Sostituisci il collegamento Bitwarden Web nella barra'
        : 'Fissa nella barra degli strumenti',
    )
    label.prepend(pin)
    body.append(label)
    this.access(body, pack, updating?.package)
    $('#mvDialog').scrollTop = 0
  },
  remove(ext) {
    const body = this.dialog(
      'Rimuovere ' + ext.name + '?',
      'Rimuovi',
      () => this.request('addonsRemove', ext.id),
      () => {},
    )
    body.append(
      elem(
        'p',
        '',
        'L’estensione verrà rimossa da Aegis. La cartella sul disco resterà al suo posto. Ricarica le pagine già aperte per annullare gli effetti.',
      ),
    )
  },
  details(ext) {
    const pack = ext.package
    const body = this.dialog(
      ext.name,
      ext.enabled ? 'Disattiva' : 'Attiva',
      () =>
        this.request(ext.enabled ? 'addonsDisable' : 'addonsEnable', ext.id),
    )
    body.append(elem('p', 'sourcePath', 'ID · ' + ext.id))
    if (pack?.store_id) {
      const update = elem('button', 'outline', 'Cerca aggiornamenti')
      update.onclick = () => this.store(pack.store_id)
      const chrome = elem('button', 'outline', 'Apri in Chrome separato')
      chrome.onclick = () => {
        $('#mvDialog').close()
        send('addonsChromeWindow', pack.store_id)
      }
      const buttons = elem('div', 'storeLinks')
      buttons.append(update, chrome)
      body.append(buttons)
    }
    if (pack?.side && ext.enabled) {
      const side = elem('button', 'outline', 'Apri pannello laterale')
      side.onclick = () => {
        $('#mvDialog').close()
        this.open(ext, 'side')
      }
      body.append(side)
    }
    if (!pack?.popup && !pack?.side)
      body.append(
        elem(
          'p',
          '',
          'Questa estensione non ha un pannello disponibile. Le azioni senza popup richiedono il supporto del motore.',
        ),
      )
    if (pack?.options && ext.enabled) {
      const b = elem('button', 'outline', 'Opzioni estensione')
      b.onclick = () => {
        $('#mvDialog').close()
        this.open(ext, 'options')
      }
      body.append(b)
    }
    this.access(body, pack)
    const remove = elem('button', 'outline', 'Rimuovi da Aegis…')
    remove.onclick = () => this.remove(ext)
    body.append(remove)
    $('#mvDialog').scrollTop = 0
  },
  syncPins() {
    for (const b of document.querySelectorAll('[data-mv-pin]')) {
      const fixed = pins.includes(b.dataset.mvPin)
      b.setAttribute('aria-pressed', String(fixed))
      b.title = b.ariaLabel =
        (fixed ? 'Stacca dalla barra' : 'Fissa nella barra') +
        ' · ' +
        b.dataset.name
    }
  },
  render() {
    const list = $('#mvList')
    list.replaceChildren()
    const active = this.items.some((e) => e.enabled)
    for (const ext of this.items) {
      const pack = ext.package,
        card = elem('div', 'mvCard')
      const main = btn(ext.name, 'extensions', () => this.open(ext))
      main.className = 'mvName'
      usePackageIcon(main, pack?.icon)
      const name = elem('span', '', ext.name)
      name.append(
        elem(
          'small',
          '',
          [
            pack?.store_id
              ? 'Chrome Web Store'
              : ext.official
                ? 'Bitwarden · GitHub'
                : 'Locale',
            pack?.version,
            ext.enabled ? 'Attiva' : 'Disattivata',
          ]
            .filter(Boolean)
            .join(' · '),
        ),
      )
      main.append(name)
      const pin = btn('Fissa', 'tack', () => togglePin(ext.id))
      pin.dataset.mvPin = ext.id
      pin.dataset.name = ext.name
      if (!ext.enabled) {
        pin.disabled = true
        pin.dataset.inactive = ''
      }
      const details = btn('Dettagli · ' + ext.name, 'more', () =>
        this.details(ext),
      )
      const toggle = elem('button', 'mvSwitch')
      toggle.setAttribute('role', 'switch')
      toggle.setAttribute('aria-checked', String(ext.enabled))
      toggle.title = toggle.ariaLabel =
        (ext.enabled ? 'Disattiva ' : 'Attiva ') + ext.name
      toggle.onclick = () =>
        this.request(ext.enabled ? 'addonsDisable' : 'addonsEnable', ext.id)
      card.append(main, pin, details, toggle)
      list.append(card)
    }
    this.syncPins()
    const installed = this.items.some((e) => e.official)
    $('#getBitwarden').hidden = installed
    const legacy = $('#actionList [data-bitwarden]')
    if (legacy) legacy.hidden = installed
    $('#mvStatus').textContent =
      this.error ||
      (active
        ? 'Le nuove schede usano un profilo separato. Per applicare le modifiche a una pagina, riaprila in una nuova scheda.'
        : 'Aggiungi un’estensione dal Chrome Web Store o da una cartella Manifest V3 compatibile con WebView2.')
    $('#mvStatus').classList.toggle('mvError', !!this.error)
  },
}
