/**
 * The user-agent Vertex sends to websites: the standard Chromium one, without Electron's extra
 * "Electron/x" and "<app>/<version>" tokens. Google (and some other sites) refuse sign-in from
 * browsers that identify as Electron, since that usually means an embedded app window rather than a
 * real browser. The Chrome version is reduced to its major number, as Chrome itself does, so the
 * exact build isn't exposed for fingerprinting.
 */
export function cleanUserAgent(ua: string): string {
  return ua
    .replace(/\s(?!(?:Chrome|Safari|AppleWebKit|Mobile)\/)[A-Za-z][\w.-]*\/\S+/g, '')
    .replace(/Chrome\/(\d+)\.[\d.]+/, 'Chrome/$1.0.0.0')
    .replace(/\s{2,}/g, ' ')
    .trim()
}
