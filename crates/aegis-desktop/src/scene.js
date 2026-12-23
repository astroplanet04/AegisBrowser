// A local, deterministic panorama. Nothing is downloaded on a new tab.
const canvas = document.querySelector('#landscape')
let lastScene = ''
function paintScene() {
  const W = canvas.clientWidth,
    H = canvas.clientHeight
  if (!W || !H || wall.value === 'plain') {
    if (lastScene) {
      canvas.width = canvas.height = 1
      lastScene = ''
    }
    return
  }
  const dark = document.body.classList.contains('dark'),
    sunset = wall.value === 'sun'
  const key = [W, H, wall.value, dark, devicePixelRatio].join('/')
  if (key === lastScene) return
  lastScene = key
  const d = Math.min(2, devicePixelRatio)
  canvas.width = W * d
  canvas.height = H * d
  const c = canvas.getContext('2d')
  c.scale(d, d)
  let seed = 127
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const colors = dark
    ? sunset
      ? [
          '#211e36',
          '#4b405e',
          '#c07978',
          '#805174',
          '#573f63',
          '#402e50',
          '#261f3a',
          '#19172a',
          '#100f20',
        ]
      : [
          '#0b172b',
          '#253e5a',
          '#6e94ae',
          '#466784',
          '#304f6c',
          '#1d3955',
          '#102e42',
          '#0a1e2d',
          '#071521',
        ]
    : sunset
      ? [
          '#eddde0',
          '#fff2dd',
          '#ffc39c',
          '#d6988a',
          '#b87972',
          '#925f69',
          '#594a60',
          '#393c52',
          '#202839',
        ]
      : [
          '#c6e1ef',
          '#e9f4f4',
          '#fff4d8',
          '#a7c7ce',
          '#79a6b0',
          '#518590',
          '#305f70',
          '#18444e',
          '#0f303b',
        ]
  const gradient = (y0, y1, stops) => {
    let g = c.createLinearGradient(0, y0, 0, y1)
    for (const [v, col] of stops) g.addColorStop(v, col)
    return g
  }
  const horizon = H * 0.81,
    px = 0.815 * W,
    py = 0.625 * H,
    r = Math.min(W * 0.035, H * 0.054)
  c.fillStyle = gradient(0, horizon, [
    [0, colors[0]],
    [0.65, colors[1]],
    [1, colors[2]],
  ])
  c.fillRect(0, 0, W, H)
  if (dark)
    for (let i = 0; i < 130; i++) {
      c.fillStyle = 'rgba(255,255,255,' + (0.15 + rnd() * 0.55) + ')'
      c.fillRect(rnd() * W, rnd() * H * 0.58, 1, 1)
    }
  const glow = c.createRadialGradient(px, py, 0, px, py, H * 0.38)
  glow.addColorStop(0, dark ? '#fbf8d52c' : '#ffeba099')
  glow.addColorStop(1, '#ffecb200')
  c.fillStyle = glow
  c.fillRect(0, 0, W, horizon)
  c.fillStyle = dark ? '#f8f5de' : '#fffdf1'
  c.beginPath()
  c.arc(px, py, r, 0, 2 * Math.PI)
  c.fill()
  function ridge(points, col, rough) {
    const pts = points.map(([x, y]) => [x * W, y * H])
    c.beginPath()
    c.moveTo(0, horizon + 2)
    function segment(a, b, noise) {
      if (b[0] - a[0] < 2) {
        c.lineTo(...b)
        return
      }
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + (rnd() - 0.5) * noise]
      segment(a, mid, noise * 0.63)
      segment(mid, b, noise * 0.63)
    }
    c.lineTo(...pts[0])
    for (let i = 1; i < pts.length; i++) segment(pts[i - 1], pts[i], rough * H)
    c.lineTo(W, horizon + 2)
    c.closePath()
    c.fillStyle = col
    c.fill()
  }
  ridge(
    [
      [0, 0.49],
      [0.09, 0.57],
      [0.125, 0.54],
      [0.16, 0.6],
      [0.195, 0.57],
      [0.25, 0.65],
      [0.28, 0.63],
      [0.39, 0.72],
      [0.48, 0.69],
      [0.51, 0.73],
      [0.56, 0.71],
      [0.62, 0.73],
      [0.72, 0.63],
      [0.75, 0.67],
      [0.78, 0.65],
      [0.815, 0.695],
      [0.88, 0.59],
      [0.91, 0.61],
      [0.98, 0.49],
      [1, 0.52],
    ],
    colors[3],
    0.038,
  )
  ridge(
    [
      [0, 0.55],
      [0.07, 0.6],
      [0.14, 0.65],
      [0.23, 0.7],
      [0.3, 0.68],
      [0.38, 0.74],
      [0.45, 0.75],
      [0.56, 0.79],
      [0.66, 0.72],
      [0.72, 0.69],
      [0.79, 0.73],
      [0.86, 0.66],
      [0.92, 0.645],
      [1, 0.56],
    ],
    colors[4],
    0.027,
  )
  ridge(
    [
      [0, 0.59],
      [0.1, 0.68],
      [0.16, 0.7],
      [0.23, 0.74],
      [0.31, 0.76],
      [0.4, 0.8],
      [0.48, 0.815],
      [0.55, 0.8],
      [0.61, 0.8],
      [0.72, 0.74],
      [0.82, 0.77],
      [0.94, 0.665],
      [1, 0.65],
    ],
    colors[5],
    0.022,
  )
  c.fillStyle = gradient(horizon, H, [
    [0, colors[2]],
    [0.22, colors[3]],
    [1, colors[5]],
  ])
  c.fillRect(0, horizon, W, H)
  for (let i = 0; i < 1300; i++) {
    let t = rnd(),
      x = rnd() * W
    c.fillStyle = (rnd() > 0.5 ? colors[2] : colors[6]) + '26'
    c.fillRect(x, horizon + t * (H - horizon), rnd() * (5 + 35 * t), 0.6)
  }
  function pine(x, y, h) {
    c.beginPath()
    c.moveTo(x, y - h)
    for (let s of [1, -1]) {
      c.moveTo(x, y - h)
      for (let i = 1; i <= 13; i++) {
        let a = i / 13,
          w = (0.17 + rnd() * 0.1) * a * h * s
        c.lineTo(x + w * 0.24, y - h + a * h * 0.81)
        c.lineTo(x + w * 0.6, y - h + a * h)
      }
      c.lineTo(x, y)
      c.closePath()
    }
    c.fill()
  }
  for (let side of [0, 1]) {
    c.save()
    if (side) {
      c.translate(W, 0)
      c.scale(-1, 1)
    }
    for (let j = 0; j < 3; j++) {
      let n = [0.43, 0.3, 0.18][j] * W * (side ? 0.83 : 1)
      c.fillStyle = colors[6 + j]
      c.beginPath()
      c.moveTo(0, H)
      let forest = []
      for (let i = 0; i <= Math.ceil(n); i++) {
        let t = i / n,
          y =
            H *
            (0.823 +
              j * 0.084 -
              (1 - t) ** 1.4 * (0.13 + 0.078 * j) +
              Math.sin(t * 12 + side + j) * 0.009)
        c.lineTo(i, y)
        if (t < 0.99 && rnd() < [0.49, 0.28, 0.14][j])
          forest.push([
            i,
            y + 2,
            H * (0.01 + (1 - t) ** 1.5 * (0.014 + 0.046 * j) * (0.3 + rnd())),
          ])
      }
      c.lineTo(n * 1.04, H * (0.835 + j * 0.084))
      c.quadraticCurveTo(
        n * 0.47,
        H * (0.84 + j * 0.09),
        0,
        H * (0.864 + j * 0.105),
      )
      c.fill()
      forest.forEach((args) => pine(...args))
    }
    c.restore()
  }
}
let paintFrame
new ResizeObserver(() => {
  cancelAnimationFrame(paintFrame)
  paintFrame = requestAnimationFrame(paintScene)
}).observe(canvas)
