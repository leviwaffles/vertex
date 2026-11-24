// Pure checks used by main for the stage 8 widgets: .vxwidget files (untrusted input) and whether a
// site's response headers refuse framing. Kept here so they can be unit-tested without Electron.

export interface CodeFile {
  vertexWidget: 1
  name: string
  html: string
  css: string
  js: string
  hosts: string[]
}

/** A .vxwidget file from disk (untrusted): known fields only, each within limits. */
export function cleanCodeFile(raw: unknown): CodeFile | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (o.vertexWidget !== 1) return null
  const str = (x: unknown, max: number) => (typeof x === 'string' ? x.slice(0, max) : '')
  const hosts = Array.isArray(o.hosts)
    ? o.hosts
        .filter((h): h is string => typeof h === 'string')
        .map((h) => h.trim())
        .filter((h) => {
          try {
            return ['https:', 'http:'].includes(new URL(h).protocol)
          } catch {
            return false
          }
        })
        .slice(0, 10)
    : []
  return { vertexWidget: 1, name: str(o.name, 60), html: str(o.html, 60_000), css: str(o.css, 60_000), js: str(o.js, 60_000), hosts }
}

/** Does a response's headers forbid showing the page in a frame on another site? */
export function refusesFraming(headers: Record<string, string | string[] | undefined>): string | null {
  const get = (k: string) => {
    const e = Object.entries(headers).find(([h]) => h.toLowerCase() === k)
    return e ? (Array.isArray(e[1]) ? e[1].join(',') : (e[1] ?? '')) : ''
  }
  const xfo = get('x-frame-options').toLowerCase()
  if (xfo.includes('deny') || xfo.includes('sameorigin')) return 'This site doesn’t allow being shown inside other pages.'
  const csp = get('content-security-policy')
  const fa = /frame-ancestors([^;]*)/i.exec(csp)?.[1]?.trim()
  if (fa !== undefined && !/(^|\s)(\*|vertex:)(\s|$)/i.test(fa)) return 'This site only allows being shown inside its own pages.'
  return null
}
