// Local inference, on a dedicated worker created only after the user requests it.
function localEngine() {
  let worker,
    serial = 0,
    ready,
    release
  const queue = new Map(),
    urls = []
  const pair = { from: 'en', to: 'it' }
  function stop() {
    clearTimeout(release)
    worker?.terminate()
    worker = null
    ready = null
    for (const url of urls) URL.revokeObjectURL(url)
    urls.length = 0
    for (const task of queue.values())
      task.reject(Error('Traduzione interrotta'))
    queue.clear()
  }
  function blob(content, type) {
    const url = URL.createObjectURL(new Blob([content], { type }))
    urls.push(url)
    return url
  }
  function request(name, args, transfer = []) {
    const id = ++serial
    return new Promise((resolve, reject) => {
      const deadline = setTimeout(() => {
        stop()
      }, 90000)
      queue.set(id, {
        resolve: (r) => {
          clearTimeout(deadline)
          resolve(r)
        },
        reject: (e) => {
          clearTimeout(deadline)
          reject(e)
        },
      })
      worker.postMessage({ id, name, args }, transfer)
    })
  }
  async function start() {
    const asset = async (file) => {
      const r = await fetch('/lang/' + file, { cache: 'no-store' })
      if (!r.ok) throw Error('Risorsa non disponibile')
      return r.arrayBuffer()
    }
    const [bootstrap, glue, wasm, model, shortlist, vocab] = await Promise.all(
      [
        'translator-worker.js',
        'bergamot-translator-worker.js',
        'bergamot-translator-worker.wasm',
        'model.bin',
        'lex.bin',
        'vocab.bin',
      ].map(asset),
    )
    // Supply local URLs to the unmodified upstream worker. Imports inside a blob have no relative base.
    const source = new TextDecoder()
      .decode(bootstrap)
      .replace(
        "new URL('./bergamot-translator-worker.wasm', self.location)",
        JSON.stringify(blob(wasm, 'application/wasm')),
      )
      .replace(
        "'bergamot-translator-worker.js'",
        JSON.stringify(blob(glue, 'text/javascript')),
      )
    worker = new Worker(blob(source, 'text/javascript'))
    worker.onerror = () => stop()
    worker.onmessage = ({ data }) => {
      const task = queue.get(data.id)
      if (!task) return
      queue.delete(data.id)
      if (data.error) task.reject(Error(data.error.message))
      else task.resolve(data.result)
    }
    await request('initialize', [{ cacheSize: 0, useNativeIntGemm: false }])
    await request(
      'loadTranslationModel',
      [pair, { model, shortlist, vocabs: [vocab] }],
      [model, shortlist, vocab],
    )
  }
  async function translate(texts) {
    clearTimeout(release)
    try {
      ready ??= start()
      await ready
      const result = await request('translate', [
        {
          models: [pair],
          texts: texts.map((text) => ({
            text,
            html: false,
            qualityScores: false,
          })),
        },
      ])
      return result.map((r) => r.target.text)
    } catch (e) {
      stop()
      throw e
    } finally {
      if (!queue.size)
        release = setTimeout(stop, $('#memoryFlag').checked ? 12000 : 90000)
    }
  }
  return { translate, stop }
}
