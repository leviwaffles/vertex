// Hacker News through its public search API (hn.algolia.com, no key): which address to ask for each
// list, and turning the answer into plain stories. Everything from the API is untrusted: titles stay
// text, and only http(s) links are kept. Pure, so it's unit-tested.

export type HnList = 'front' | 'best' | 'new' | 'ask' | 'show' | 'jobs'

export interface HnStory {
  id: string
  title: string
  /** The story's own link (http/https), or '' for Ask HN and text posts. */
  url: string
  domain: string
  points: number
  comments: number
  by: string
  /** ms since epoch */
  time: number
}

export const HN_HOST = 'hn.algolia.com'
export const HN_ITEM = (id: string) => `https://news.ycombinator.com/item?id=${encodeURIComponent(id)}`
const FIELDS = 'title,url,points,num_comments,author,created_at_i,objectID'

/** The search address for a list: one request for the whole list. */
export function hnListUrl(list: HnList, count: number, minPoints = 0, now = Date.now()): string {
  const n = Math.max(1, Math.min(50, Math.round(count)))
  const filters: string[] = []
  if (minPoints > 0) filters.push(`points>=${Math.round(minPoints)}`)
  let path = 'search'
  let tags = 'front_page'
  if (list === 'best') {
    tags = 'story'
    filters.push(`created_at_i>${Math.floor(now / 1000) - 86_400}`)
  } else if (list === 'new') {
    path = 'search_by_date'
    tags = 'story'
  } else if (list === 'ask') {
    path = 'search_by_date'
    tags = 'ask_hn'
  } else if (list === 'show') tags = 'show_hn'
  else if (list === 'jobs') {
    path = 'search_by_date'
    tags = 'job'
  }
  const q = new URLSearchParams({ tags, hitsPerPage: String(n), attributesToRetrieve: FIELDS, attributesToHighlight: '' })
  if (filters.length) q.set('numericFilters', filters.join(','))
  return `https://${HN_HOST}/api/v1/${path}?${q}`
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0)

/** Only real web links; the host without "www.". */
function cleanUrl(v: unknown): { url: string; domain: string } {
  if (typeof v !== 'string' || v.length > 2000) return { url: '', domain: '' }
  try {
    const u = new URL(v)
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return { url: '', domain: '' }
    return { url: u.href, domain: u.hostname.replace(/^www\./, '') }
  } catch {
    return { url: '', domain: '' }
  }
}

/** Stories from a search answer (anything malformed is skipped). Best-of-day is sorted by points. */
export function parseHn(json: unknown, list: HnList): HnStory[] {
  const hits = (json as { hits?: unknown })?.hits
  if (!Array.isArray(hits)) throw new Error('Hacker News sent something unexpected')
  const out: HnStory[] = []
  for (const h of hits) {
    if (!h || typeof h !== 'object') continue
    const o = h as Record<string, unknown>
    const id = typeof o.objectID === 'string' && /^\d{1,12}$/.test(o.objectID) ? o.objectID : ''
    const title = typeof o.title === 'string' ? o.title.replace(/\s+/g, ' ').trim().slice(0, 300) : ''
    if (!id || !title) continue
    out.push({ id, title, ...cleanUrl(o.url), points: num(o.points), comments: num(o.num_comments), by: typeof o.author === 'string' ? o.author.slice(0, 40) : '', time: num(o.created_at_i) * 1000 })
  }
  if (list === 'best') out.sort((a, b) => b.points - a.points)
  return out
}
