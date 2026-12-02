// Hacker News: the front page (or best today, newest, Ask HN, Show HN, jobs) from news.ycombinator.com,
// through its public search API. Click a title for the story, the comment count for the discussion.
// Stories you've opened are dimmed (kept per widget, never in private windows).
import { h, relTime } from '../common/dom'
import type { WidgetContext, WidgetHandle } from './api'
import { HN_ITEM, hnListUrl, parseHn, type HnList, type HnStory } from './lib-hn'
import './styles/info.css'

type S = { list: HnList; count: number; minPoints: string; numbers: boolean; every: string }
type Data = { seen: string[] }

const LABEL: Record<HnList, string> = { front: 'Front page', best: 'Best today', new: 'Newest', ask: 'Ask HN', show: 'Show HN', jobs: 'Jobs' }

const SAMPLE: HnStory[] = [
  { id: '1', title: 'Show HN: A tiny database that fits in a QR code', url: 'https://example.com/qr-db', domain: 'example.com', points: 412, comments: 133, by: 'ada', time: Date.now() - 3 * 3600_000 },
  { id: '2', title: 'The unreasonable effectiveness of plain text', url: 'https://example.org/plain-text', domain: 'example.org', points: 287, comments: 96, by: 'grace', time: Date.now() - 5 * 3600_000 },
  { id: '3', title: 'Ask HN: What did you build this year?', url: '', domain: '', points: 198, comments: 341, by: 'linus', time: Date.now() - 8 * 3600_000 },
  { id: '4', title: 'Restoring a 1970s minicomputer, one board at a time', url: 'https://example.net/mini', domain: 'example.net', points: 150, comments: 41, by: 'ken', time: Date.now() - 11 * 3600_000 }
]

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.whn')
  ctx.el.append(root)
  let stories: HnStory[] = []
  let seen = new Set<string>()
  const s = () => ctx.settings as S
  const remember = (id: string) => {
    if (ctx.preview || ctx.private || seen.has(id)) return
    seen.add(id)
    ctx.data.set({ seen: [...seen].slice(-1000) } satisfies Data)
    draw()
  }

  const draw = () => {
    root.className = `whn${s().numbers ? ' numbered' : ''}`
    const head = h('div.wk-head', h('span.grow.hnlist', LABEL[s().list] ?? LABEL.front), h('span.wk-sub', 'Hacker News'))
    if (!stories.length) {
      root.replaceChildren(head, h('div.hempty.wk-sub', 'No stories right now.'))
      return
    }
    root.replaceChildren(
      head,
      h(
        'ol.wk-list.hnitems',
        ...stories.map((st, i) => {
          const link = st.url || HN_ITEM(st.id)
          const discuss = HN_ITEM(st.id)
          const meta = [`${st.points} point${st.points === 1 ? '' : 's'}`, st.time ? relTime(st.time) : '', st.by ? `by ${st.by}` : ''].filter(Boolean).join(' · ')
          const open = (e: MouseEvent, url: string) => {
            if (ctx.preview) return e.preventDefault()
            remember(st.id)
            if (e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
              e.preventDefault()
              ctx.open(url, true)
            }
          }
          return h(
            `li.hnitem${seen.has(st.id) ? '.seen' : ''}`,
            s().numbers ? h('span.hnrank', `${i + 1}`) : null,
            h(
              'div.hnbody',
              h('a.hnt', { href: link, title: st.title, onclick: (e: MouseEvent) => open(e, link), onauxclick: () => remember(st.id) }, st.title, st.domain ? h('span.hnd', ` (${st.domain})`) : null),
              h('div.wk-sub.hnm', h('span.hnmeta', meta), h('a.hnc', { href: discuss, title: 'Open the discussion', 'aria-label': `${st.comments} comments on “${st.title}”`, onclick: (e: MouseEvent) => open(e, discuss), onauxclick: () => remember(st.id) }, `${st.comments} comment${st.comments === 1 ? '' : 's'}`))
            )
          )
        })
      )
    )
  }

  const load = async () => {
    if (ctx.preview) {
      stories = SAMPLE.slice(0, Math.max(1, Math.min(SAMPLE.length, s().count)))
      return draw()
    }
    const r = await ctx.fetch(hnListUrl(s().list, s().count, Number(s().minPoints) || 0), { ttl: 5 * 60_000, maxBytes: 3_000_000 })
    stories = parseHn(r.json(), s().list)
    ctx.state.ready()
    draw()
    if (r.stale) ctx.state.offline(r.fetchedAt)
  }

  if (ctx.preview) {
    void load()
    return { update: () => void load() }
  }
  let stop = () => {}
  const start = () => (stop = ctx.refresh(load, { every: (Number(s().every) || 15) * 60_000 }))
  if (ctx.private) start()
  else
    void ctx.data.get<Data>().then((d) => {
      seen = new Set(Array.isArray(d?.seen) ? d!.seen.filter((x): x is string => typeof x === 'string').slice(-1000) : [])
      start()
    })
  ctx.data.watch<Data>((d) => {
    if (Array.isArray(d?.seen)) {
      seen = new Set(d.seen)
      draw()
    }
  })
  return {
    update: () => {
      stop()
      start()
    }
  }
}
