// Reader mode page. The article HTML came from a web page, so it's untrusted: it's sanitized with
// DOMPurify and then shown in a sandboxed frame without scripts or same-origin access, so nothing in it
// can reach Vertex. Theme colors and reading preferences are copied into the frame's own styles.
import DOMPurify from 'dompurify'
import { vx } from '../../common/vx'
import { bootTheme } from '../../common/theme'
import { h, escapeHtml } from '../../common/dom'
import type { ReaderArticle, Settings } from '@shared/types'

const app = document.getElementById('app')!
const params = new URLSearchParams(location.hash.slice(1))
const original = params.get('u') ?? ''
const safeOriginal = /^https?:\/\//.test(original) ? original : ''

const FONTS: Record<Settings['reader']['font'], string> = {
  serif: "Charter, 'Iowan Old Style', Georgia, Cambria, 'Times New Roman', serif",
  sans: "'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif",
  mono: "'IBM Plex Mono', 'Cascadia Mono', Consolas, ui-monospace, monospace"
}
const WIDTHS: Record<Settings['reader']['width'], string> = { narrow: '34em', medium: '40em', wide: '50em' }

// Chromium can fire an <img onerror> (e.g. a broken data: image) while any parser reads the HTML, before
// DOMPurify strips it. This page's CSP (script-src 'self') blocks it; the console logs that block.
function clean(html: string): string {
  return DOMPurify.sanitize(html, {
    FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select', 'iframe', 'frame', 'object', 'embed', 'link', 'meta', 'base', 'svg', 'math'],
    FORBID_ATTR: ['style', 'class', 'id', 'srcset', 'sizes'],
    ALLOW_DATA_ATTR: false
  })
}

function frameDoc(a: ReaderArticle, body: string, s: Settings): string {
  const cs = getComputedStyle(document.documentElement)
  const v = (n: string) => cs.getPropertyValue(n).trim()
  const r = s.reader
  const meta = [a.siteName || hostOf(a.url), `${a.minutes} min read`].filter(Boolean).join(' · ')
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><base target="_blank">
<style>
:root { color-scheme: ${cs.colorScheme || 'light'}; }
html { background: ${v('--bg')}; }
body { margin: 0; padding: 48px 24px 120px; color: ${v('--text')}; font-family: ${FONTS[r.font]}; font-size: ${r.size}px; line-height: 1.7; -webkit-font-smoothing: antialiased; }
main { max-width: ${WIDTHS[r.width]}; margin: 0 auto; }
.meta { color: ${v('--text-2')}; font-size: 0.78em; letter-spacing: .02em; margin-bottom: .6em; }
h1.title { font-size: 1.9em; line-height: 1.2; margin: 0 0 .35em; font-weight: 600; }
.byline { color: ${v('--text-2')}; font-size: .85em; margin-bottom: 2em; padding-bottom: 1.4em; border-bottom: 1px solid ${v('--border')}; }
a { color: ${v('--a-links')}; }
img, video, picture { max-width: 100%; height: auto; border-radius: 6px; }
figure { margin: 1.6em 0; } figcaption { color: ${v('--text-2')}; font-size: .8em; margin-top: .4em; }
pre, code { font-family: 'Cascadia Mono', Consolas, ui-monospace, monospace; font-size: .86em; }
pre { background: ${v('--surface')}; border: 1px solid ${v('--border')}; border-radius: 6px; padding: 12px 14px; overflow-x: auto; line-height: 1.5; }
blockquote { margin: 1.4em 0; padding: .1em 1.1em; border-left: 3px solid ${v('--a-controls') || v('--border')}; color: ${v('--text-2')}; }
table { border-collapse: collapse; width: 100%; font-size: .9em; } td, th { border: 1px solid ${v('--border')}; padding: 6px 8px; }
hr { border: 0; border-top: 1px solid ${v('--border')}; margin: 2em 0; }
h2, h3, h4 { line-height: 1.3; margin: 1.6em 0 .5em; }
::selection { background: ${v('--selection') || 'rgba(108,142,191,.3)'}; }
</style></head><body><main>
<div class="meta">${escapeHtml(meta)}</div>
<h1 class="title">${escapeHtml(a.title)}</h1>
${a.byline ? `<div class="byline">${escapeHtml(a.byline)}</div>` : '<div class="byline"></div>'}
${body}
</main></body></html>`
}

function hostOf(u: string): string {
  try {
    return new URL(u).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

async function main(): Promise<void> {
  let settings!: Settings
  let article: ReaderArticle | null = null
  let body = ''
  let lastDoc = ''
  const frame = h('iframe.rframe', { title: 'Article', sandbox: 'allow-popups allow-popups-to-escape-sandbox' }) as HTMLIFrameElement

  const seg = <T extends string>(path: string, cur: T, opts: [T, string][]) =>
    h('div.seg', ...opts.map(([val, label]) => h(`button${val === cur ? '.on' : ''}`, { onclick: () => vx.invoke('settings.set', path, val) }, label)))

  const render = () => {
    if (!article) return
    const r = settings.reader
    document.title = article.title
    const bar = h(
      'div.rbar',
      h('button.btn.small', { onclick: () => vx.invoke('action.run', 'page.reader'), title: 'Exit reader mode (F9)' }, 'Exit reader'),
      h('span.site', hostOf(article.url)),
      h('div.grow'),
      seg('reader.font', r.font, [['serif', 'Serif'], ['sans', 'Sans'], ['mono', 'Mono']]),
      h('div.seg', h('button', { title: 'Smaller text', onclick: () => vx.invoke('settings.set', 'reader.size', Math.max(14, r.size - 1)) }, 'A−'), h('span.size', `${r.size}`), h('button', { title: 'Larger text', onclick: () => vx.invoke('settings.set', 'reader.size', Math.min(26, r.size + 1)) }, 'A+')),
      seg('reader.width', r.width, [['narrow', 'Narrow'], ['medium', 'Medium'], ['wide', 'Wide']])
    )
    // Only reload the article when how it looks changed (reloading resets your scroll position).
    const doc = frameDoc(article, body, settings)
    if (doc !== lastDoc) {
      lastDoc = doc
      frame.srcdoc = doc
    }
    if (!frame.isConnected) app.replaceChildren(bar, frame)
    else app.firstElementChild!.replaceWith(bar)
  }

  const st = await bootTheme((s) => {
    settings = s.settings
    render()
  })
  settings = st.settings
  article = await vx.invoke('reader.get', params.get('id') ?? '').catch(() => null)
  if (!article) {
    document.title = 'Reader'
    app.replaceChildren(
      h(
        'div.gone',
        h('h1', 'This article isn’t available anymore'),
        h('p', 'Reader mode keeps articles only while Vertex is open.'),
        safeOriginal ? h('p', h('a', { href: safeOriginal }, 'Open the original page')) : null
      )
    )
    return
  }
  body = clean(article.html)
  render()
}

void main()
