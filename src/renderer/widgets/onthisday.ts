// On this day: events, births or deaths on today's date, from Wikimedia's feed API (free, no key).
// Each line links to its Wikipedia article.
import { h } from '../common/dom'
import type { WidgetContext, WidgetHandle } from './api'
import { safeLink } from './lib-feed'
import './styles/info.css'

type S = { kind: 'selected' | 'events' | 'births' | 'deaths'; count: number }
interface Entry {
  text: string
  year?: number
  pages?: { title: string; content_urls?: { desktop?: { page?: string } } }[]
}

export function otdUrl(kind: S['kind'], now: Date): string {
  const mm = String(now.getMonth() + 1).padStart(2, '0')
  const dd = String(now.getDate()).padStart(2, '0')
  return `https://api.wikimedia.org/feed/v1/wikipedia/en/onthisday/${kind}/${mm}/${dd}`
}

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wotd')
  ctx.el.append(root)
  let entries: Entry[] = []
  let day = ''
  const s = () => ctx.settings as S

  const draw = () => {
    const now = new Date()
    const list = [...entries].sort((a, b) => (b.year ?? 0) - (a.year ?? 0)).slice(0, s().count)
    if (!list.length) return
    root.replaceChildren(
      h('div.wk-sub.otdh', now.toLocaleDateString(undefined, { month: 'long', day: 'numeric' })),
      h(
        'div.wk-list',
        ...list.map((e) => {
          const link = safeLink(e.pages?.[0]?.content_urls?.desktop?.page, 'https://en.wikipedia.org/')
          return h(link ? 'a.otd' : 'div.otd', { href: link || undefined, title: e.pages?.[0]?.title?.replace(/_/g, ' ') }, h('span.oty.wk-num', e.year ? String(e.year) : ''), h('span.otx', e.text))
        })
      )
    )
  }

  const load = async () => {
    const now = new Date()
    if (ctx.preview) {
      entries = [
        { text: 'A comet’s return is observed and recorded for the first time.', year: 1758 },
        { text: 'The first public library in the town opens its doors.', year: 1854 },
        { text: 'A record-breaking flight crosses the ocean without a stop.', year: 1927 }
      ]
      ctx.state.ready()
      return draw()
    }
    day = `${now.getMonth()}-${now.getDate()}`
    const r = await ctx.fetch(otdUrl(s().kind, now), { ttl: 6 * 3600_000, maxBytes: 3_000_000 })
    const j = r.json<Record<string, Entry[]>>()
    entries = (j[s().kind] ?? []).filter((e) => typeof e?.text === 'string')
    if (!entries.length) {
      root.replaceChildren()
      return ctx.state.empty('Nothing listed for today')
    }
    ctx.state.ready()
    draw()
    if (r.stale) ctx.state.offline(r.fetchedAt)
  }
  let stop = ctx.refresh(load)
  // A new day: fetch that day's list.
  ctx.every(60_000, (now) => {
    if (day && day !== `${now.getMonth()}-${now.getDate()}`) {
      stop()
      stop = ctx.refresh(load)
    }
  }, { align: 'minute' })
  return {
    update: () => {
      stop()
      stop = ctx.refresh(load)
    }
  }
}
