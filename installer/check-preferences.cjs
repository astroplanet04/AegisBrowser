// Exercise the two built-in documents, using only synthetic browser data.
const fs = require('node:fs')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const source = fs.readFileSync(
  'crates/aegis-desktop/src/shell_profile.rs',
  'utf8',
)
function script(name) {
  const html = source.split('const ' + name + ': &str = r#"')[1].split('"#;')[0]
  return html.split('<script>')[1].split('</script>')[0]
}
function storage(values) {
  return Object.assign(
    Object.create({
      removeItem(k) {
        delete this[k]
      },
      getItem(k) {
        return this[k] ?? null
      },
      setItem(k, v) {
        this[k] = String(v)
      },
    }),
    values,
  )
}
const original = {
  'aegis.saved': JSON.stringify([
    { title: 'Caffè </script> 🔒', url: 'https://example.org/' },
  ]),
  'aegis.pins': JSON.stringify(['reader', 'translate']),
  'aegis.memoryFlag': 'true',
  'aegis.session': JSON.stringify({
    active: 0,
    items: [{ url: 'https://example.org/' }],
  }),
}
const from = storage({ ...original, unrelated: 'skip' })
const dest = storage({ 'aegis.restoreFlag': 'true', foreign: 'keep' })
const run = (code, localStorage, publish) =>
  vm.runInNewContext(code, {
    localStorage,
    window: { ipc: { postMessage: publish } },
    setTimeout() {},
  })
let payload
run(script('READ'), from, (data) => {
  payload = data
})
assert.deepEqual(Object.fromEntries(JSON.parse(payload)), original)
const states = []
run(script('START') + '\nrestore(' + payload + ')', dest, (data) =>
  states.push(JSON.parse(data)[2]),
)
assert.deepEqual(states, ['ready', 'saved'])
assert.deepEqual({ ...dest }, { ...original, foreign: 'keep' })
assert.deepEqual({ ...from }, { ...original, unrelated: 'skip' })
console.log(
  'Toolbar preferences, bookmark, session, pins and non-Aegis key isolation OK',
)
