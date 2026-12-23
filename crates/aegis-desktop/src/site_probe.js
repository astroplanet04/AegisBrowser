// Debug-only smoke check. No clicks, form submissions, cookie access or page text in output.
;(() => {
  const has = (selector) => !!document.querySelector(selector)
  const host = location.hostname
  const content = !!document.body && document.body.innerText.trim().length > 20
  const ready = document.readyState === 'complete'
  const consent =
    host.startsWith('consent.') ||
    has(
      'ytd-consent-bump-v2-lightbox, form[action*="consent.google"],form[action*="consent.youtube"]',
    )
  const challenge =
    has('iframe[src*="recaptcha"], .g-recaptcha') ||
    location.pathname.startsWith('/sorry/')
  const ui =
    host === 'www.google.com'
      ? has('textarea[name=q],input[name=q]')
      : host === 'www.youtube.com'
        ? has('ytd-app') &&
          has('input[name=search_query],yt-searchbox,input[role=combobox]')
        : host === 'it.wikipedia.org'
          ? has('#mw-content-text')
          : host === 'github.com' && has('main')
  const errors = []
  if (!content || !ready || !ui || challenge || consent)
    errors.push('Accesso completo non verificato')
  const visibility = document.visibilityState
  const lifecycle = document.readyState
  const feed = has('ytd-rich-grid-renderer, ytd-browse, ytd-page-manager')
  const surface = has(
    'ytd-rich-item-renderer,yt-lockup-view-model,ytd-feed-nudge-renderer,ytd-message-renderer,yt-alert-with-button-renderer',
  )
  return {
    checks: 5,
    ready,
    content,
    ui,
    challenge,
    consent,
    visibility,
    lifecycle,
    feed,
    surface,
    errors,
  }
})()
