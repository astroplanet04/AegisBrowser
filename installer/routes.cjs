// Canonical addresses are specified independently of the browser parser.
module.exports = () => {
  const rows = []
  function check(group, label, input, expected) {
    const actual = normalizeAddress(input)
    rows.push([
      group,
      label + ' · ' + JSON.stringify(input),
      actual === expected,
      { expected, actual },
    ])
  }
  const hosts = [
    ['Example.ORG', 'example.org'],
    ['intra.co.uk', 'intra.co.uk'],
    ['BÜCHER.example', 'xn--bcher-kva.example'],
    ['127.0.0.1', '127.0.0.1'],
    ['[::1]', '[::1]'],
    ['localhost', 'localhost'],
    ['a-b.test', 'a-b.test'],
    ['[2001:db8::8]', '[2001:db8::8]'],
  ]
  for (const [host, canonical] of hosts)
    for (const scheme of [
      '',
      '//',
      'https://',
      'http://',
      'HtTpS://',
      'HTTP://',
    ])
      for (const port of [' ', ':443', ':80', ':00081', ':8443', ':65535'])
        for (const [tail, path] of [
          ['', '/'],
          ['/caffè', '/caff%C3%A8'],
          ['?q=x+y', '/?q=x+y'],
          ['/a/../b', '/b'],
          ['#sezione A', '/#sezione%20A'],
          ['/m@il?x=#top', '/m@il?x=#top'],
          ['/a%2Fb', '/a%2Fb'],
          ['/東京', '/%E6%9D%B1%E4%BA%AC'],
        ]) {
          const suffix = port.trim()
          const input = scheme + host + suffix + tail
          check(
            'Destinazioni HTTPS',
            'Apertura',
            input,
            'https://' +
              canonical +
              ({ '': '', ':443': '', ':00081': ':81' }[suffix] ?? suffix) +
              path,
          )
        }
  for (const prefix of ['https://', 'http://', '//', 'HTTPS://'])
    for (const host of [
      'foo.test',
      'a.b.test',
      '127.0.0.1',
      'localhost',
      '[::1]',
      'bücher.test',
    ])
      for (const invalid of [
        'user@',
        '@',
        'x:y@',
        ' bad ',
        '/',
        '?',
        '#',
        'foo\\',
      ])
        for (const path of ['/doc', '?pagina=1', '#inizio']) {
          check(
            'Indirizzi respinti',
            'Senza invio al motore',
            prefix + invalid + host + path,
            '',
          )
        }
  for (const [name, base] of Object.entries({
    Google: 'https://www.google.com/search?q=',
    DuckDuckGo: 'https://duckduckgo.com/?q=',
    Bing: 'https://www.bing.com/search?q=',
  })) {
    engine = name
    for (const query of [
      'piante e fiori',
      'iPhone 16',
      'dov’è',
      '東京',
      'ricette',
      '♫ musica',
      '10% + 15%',
      'città & regioni',
    ])
      for (const op of [
        '',
        'site:example.org ',
        'filetype:pdf ',
        'intitle:guida ',
        '  cerca ',
        'inurl:blog ',
      ])
        for (const extra of ['', ' ora', ' #1', ' / 2026 ']) {
          const term = op + query + extra
          check(
            'Ricerche multilingue',
            name,
            term,
            base + encodeURIComponent(term.trim()),
          )
        }
  }
  return rows
}
