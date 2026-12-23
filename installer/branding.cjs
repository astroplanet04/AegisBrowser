// Compile the same vector mark as the tab bar into Win32 and Inno resources.
const fs = require('node:fs'),
  path = require('node:path')
const { chromium } = require('../target/ui-qa/node_modules/playwright-core')
function bitmap(width, height, pixels) {
  const stride = (3 * width + 3) & ~3
  const bytes = Buffer.alloc(54 + stride * height)
  bytes.write('BM')
  for (const [offset, n] of [
    [2, bytes.length],
    [10, 54],
    [14, 40],
    [18, width],
    [22, height],
    [34, stride * height],
  ])
    bytes.writeUInt32LE(n, offset)
  bytes.writeUInt16LE(1, 26)
  bytes.writeUInt16LE(24, 28)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = 54 + (height - 1 - y) * stride + x * 3,
        j = 4 * (width * y + x)
      for (let c = 0; c < 3; c++) bytes[i + c] = pixels[j + 2 - c]
    }
  return bytes
}
async function run() {
  const browser = await chromium.launch({
    executablePath: path.join(
      process.env.ProgramFiles,
      'Google/Chrome/Application/chrome.exe',
    ),
    headless: true,
  })
  try {
    const page = await browser.newPage()
    await page.addScriptTag({ path: 'crates/aegis-desktop/src/icons.js' })
    const sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]
    const head = Buffer.alloc(6 + 16 * sizes.length)
    head.writeUInt16LE(1, 2)
    head.writeUInt16LE(sizes.length, 4)
    let offset = head.length
    const icons = [head]
    for (const [width, height, file] of [
      ...sizes.map((n) => [n, n, null]),
      [492, 942, 'panel'],
      [165, 165, 'badge'],
    ]) {
      const result = await page.evaluate(
        ([w, h, file]) => {
          const canvas = document.createElement('canvas')
          canvas.width = w
          canvas.height = h
          const c = canvas.getContext('2d')
          const paths = [...icon('logo').querySelectorAll('path')].map(
            (e) => new Path2D(e.getAttribute('d')),
          )
          const mark = (x, y, n, color, accent) => {
            c.save()
            c.translate(x - n / 2, y - n / 2)
            c.scale(n / 24, n / 24)
            c.fillStyle = color
            c.fill(paths[0])
            c.fillStyle = accent
            c.fill(paths[1])
            c.restore()
          }
          if (file === 'panel') {
            c.fillStyle = '#17191e'
            c.fillRect(0, 0, w, h)
            mark(91, 104, 75, 'white', '#88b4ff')
            c.fillStyle = '#fafafa'
            c.font = '600 58px "Segoe UI"'
            c.fillText('Aegis', 149, 122)
            mark(246, 672, 618, '#242932', '#88b4ff')
          } else {
            const inset = file ? 0.1 : 0.03
            if (file) {
              c.fillStyle = '#202020'
              c.fillRect(0, 0, w, h)
            }
            c.fillStyle = '#24344c'
            c.beginPath()
            c.roundRect(
              w * inset,
              w * inset,
              w * (1 - 2 * inset),
              w * (1 - 2 * inset),
              w * 0.215,
            )
            c.fill()
            mark(
              w / 2,
              h * 0.48,
              w * (file ? 0.61 : 0.76),
              '#ffffff',
              '#8abdff',
            )
          }
          let pixels = ''
          if (file) {
            const rgba = c.getImageData(0, 0, w, h).data
            for (let i = 0; i < rgba.length; i += 16384)
              pixels += String.fromCharCode(...rgba.subarray(i, i + 16384))
          }
          return { png: canvas.toDataURL().split(',')[1], pixels: btoa(pixels) }
        },
        [width, height, file],
      )
      const png = Buffer.from(result.png, 'base64')
      if (file) {
        fs.writeFileSync(
          'installer/' + file + '.bmp',
          bitmap(width, height, Buffer.from(result.pixels, 'base64')),
        )
        fs.writeFileSync('target/ui-qa/installer-' + file + '.png', png)
      } else {
        const i = 6 + sizes.indexOf(width) * 16
        head[i] = head[i + 1] = width % 256
        head.writeUInt16LE(1, i + 4)
        head.writeUInt16LE(32, i + 6)
        head.writeUInt32LE(png.length, i + 8)
        head.writeUInt32LE(offset, i + 12)
        offset += png.length
        icons.push(png)
      }
    }
    fs.writeFileSync('installer/aegis.ico', Buffer.concat(icons))
  } finally {
    await browser.close()
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
