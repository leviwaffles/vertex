/**
 * The user-agent Vertex sends to websites: the standard Chromium one, without Electron's extra
 * "Electron/x" and "<app>/<version>" tokens. Google (and some other sites) refuse sign-in from
 * browsers that identify as Electron, since that usually means an embedded app window rather than a
 * real browser. The Chrome version is reduced to its major number, as Chrome itself does, so the
 * exact build isn't exposed for fingerprinting.
 */
/**
 * Google's sign-in page (accounts.google.com) still refuses Chromium-based browsers it doesn't
 * recognise, even with a clean user-agent ("This browser or app may not be secure"). For that one
 * host only, Vertex presents as current Firefox and leaves out Chromium's Sec-CH-UA client hints,
 * the approach other Electron browsers use. Every other site sees the normal Chromium identity.
 */
export function isGoogleSignIn(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && u.hostname === 'accounts.google.com'
  } catch {
    return false
  }
}

/** A current Firefox user-agent. Firefox ships every 4 weeks (91 on 2021-08-10); stay one behind. */
export function firefoxUserAgent(now = Date.now()): string {
  const released = 91 + Math.floor((now - Date.UTC(2021, 7, 10)) / (28 * 86_400_000))
  const v = Math.max(140, released - 1)
  return `Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:${v}.0) Gecko/20100101 Firefox/${v}.0`
}

/**
 * The same Chrome as a phone sees it (the reduced user-agent Chrome on Android sends), for embedded pages
 * shown in their mobile version.
 */
export function mobileUserAgent(desktop: string): string {
  const v = desktop.match(/Chrome\/(\d+)/)?.[1] ?? '130'
  return `Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${v}.0.0.0 Mobile Safari/537.36`
}

/** The name the Embed widget gives a frame that should get a page's mobile version. */
export const MOBILE_FRAME = 'vx-embed-mobile'

export function cleanUserAgent(ua: string): string {
  return ua
    .replace(/\s(?!(?:Chrome|Safari|AppleWebKit|Mobile)\/)[A-Za-z][\w.-]*\/\S+/g, '')
    .replace(/Chrome\/(\d+)\.[\d.]+/, 'Chrome/$1.0.0.0')
    .replace(/\s{2,}/g, ' ')
    .trim()
}
