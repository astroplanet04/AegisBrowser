const fs = require('node:fs'),
  path = require('node:path')
const { spawn, execFileSync } = require('node:child_process')
const { chromium } = require('../target/ui-qa/node_modules/playwright-core')
const assert = require('node:assert/strict')
const delay = (ms) => new Promise((r) => setTimeout(r, ms))
async function until(fn, ms = 20000) {
  const t = Date.now()
  do {
    const x = await fn()
    if (x) return x
    await delay(120)
  } while (Date.now() - t < ms)
  throw new Error('Timeout ' + fn.toString().slice(0, 100))
}
const has = (arg) => process.argv.includes('--' + arg)
;(async () => {
  const started = Date.now()
  const shared = has('ext') && !has('baseline')
  const child = spawn(
    path.resolve(
      has('baseline')
        ? 'target/debug/baseline-0141.exe'
        : has('previous') ? 'target/debug/baseline-0142.exe'
        : 'target/qa/debug/aegis-desktop.exe',
    ),
    [
      '--check-shell',
      '--site=example.org',
      '--probe-package',
      ...(shared ? ['--shared'] : []),
    ],
    {
      windowsHide: true,
      env: {
        ...process.env,
        WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:
          '--remote-debugging-port=0 --mute-audio',
      },
    },
  )
  let browser, ui
  const report = {}
  async function sample(key) {
    await delay(1200)
    const raw = execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-File',
        'installer/measure-ram.ps1',
        String(child.pid),
        ...(has('feed') || has('frames') ? ['-Detail'] : []),
      ],
      { encoding: 'utf8', windowsHide: true },
    )
    report[key] = JSON.parse(raw.replace(/^\uFEFF/, ''))
    report[key].elapsedSec = (Date.now() - started)/1000
    console.log(key, JSON.stringify(report[key]))
  }
  try {
    const temp = process.env.TEMP
    let profile
    const portFor = (extensions) =>
      until(() => {
        const name = fs
          .readdirSync(temp)
          .find(
            (n) =>
              n.startsWith('AegisQA-' + child.pid + '-') &&
              Number(n.split('-').at(-1)) >= started,
          )
        if (!name) return
        try {
          profile = path.join(temp, name)
          const [p, w] = fs
            .readFileSync(
              path.join(
                profile,
                extensions ? 'PagesWithExtensions' : '',
                'EBWebView',
                'DevToolsActivePort',
              ),
              'utf8',
            )
            .trim()
            .split(/\r?\n/)
          if (w?.startsWith('/devtools/browser/')) return Number(p)
        } catch {}
      })
    const port = await portFor(shared)
    browser = await chromium.connectOverCDP('http://127.0.0.1:' + port, {
      timeout: 10000,
    })
    const pages = () => browser.contexts().flatMap((c) => c.pages())
    if (has('gpu')) {
      const session = await browser.newBrowserCDPSession()
      const {gpu} = await session.send('SystemInfo.getInfo')
      console.log('Features',gpu.featureStatus)
      await session.detach()
    }
    ui = await until(() =>
      pages().find((p) => p.url() === 'http://aegis.localhost/'),
    )
    await ui.waitForFunction(
      () => window.mediaQA && typeof current === 'function' && !!current(),
      null,
      { timeout: 14000 },
    )
    await until(() => pages().length === 1)
    if (has('mode')) {
      const standard = path.join(profile, 'engine-standard')
      assert(!fs.existsSync(standard))
      await ui.evaluate(() => library('settings'))
      const flag = ui.locator('#compactFlag')
      assert(await flag.isChecked())
      await flag.uncheck()
      await until(() => fs.existsSync(standard))
      await ui.waitForFunction(() =>
        $('#compactHelp').textContent.includes('Chiudi'),
      )
      await flag.check()
      await until(() => !fs.existsSync(standard))
      await ui.waitForFunction(() =>
        $('#compactHelp').textContent.includes('Sperimentale'),
      )
      console.log('Compact mode, restart notice and opt-out OK')
      return
    }
    if (has('ram')) {
      if (has('off'))
        await ui.evaluate(() => {
          $('#memoryFlag').checked = false
          memoryPreference()
        })
      await sample('home')
    }
    if (has('youtube') || has('feed')) {
      if (has('ext')) {
        await ui.evaluate(() => {
          localExtensions.manage()
          $('#pickExtension').click()
        })
        await ui.waitForFunction(
          () =>
            $('#mvDialog').open &&
            $('#mvAccept').textContent === 'Aggiungi estensione',
          null,
          { timeout: 8500 },
        )
        await ui.evaluate(() => $('#mvAccept').click())
        await ui.waitForFunction(
          () => !localExtensions.busy && localExtensions.items[0]?.enabled,
          null,
          { timeout: 8500 },
        )
        await ui.evaluate(() => add())
      }
      if (has('feed')) await sample('start')
      const url = has('feed')
        ? 'https://www.youtube.com/'
        : 'https://www.youtube.com/watch?v=aqz-KE-bpKQ'
      await ui.evaluate((url) => go(url), url)
      const other =
        has('ext') && !shared
          ? await chromium.connectOverCDP(
              'http://127.0.0.1:' + (await portFor(true)),
              { timeout: 10000 },
            )
          : browser
      const video = await until(
        () =>
          other
            .contexts()
            .flatMap((c) => c.pages())
            .find((p) =>
              /^https:\/\/(www\.youtube\.com|consent\.(youtube|google)\.com)\//.test(
                p.url(),
              ),
            ),
        35000,
      )
      await video.waitForLoadState('domcontentloaded')
      await delay(2400)
      console.log('YouTube QA', new URL(video.url()).hostname)
      const reject = video
        .getByRole('button', { name: /^(Rifiuta tutto|Reject all)$/i })
        .first()
      if (await reject.isVisible()) await reject.click({ timeout: 8000 })
      await until(
        () => new URL(video.url()).hostname === 'www.youtube.com',
        25000,
      )
      const banner = video
        .locator('ytd-consent-bump-v2-lightbox:visible')
        .first()
      const decline = video
        .locator('button:visible')
        .filter({ hasText: /^\s*(Rifiuta tutto|Reject all)\s*$/i })
        .first()
      if (
        await decline
          .waitFor({ state: 'visible', timeout: 9000 })
          .then(() => true)
          .catch(() => false)
      ) {
        await decline.click({ timeout: 8000 })
        await banner.waitFor({ state: 'hidden', timeout: 15000 })
      }
      if (has('feed')) {
        await video
          .locator(
            'ytd-app input[name=search_query],yt-searchbox,input[role=combobox]',
          )
          .first()
          .waitFor({ state: 'visible', timeout: 12000 })
        if (has('search')) {
          await video.goto(
            'https://www.youtube.com/results?search_query=landscape+4k',
            { waitUntil: 'domcontentloaded' },
          )
          await video
            .locator('ytd-video-renderer')
            .first()
            .waitFor({ state: 'visible', timeout: 12000 })
          await delay(2400)
        }
        const stats = () =>
          video.evaluate(() => ({
            feed: !!document.querySelector('ytd-browse,ytd-video-renderer'),
            images: [...document.images].filter(
              (el) => el.complete && el.naturalWidth,
            ).length,
            videos: document.querySelectorAll('video').length,
            heap: Math.round(performance.memory.usedJSHeapSize / 1048576),
            consent: !!document
              .querySelector('ytd-consent-bump-v2-lightbox button')
              ?.getClientRects().length,
            visible: document.visibilityState,
          }))
        await sample('loaded')
        console.log('Page', await stats())
        await delay(8000)
        await sample('idle')
        const info = await stats()
        console.log('Page', info)
        assert(info.feed && !info.consent && info.visible === 'visible')
        assert.equal(report.idle.engines, shared || !has('ext') ? 1 : 2)
        if (has('search')) assert(info.images > 0)
        if (has('ext'))
          assert(await ui.evaluate(() => current().extensionProfile))
        if (other !== browser) await other.close()
        const label = [
          has('baseline') ? 'before' : has('previous') ? '0142' : 'current',
          has('ext') ? 'ext' : 'single',
          has('search') ? 'results' : 'home',
        ].join('-')
        fs.writeFileSync(
          'target/ui-qa/feed-' + label + '.json',
          JSON.stringify({ report, info }),
        )
        return
      }
      const button = video.locator('button.ytp-fullscreen-button').first()
      await button.waitFor({ state: 'attached', timeout: 33000 })
      await video.mouse.move(350, 218)
      await delay(1200)
      const state = () =>
        video.evaluate(() => ({
          realPlayer: !!document.querySelector('#movie_player video'),
          playing: [...document.querySelectorAll('video')].some(
            (v) => !v.paused && v.readyState >= 2 && v.currentTime > 0,
          ),
          dom: !!document.fullscreenElement,
          view: [innerWidth, innerHeight],
          screen: [screen.width, screen.height],
          player: ['width', 'height'].map((k) =>
            Math.round(
              document.querySelector('#movie_player')?.getBoundingClientRect()[
                k
              ] || 0,
            ),
          ),
          error: !!document.querySelector('.ytp-error-content-wrap'),
        }))
      const before = await state()
      console.log('YouTube before', before)
      console.log(
        'Control hit test',
        await button.evaluate((b) => {
          const r = b.getBoundingClientRect()
          const hit = document.elementFromPoint(
            r.x + r.width / 2,
            r.y + r.height / 2,
          )
          return [
            r.x,
            r.y,
            r.width,
            r.height,
            b.contains(hit),
            hit?.tagName,
            hit?.className?.toString()?.slice(0, 45),
          ]
        }),
      )
      if (has('key')) {
        await button.focus()
        await video.keyboard.press('f')
      } else await button.click({ timeout: 12000 })
      await delay(1700)
      const full = await state()
      console.log('YouTube full', full)
      assert(full.dom && full.realPlayer)
      assert(
        full.screen.every(
          (n, i) =>
            Math.abs(n - full.view[i]) < 3 && Math.abs(n - full.player[i]) < 4,
        ),
      )
      if(has('frames')){
        const quality = () => video.evaluate(() => {
          const v = document.querySelector('#movie_player video')
          const q = v.getVideoPlaybackQuality()
          return [v.currentTime, q.totalVideoFrames, q.droppedVideoFrames, v.videoWidth, v.videoHeight]
        })
        await video.waitForFunction(()=> {
          const v=document.querySelector('#movie_player video')
          return v && !v.paused && v.currentTime > 0
        },null,{timeout:15000})
        await sample('playStart')
        const q0=await quality()
        await delay(8000)
        const q1=await quality()
        await sample('playEnd')
        console.log('Frames',q0,q1)
        assert(q1[0]>q0[0] && q1[1]>q0[1])
      }
      await video.keyboard.press('Escape')
      await delay(1150)
      const after = await state()
      console.log('YouTube exit', after)
      assert(!after.dom)
      assert.deepEqual(after.view, before.view)
      return
    }
    const ctx = ui.context()
    await ctx.route('https://example.org/**', (r) =>
      r.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><meta charset="utf-8"><title>Test</title><style>body{margin:0} video{width:300px;height:200px;background:#166}</style><video muted playsinline></video><button>Play</button><script>document.querySelector("button").onclick=()=>document.querySelector("video").requestFullscreen()</script>',
      }),
    )
    const open = async (n) => {
      const url = 'https://example.org/aegis-' + n
      await ui.evaluate(([url, n]) => (n === 0 ? go(url) : add(url)), [url, n])
      const p = await until(() => pages().find((t) => t.url() === url))
      await p.waitForLoadState('domcontentloaded')
      await p.waitForSelector('video', { state: 'attached', timeout: 7500 })
      return p
    }
    const first = await open(0)
    if (has('guard')) {
      await first.evaluate(async () => {
        const video = document.querySelector('video')
        const canvas = document.createElement('canvas')
        const ctx = canvas.getContext('2d')
        const tick = () => {
          ctx.fillStyle = '#336688'
          ctx.fillRect(0, 0, 20, 20)
        }
        setInterval(tick, 200)
        tick()
        video.srcObject = canvas.captureStream(5)
        await video.play()
      })
      await open(1)
      await ui.evaluate(() => pinTab(current()))
      await open(2)
      await open(3)
      await delay(13700)
      const paused = await ui.evaluate(() => pages.map((p) => !!p.paused))
      console.log('media/pinned/idle/active', paused)
      assert.deepEqual(paused, [false, false, true, false])
      assert(
        await first.evaluate(() => !document.querySelector('video').paused),
      )
      if (has('free')) {
        const released = await ui.evaluate(() => {
          const confirmOriginal = window.confirm
          try {
            const tab = pages.find((t) => t.url.endsWith('aegis-2'))
            const old = tab.id
            window.confirm = () => false
            releaseTab(tab)
            if (!tab.paused || tab.id !== old || tab.sleeping) return false
            window.confirm = () => true
            releaseTab(tab)
            return tab.id !== old && tab.sleeping && !tab.paused
          } finally {
            window.confirm = confirmOriginal
          }
        })
        assert(released)
        await until(() => !pages().some((p) => p.url().endsWith('aegis-2')))
        console.log('Cancel and explicit unload OK')
      }
      await ui.evaluate(() => {
        $('#memoryFlag').click()
      })
      await until(() => ui.evaluate(() => !pages.some((t) => t.paused)))
      await ui.evaluate(() =>
        select(pages.find((t) => t.url.endsWith('aegis-2')).id),
      )
      await until(() => ui.evaluate(() => current().url.endsWith('aegis-2')))
      await until(() => pages().find((p) => p.url().endsWith('aegis-2')))
      await until(() =>
        ui.evaluate(
          () => !current().loading && !current().sleeping && current().visited,
        ),
      )
      console.log('Playback, pinned tab and switch OFF OK')
      return
    }

    if (has('ram')) {
      await first.evaluate(() => {
        const t = document.createElement('textarea')
        document.body.append(t)
        t.value = 'sentinel'
        window.testMarker = 'kept'
      })
      await sample('one')
      for (let i = 1; i < 6; i++) await open(i)
      await sample('six')
      console.log(
        'Schedule',
        await ui.evaluate(() => ({
          timers: idleTimers.size,
          checked: $('#memoryFlag').checked,
          loading: pages.map((t) => t.loading),
        })),
      )
      if (has('off'))
        console.log(
          'Background state',
          await first.evaluate(() => [
            document.visibilityState,
            document.readyState,
            document.querySelector('video').paused,
          ]),
        )
      await delay(13000)
      await sample('idle')
      console.log(
        'After idle',
        await ui.evaluate(() => ({
          open: pages.length,
          paused: pages.filter((p) => p.paused).length,
        })),
      )
      console.log(
        'Pause states',
        await ui.evaluate(() => ({
          timers: idleTimers.size,
          paused: pages.map((t) => String(t.paused)),
        })),
      )
      assert.equal(
        await ui.evaluate(() => pages.filter((t) => t.paused).length),
        has('off') ? 0 : 5,
      )
      await ui.evaluate(() => select(pages[0].id))
      await until(() =>
        ui.evaluate(
          () => current().url.endsWith('aegis-0') && !current().loading,
        ),
      )
      assert(
        await first.evaluate(
          () =>
            window.testMarker === 'kept' &&
            document.querySelector('textarea').value === 'sentinel',
        ),
      )
      await ui.evaluate(() => removeTabs(pages.slice(1)))
      await sample('afterClosing')
      fs.writeFileSync(
        'target/ui-qa/ram-' + (has('off') ? 'off' : 'after') + '.json',
        JSON.stringify(report),
      )
      return
    }
    const metrics = (p) =>
      p.evaluate(() => ({
        dom: !!document.fullscreenElement,
        view: [innerWidth, innerHeight],
        screen: [screen.width, screen.height],
        scale: devicePixelRatio,
      }))
    const before = await metrics(first)
    console.log('before', before)
    await first.locator('button').click({ timeout: 5000 })
    await delay(1100)
    const full = await metrics(first)
    console.log('fullscreen', full)
    assert(full.dom, 'Fullscreen API')
    assert(
      full.screen.every((n, i) => Math.abs(n - full.view[i]) < 3),
      'video does not fill the monitor',
    )
    await first.keyboard.press('Escape')
    await delay(700)
    const after = await metrics(first)
    console.log('escape', after)
    assert(!after.dom)
    assert.deepEqual(after.view, before.view)
    await first.locator('button').click({ timeout: 5000 })
    await until(async () => (await metrics(first)).view[1] === before.screen[1])
    await first.evaluate(() => document.exitFullscreen())
    await until(async () => (await metrics(first)).view[1] === before.view[1])
    console.log('Repeated entry and player exit OK')
  } finally {
    if (ui) await ui.evaluate(() => send('quit')).catch(() => {})
    if (browser) await browser.close().catch(() => {})
    await delay(400)
    if (child.exitCode === null) child.kill()
  }
})().catch((err) => {
  console.error(err.message.slice(0, 1040))
  process.exitCode = 1
})
