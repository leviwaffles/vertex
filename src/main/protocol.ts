// The vertex:// scheme. Serves ONLY Vertex's own bundled UI files (and the user's background images
// to internal pages). Paths are resolved and checked so "../" tricks can never reach other files.
import { net, protocol, type Session } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import { INTERNAL_PAGES } from '@shared/url'
import { dataPath } from './store'
import { thumbFile } from './widgets/thumbs'

export const SCHEME = 'vertex'
const UI_HOSTS = new Set<string>(['chrome', 'overlay', 'aipanel', 'widgetbox', ...INTERNAL_PAGES])

/** Must run before app 'ready'. */
export function registerSchemePrivileges(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true } }
  ])
}

const rendererDir = () => path.join(__dirname, '../renderer')
const devUrl = () => process.env['ELECTRON_RENDERER_URL']

const htmlFor = (host: string) =>
  host === 'chrome' || host === 'overlay' || host === 'aipanel' ? `${host}/index.html` : host === 'widgetbox' ? 'sandbox/index.html' : `pages/${host}/index.html`

const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: vertex: crx:; " +
  "font-src 'self'; connect-src 'self'; media-src 'self' blob:; frame-src 'none'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"

/** The new tab may frame widget boxes (and nothing else). */
// The new tab frames widget boxes and, for the Embed widget, web pages (each in its own sandboxed frame).
const NEWTAB_CSP = CSP.replace("frame-src 'none'", 'frame-src vertex://widgetbox https: http:')

/**
 * Widget boxes run custom code: scripts from the box itself plus eval for the user's code, and no
 * network of any kind (connect, images, fonts, media, frames, workers, forms all closed). The page is
 * framed sandboxed (opaque origin) by the new tab only.
 */
const BOX_CSP =
  "default-src 'none'; script-src vertex://widgetbox 'unsafe-eval'; style-src vertex://widgetbox 'unsafe-inline'; img-src data: blob:; " +
  "font-src vertex://widgetbox data:; connect-src 'none'; media-src 'none'; frame-src 'none'; child-src 'none'; worker-src 'none'; object-src 'none'; " +
  "base-uri 'none'; form-action 'none'; frame-ancestors vertex://newtab"

const cspFor = (host: string) => (host === 'reader' ? READER_CSP : host === 'newtab' ? NEWTAB_CSP : host === 'widgetbox' ? BOX_CSP : CSP)

/**
 * Reader mode shows an article's images from the web inside a sandboxed frame (no scripts, no
 * same-origin access), so it needs web images and a srcdoc frame; scripts stay locked to Vertex's own.
 */
const READER_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https: http:; " +
  "font-src 'self'; connect-src 'self'; media-src https:; frame-src 'self' about:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"

/** Resolve `rel` inside `root`; returns null if it would escape the root. */
export function safeJoin(root: string, rel: string): string | null {
  let decoded: string
  try {
    decoded = decodeURIComponent(rel)
  } catch {
    return null
  }
  if (decoded.includes('\0')) return null
  const full = path.resolve(root, '.' + path.posix.normalize('/' + decoded.replace(/\\/g, '/')))
  const rootResolved = path.resolve(root)
  return full === rootResolved || full.startsWith(rootResolved + path.sep) ? full : null
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json'
}

/** Read a file straight from disk (not via file://, which the security filter blocks for pages). */
async function serveFile(file: string, extra: Record<string, string> = {}): Promise<Response> {
  const body = await fs.promises.readFile(file)
  const type = MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream'
  return new Response(body, { status: 200, headers: { 'content-type': type, 'x-content-type-options': 'nosniff', ...extra } })
}

const notFound = () => new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain' } })
/** The request names a page that isn't Vertex's own (no Referer/Origin at all is normal here). */
function fromWeb(request: Request): boolean {
  const ref = request.headers.get('referer') || request.headers.get('origin') || request.referrer || ''
  return ref !== '' && ref !== 'about:client' && !ref.startsWith('vertex://')
}

const forbidden = () => new Response('Forbidden', { status: 403, headers: { 'content-type': 'text/plain' } })

async function handle(request: Request): Promise<Response> {
  const url = new URL(request.url)
  const host = url.hostname

  // User background images, photo sets and page thumbnails: Vertex pages only. That's enforced where
  // the request starts (security.ts cancels any vertex: subresource a web page asks for), because
  // requests reach this handler without a Referer. A request that does name a non-Vertex page is refused.
  if (host === 'bg') {
    if (fromWeb(request)) return forbidden()
    const file = safeJoin(dataPath('backgrounds'), url.pathname)
    if (!file || !fs.existsSync(file)) return notFound()
    // Readable (not just showable) by the new tab: its glass draws the picture.
    return serveFile(file, { 'access-control-allow-origin': 'vertex://newtab' })
  }

  // Page thumbnails (Jump back in): Vertex pages only, like backgrounds.
  if (host === 'thumb') {
    if (fromWeb(request)) return forbidden()
    const file = thumbFile(url.pathname.replace(/^\/|\.jpg$/g, ''))
    if (!file || !fs.existsSync(file)) return notFound()
    return serveFile(file)
  }

  if (!UI_HOSTS.has(host)) return notFound()
  const rel = url.pathname === '/' || url.pathname === '' ? '/' + htmlFor(host) : url.pathname

  const dev = devUrl()
  if (dev) {
    // Development: proxy to the Vite dev server (hot reload).
    const target = new URL(rel + url.search, dev)
    const res = await net.fetch(target.toString())
    return res
  }

  const file = safeJoin(rendererDir(), rel)
  if (!file || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return notFound()
  if (file.endsWith('.html')) return serveFile(file, { 'content-security-policy': cspFor(host) })
  // A widget box has an opaque origin, so its module scripts and styles load as CORS requests from
  // origin "null". Only box requests get the header (web pages can't request vertex:// at all).
  if (host === 'widgetbox' && request.headers.get('origin') === 'null') return serveFile(file, { 'access-control-allow-origin': 'null' })
  return serveFile(file)
}

export function handleProtocol(ses: Session): void {
  if (!ses.protocol.isProtocolHandled(SCHEME)) {
    ses.protocol.handle(SCHEME, (req) =>
      handle(req).catch((err) => {
        console.error('[vertex://] failed', req.url, err)
        return new Response('Error', { status: 500 })
      })
    )
  }
}
