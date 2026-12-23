// Shared by the settings preview and the web document. No text leaves the page.
// Values are indexes into these lists. No arbitrary style or script is interpolated.
function applyReadingStyle(values, root = document) {
  const sheetId = Symbol.for('aegis.reader.sheet.v1')
  const previous = root[sheetId]
  const faceId = Symbol.for('aegis.reader.font.v1')
  if (values?.[0] !== 5 && root[faceId]) {
    document.fonts.delete(root[faceId])
    delete root[faceId]
  }
  if (!values) {
    if (previous) {
      root.adoptedStyleSheets = root.adoptedStyleSheets.filter(
        (s) => s !== previous,
      )
      delete root[sheetId]
    }
    return true
  }
  const font = [
    'Verdana',
    'Arial',
    'Tahoma',
    'Trebuchet MS',
    'Comic Sans MS',
    'Aegis OpenDyslexic',
  ][values[0]]
  const size = [16, 18, 20, 22, 24, 28, 32][values[1]]
  const leading = [1.5, 1.65, 1.8, 2, 2.2][values[2]]
  const tracking = [0, 0.02, 0.04, 0.08, 0.12][values[3]]
  const spacing = [0, 0.08, 0.16, 0.22, 0.3][values[4]]
  const width = ['none', '50ch', '62ch', '75ch'][values[5]]
  const colors = [
    [],
    ['#29251d', '#fff8e7', '#074ca0'],
    ['#182d40', '#eaf4fb', '#134c98'],
    ['#f5f1e7', '#22272e', '#a6d1ff'],
    ['#151515', '#ffffff', '#004596'],
  ][values[6]]
  if (
    !font ||
    !size ||
    !leading ||
    tracking === undefined ||
    spacing === undefined ||
    !width ||
    !colors
  )
    return false
  if (values[0] === 5 && !root[faceId]) {
    const bytes = Uint8Array.from(atob('__READFONT__'), (c) => c.charCodeAt(0))
    const face = new FontFace('Aegis OpenDyslexic', bytes)
    document.fonts.add(face)
    root[faceId] = face
  }
  const [ink, paper, link] = colors
  const preview = root !== document
  const prefix = preview ? ':host' : ':root:root:root:root body'
  // Leave controls, code samples, editing surfaces and navigation intact.
  const skip =
    ':not(:where(nav,header nav,footer nav,button,select,textarea,input,pre,code,kbd,samp,svg,math,[role="button"],[role="textbox"],[role="menu"],[role="navigation"],[contenteditable]:not([contenteditable="false"]),[aria-hidden="true"]),:where(nav,button,select,textarea,pre,code,kbd,samp,svg,math,[role="button"],[role="textbox"],[role="menu"],[role="navigation"],[contenteditable]:not([contenteditable="false"]),[aria-hidden="true"]) *)'
  const text =
    prefix +
    ' :is(p,blockquote,dd,dt,figcaption,li,[role="paragraph"],article > div:not(:has(> :is(div,section,p,ul,ol,article,form,table))),main > div:not(:has(> :is(div,section,p,ul,ol,article,form,table))))' +
    skip
  const heading = prefix + ' :is(h1,h2,h3,h4,h5,h6,[role="heading"])' + skip
  const inline = ' :is(a,em,strong,b,i,span,small,mark)' + skip
  const readable = ink
    ? 'color:' + ink + '!important;background-color:' + paper + '!important;'
    : ''
  const css =
    (preview
      ? ':host{display:block;color:var(--text);background:var(--surface);padding:20px 24px;' +
        readable +
        '}'
      : '') +
    text +
    ',' +
    heading +
    '{font-family:"' +
    font +
    '",Verdana,sans-serif!important;line-height:' +
    leading +
    '!important;letter-spacing:' +
    tracking +
    'em!important;word-spacing:' +
    spacing +
    'em!important;text-align:start!important;text-transform:none!important;hyphens:none!important;overflow-wrap:anywhere!important;white-space:normal!important;' +
    readable +
    '}' +
    text +
    '{font-size:' +
    size +
    'px!important;}' +
    heading +
    '{font-size:max(' +
    size +
    'px,1.2em)!important;}' +
    heading +
    ':is(h1,[aria-level="1"]){font-size:max(' +
    Math.ceil(size * 1.55) +
    'px,1.65em)!important;}' +
    heading +
    ':is(h2,[aria-level="2"]){font-size:max(' +
    Math.ceil(size * 1.28) +
    'px,1.4em)!important;}' +
    text +
    ':is(p,blockquote,dd,figcaption,[role="paragraph"]){max-inline-size:' +
    width +
    '!important;margin-inline:auto!important;margin-block:0.8em!important;}' +
    (preview ? text + '{margin-block:0!important;}' : '') +
    text +
    inline +
    ',' +
    heading +
    inline +
    '{font-family:inherit!important;font-size:inherit!important;letter-spacing:inherit!important;word-spacing:inherit!important;line-height:inherit!important;text-transform:none!important;' +
    (ink
      ? 'color:inherit!important;background-color:transparent!important;'
      : '') +
    '}' +
    text +
    ' a[href]' +
    skip +
    ',' +
    heading +
    ' a[href]' +
    skip +
    '{text-decoration:underline!important;text-underline-offset:.16em!important;' +
    (ink ? 'color:' + link + '!important;' : '') +
    '}'
  const sheet = previous || new CSSStyleSheet()
  sheet.replaceSync(css)
  if (!sheet.cssRules.length) return false
  if (!root.adoptedStyleSheets.includes(sheet))
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet]
  root[sheetId] = sheet
  return true
}
