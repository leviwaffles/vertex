// The reading list file, validated on load (it's a plain JSON file someone could edit or damage).
import type { ReadingItem } from '../ipc'

const MAX_ITEMS = 500

export function cleanReading(raw: unknown): ReadingItem[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: ReadingItem[] = []
  for (const x of raw.slice(0, MAX_ITEMS)) {
    if (!x || typeof x !== 'object') continue
    const o = x as Record<string, unknown>
    if (typeof o.id !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(o.id) || typeof o.url !== 'string' || !/^https?:\/\//i.test(o.url) || seen.has(o.url)) continue
    seen.add(o.url)
    const item: ReadingItem = { id: o.id, url: o.url.slice(0, 4000), title: typeof o.title === 'string' ? o.title.slice(0, 300) : '', addedAt: typeof o.addedAt === 'number' ? o.addedAt : Date.now() }
    if (typeof o.readAt === 'number') item.readAt = o.readAt
    out.push(item)
  }
  return out
}
