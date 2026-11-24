// RSS 2.0 / RSS 1.0 (RDF) / Atom → plain items. Parsed as XML with DOMParser (an inert document:
// nothing in it runs or loads). Only text comes out: titles and summaries have their HTML tags removed
// and entities decoded, and links must be http(s).

export interface FeedItem {
  id: string
  title: string
  link: string
  date: number
  summary: string
  source: string
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', copy: '©', reg: '®', trade: '™' }

/** HTML → one line of plain text (tags dropped, entities decoded, spaces collapsed). */
export function plainText(html: string, max = 400): string {
  const text = html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === '#') {
        const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
        return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''
      }
      return NAMED[e.toLowerCase()] ?? m
    })
    .replace(/\s+/g, ' ')
    .trim()
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text
}

export function safeLink(href: string | null | undefined, base: string): string {
  if (!href) return ''
  try {
    const u = new URL(href.trim(), base)
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : ''
  } catch {
    return ''
  }
}

const first = (el: Element, names: string[]): Element | null => {
  for (const n of names) {
    const found = [...el.children].find((c) => c.localName === n)
    if (found) return found
  }
  return null
}
const txt = (el: Element, names: string[]) => first(el, names)?.textContent?.trim() ?? ''

export function parseFeed(xml: string, url: string, sourceName = ''): { title: string; items: FeedItem[] } {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  if (doc.getElementsByTagName('parsererror').length) throw new Error('That address isn’t an RSS or Atom feed')
  const root = doc.documentElement
  const atom = root.localName === 'feed'
  const channel = atom ? root : (first(root, ['channel']) ?? root)
  const title = sourceName || plainText(txt(channel, ['title']), 60) || new URL(url).hostname
  const entries = atom ? [...root.children].filter((c) => c.localName === 'entry') : [...(root.localName === 'RDF' ? root.children : channel.children)].filter((c) => c.localName === 'item')
  const items = entries.slice(0, 100).map((e) => {
    let link = ''
    if (atom) {
      const links = [...e.children].filter((c) => c.localName === 'link')
      const alt = links.find((l) => !l.getAttribute('rel') || l.getAttribute('rel') === 'alternate') ?? links[0]
      link = safeLink(alt?.getAttribute('href'), url)
    } else link = safeLink(txt(e, ['link']) || first(e, ['guid'])?.textContent, url)
    const dateText = txt(e, ['published', 'updated', 'pubDate', 'date'])
    const date = Date.parse(dateText) || 0
    const summary = plainText(txt(e, ['summary', 'description', 'content', 'encoded']), 300)
    const t = plainText(txt(e, ['title']), 200) || summary.slice(0, 80) || '(untitled)'
    const id = (txt(e, ['id', 'guid']) || link || t).slice(0, 300)
    return { id, title: t, link, date, summary, source: title }
  })
  return { title, items }
}

/** Newest first across feeds, without duplicates (same link or id). */
export function mergeFeeds(lists: FeedItem[][], max: number): FeedItem[] {
  const seen = new Set<string>()
  const all: FeedItem[] = []
  for (const it of lists.flat().sort((a, b) => b.date - a.date)) {
    const k = it.link || it.id
    if (seen.has(k)) continue
    seen.add(k)
    all.push(it)
    if (all.length >= max) break
  }
  return all
}
