const paths = {
  addPackage:
    'M12 2.5 3.5 7v10l8.5 4.5 2-1M3.5 7l8.5 4.5L20.5 7 12 2.5M12 11.5v10M20.5 7v4M18 14v7M14.5 17.5h7',
  vault: 'M4 10h16v11H4z M7 10V7a5 5 0 0 1 10 0v3 M12 14v3',
  moon: 'M20 14A9 9 0 0 1 10 3a9 9 0 1 0 10 11Z',
  sun: 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2',
  mono: 'M7 3h10v18H7zM10 7v10m4-10v10',
  large: 'M2 19 8 4l6 15M4 14h8m3-4h7m-3.5-3.5v7',
  column: 'M3 4v16M21 4v16M7 6h10M7 10h10M7 14h10M7 18h8',
  photo: 'M3 3h18v18H3z M4 17l5-6 4 4 3-3 5 5 M15 7h1',
  hide: 'M3 3l18 18M6 6Q3 8 1 12q6 10 15 6M10 5q8-1 13 7l-3 4M9 10a3 3 0 0 0 5 4',
  cinema: 'M2 5h20v14H2zM10 9l5 3-5 3Z',
  font: 'M4 5h16M4 5v4M20 5v4M12 5v15M8 20h8',
  code: 'm7 6-5 6 5 6m10-12 5 6-5 6M14 4l-4 16',
  contrast: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18v18m3-15v12m3-10v8',
  clean: 'M4 14h8l2 6H2zM8 14l4-11M16 9h6m-3-3v6',
  qr: 'M3 3h6v6H3z M15 3h6v6h-6z M3 15h6v6H3z M15 15h2v2h-2z M21 15v6h-5',
  list: 'M3 6h1m4 0h13M3 12h1m4 0h13M3 18h1m4 0h13',
  chart: 'M3 20h18M5 16v-6m7 6V4m7 12V8',
  speed: 'M3 17a10 10 0 1 1 18 0M12 14l5-6M7 18h10',
  mute: 'M2 9h4l6-5v16l-6-5H2zm14 0 6 6m-6 0 6-6',
  note: 'M4 3h16v12l-6 6H4z M14 21v-6h6M8 8h8m-8 4h5',
  windows: 'M3 8h13v13H3z M8 5V3h13v13h-2 M3 12h13',
  translate:
    'M2 5h12M8 2v3M5 8c1.4 3.5 4 6 7 7M12 5c-.7 5-4 9-9 12M12 22l5-12 5 12m-8-4h6',
  tack: 'M15 3l6 6-2 2-1.6-.4-4.1 4.1.1 2.9-1.8 1.8-7-7 1.8-1.8 2.9.1 4.1-4.1L13 5Z M8 16l-5 5',
  check: 'm4 12 5 5 11-11',
  select:
    'M4 5H2V3h2m5 0h5m5 0h2v2M2 10v4m0 5v2h2m5 0h5m5 0h2v-2m0-5v-4M7 8h10v8H7Z',
  extensions:
    'M4 4h6a2.5 2.5 0 1 1 5 0h5v6a2.5 2.5 0 1 0 0 5v5h-6a2.5 2.5 0 1 0-5 0H4v-5a2.5 2.5 0 1 0 0-5Z',
  text: 'M4 5h16M4 10h12M4 15h16M4 20h12',
  motion: 'M9 5v14M15 5v14',
  focus: 'M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5M9 9h6v6H9Z',
  link: 'M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2',
  down: 'M6 9l6 6 6-6',
  plus: 'M5 12h14M12 5v14',
  minus: 'M5 12h14',
  square: 'M5 5h14v14H5Z',
  close: 'M5 5l14 14M19 5 5 19',
  left: 'M20 12H4m7-7-7 7 7 7',
  right: 'M4 12h16m-7-7 7 7-7 7',
  reload: 'M20 10a8.3 8.3 0 1 0-.8 6M20 4v6h-6',
  home: 'M3 10.5 12 3l9 7.5V21h-6v-7H9v7H3Z',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM15 15l6 6',
  star: 'm12 2.5 3 6.1 6.8 1-4.9 4.8 1.15 6.8-6.05-3.24-6.05 3.24 1.15-6.8-4.9-4.8 6.8-1Z',
  book: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  more: 'M12 5h.01M12 12h.01M12 19h.01',
  sliders:
    'M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Zm7 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z',
  shield: 'M12 3 4.5 6v5.5c0 4.6 3.1 8 7.5 9.5 4.4-1.5 7.5-4.9 7.5-9.5V6Z',
  panel: 'M4 4h16v16H4z M15 4v16',
  speaker: 'M4 9v6h4l5 4V5L8 9Z M16 9a4 4 0 0 1 0 6 M18.5 6.5a8 8 0 0 1 0 11',
  history: 'M3 4v5h5M3 9a9 9 0 1 1 .5 7M12 7v5l3 2',
  tab: 'M3 5h18v14H3ZM3 9h18M10 5v4',
  settings:
    'M9.5 3l.6-1h3.8l1 2.7 2 .9 2.8-1 2 3.4-2 2.3v3.4l2 2.3-2 3.4-2.8-1-2 .9-1 2.7h-3.8l-1-2.7-2-.9-2.8 1-2-3.4 2-2.3v-3.4L2.3 8l2-3.4 2.8 1 2-.9ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
  print: 'M6 9V3h12v6M6 17H2V9h20v8h-4M6 14h12v7H6ZM18 11.5h1',
  exit: 'M11 4H4v16h7m-1-8h11m-5-5 5 5-5 5',
  pin: 'M9 3h6v7l3 4H6l3-4ZM12 14v7M7 3h10',
  copy: 'M8 8h12v13H8ZM4 16V4h12',
  edit: 'M4 16 16 4q2-2 4 0t0 4L8 20l-5 1ZM14 6l4 4',
  trash: 'M3 6h18M9 6V3h6v3m-10 0 1 15h12l1-15M10 10v7m4-7v7',
  globe: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M3 12h18M12 3q-8 9 0 18 8-9 0-18',
  zoom: 'M16 10a6 6 0 1 1-12 0 6 6 0 1 1 12 0Zm-1 5 6 6M7 10h6m-3-3v6',
}
const marks = {
  logo: '<path fill="currentColor" d="M1 21 10.1 3h3.8L23 21h-4.5L12 7.65 5.5 21Z"/><path fill="currentColor" d="m9.2 21 2.8-5.8 2.8 5.8Z"/>',
  Google:
    '<path fill="#4285f4" d="M22.6 12.2q0-1-.2-2H12v4.1h6a5.3 5.3 0 0 1-2.2 3.4l3.5 2.7c2-1.9 3.3-4.7 3.3-8.2"/> <path fill="#34a853" d="M12 23q4.5 0 7.3-2.6l-3.5-2.7c-3.5 2.2-8.4.8-10-3.5L2.2 17A11 11 0 0 0 12 23"/> <path fill="#fbbc05" d="M5.8 14.2a7 7 0 0 1 0-4.4L2.2 7a11 11 0 0 0 0 10Z"/><path fill="#ea4335" d="M12 5.3q2.6 0 4.6 1.8l3.1-3.1C14-1.5 5.4 1 2.2 7l3.6 2.8A6.6 6.6 0 0 1 12 5.3"/>',
  YouTube:
    '<rect x=".3" y="4" width="23.4" height="16" rx="4.6" fill="#ff0033"/><path fill="white" d="M10 8v8l6.5-4Z"/>',
  Wikipedia:
    '<text x="12" y="20" font-size="23" font-family="Georgia" text-anchor="middle" fill="#17191d">W</text>',
  GitHub:
    '<circle cx="12" cy="12" r="11" fill="#191c22"/><path fill="white" d="M7 9 6.8 5.8q1.6 0 3.2 1.3a11 11 0 0 1 4 0q1.6-1.3 3.2-1.3L17 9c3 3.6.1 7-3.3 7q.5.7.5 2v3h-4v-2q-3 .5-4-2l-1.3-1.4q1.2-.5 2.5 1.1 1.2 1.5 2.9.4l.4-1.1C7 16 4 12.6 7 9"/>',
  Maps: '<path fill="#e94539" d="M12 23C10 17 4 14 4 9a8 8 0 1 1 16 0c0 5-6 8-8 14Z"/><circle fill="white" cx="12" cy="9" r="3"/>',
}
function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  if (Object.hasOwn(marks, name)) {
    svg.classList.add('mark')
    svg.innerHTML = marks[name]
  } else {
    const path = document.createElementNS(svg.namespaceURI, 'path')
    path.setAttribute('d', paths[name] || paths.globe)
    if (name === 'more') path.setAttribute('stroke-width', '4')
    svg.append(path)
  }
  return svg
}
function elem(tag, cls = '', text = '') {
  const e = document.createElement(tag)
  e.className = cls
  e.textContent = text
  return e
}
function btn(label, ico, fn) {
  const b = elem('button')
  b.title = label
  b.type = 'button'
  b.setAttribute('aria-label', label)
  b.append(icon(ico))
  b.onclick = fn
  return b
}
