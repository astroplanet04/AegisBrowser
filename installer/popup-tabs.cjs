// Check tab selection using synthetic, permission-limited API results.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const script = fs
  .readFileSync('crates/aegis-desktop/src/popup_tabs.js', 'utf8')
  .replace('__EXTENSION__', 'fixture')
const popup = {
  id: 1,
  active: true,
  url: 'chrome-extension://fixture/popup.html',
}
const website = { id: 2, active: true, url: 'https://example.org/' }
function setup(results, origin = 'fixture', frame = false) {
  const tabs = {
    query(filter, cb) {
      const value =
        filter.currentWindow || filter.lastFocusedWindow ? [popup] : results
      if (cb) cb(value)
      else return Promise.resolve(value)
    },
  }
  const native = tabs.query
  const self = {}
  vm.runInNewContext(script, {
    self,
    top: frame ? {} : self,
    location: { protocol: 'chrome-extension:', host: origin },
    chrome: { tabs },
  })
  return { tabs, native }
}
;(async () => {
  const current = { active: true, currentWindow: true }
  for (const test of [
    setup([popup, website], 'another'),
    setup([popup, website], 'fixture', true),
  ])
    assert.equal(test.tabs.query, test.native)
  const { tabs } = setup([popup, website])
  assert.deepEqual(await tabs.query(current), [website])
  assert.deepEqual(
    await tabs.query({ lastFocusedWindow: true, active: true }),
    [website],
  )
  assert.deepEqual(
    await new Promise((resolve) => tabs.query(current, resolve)),
    [website],
  )
  assert.deepEqual(await tabs.query({ ...current, index: 1 }), [popup])
  assert.deepEqual(await tabs.query({}), [popup, website])
  for (const results of [
    [],
    [popup],
    [popup, { id: 2, active: true }],
    [website, { ...website, id: 3 }],
    [{ ...website, active: false }],
  ]) {
    const { tabs } = setup(results)
    assert.deepEqual(await tabs.query(current), [popup])
    assert.deepEqual(
      await new Promise((resolve) => tabs.query(current, resolve)),
      [popup],
    )
  }
  console.log(
    'Popup · origin, frame, callback, promise, filters, ambiguous and restricted tabs OK',
  )
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
