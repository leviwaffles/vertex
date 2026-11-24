// Daily line: a quote or passage for the day, from the built-in public-domain set, your own list, or
// the newest item of a feed. Fixed for the day (the same in every tab) or a new one each tab.
import { h } from '../common/dom'
import type { WidgetContext, WidgetHandle } from './api'
import { QUOTES, type Quote } from './lib-quotes'
import { parseFeed } from './lib-feed'
import './styles/info.css'

type S = { source: 'builtin' | 'mine' | 'feed'; mine: string; url: string; order: 'day' | 'tab'; italic: boolean }

/** "Some words — Author" → text and author (author optional). */
export function parseLines(text: string): Quote[] {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const m = /^(.*?)\s+[—–-]{1,2}\s+([^—–]+)$/.exec(l)
      const unquote = (t: string) => t.replace(/^["“]|["”]$/g, '')
      return m ? { text: unquote(m[1]), by: m[2].trim() } : { text: unquote(l), by: '' }
    })
}

/** Which line: one per calendar day (the same everywhere), or random per tab. */
export function pickIndex(n: number, order: 'day' | 'tab', now: Date, rnd = Math.random()): number {
  if (!n) return 0
  if (order === 'tab') return Math.floor(rnd * n)
  const day = Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400_000)
  return ((day * 7919) % n + n) % n
}

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('figure.wline')
  ctx.el.append(root)
  const rnd = Math.random()
  let feedLine: Quote | null = null
  const s = () => ctx.settings as S

  const draw = () => {
    let q: Quote | null = null
    if (s().source === 'feed') q = feedLine
    else {
      const list = s().source === 'mine' ? parseLines(s().mine) : QUOTES
      if (!list.length) {
        root.replaceChildren()
        ctx.state.empty('Add your lines in this widget’s settings')
        return
      }
      q = list[pickIndex(list.length, s().order, new Date(), rnd)]
    }
    if (!q) return
    ctx.state.ready()
    root.className = `wline${s().italic ? ' it' : ''}`
    root.replaceChildren(h('blockquote', q.text), q.by ? h('figcaption.wk-sub', `— ${q.by}`) : '')
  }

  const loadFeed = async () => {
    if (s().source !== 'feed') return
    if (!s().url) {
      root.replaceChildren()
      ctx.state.empty('Add a feed address in this widget’s settings')
      return
    }
    if (ctx.preview) {
      feedLine = QUOTES[0]
      return draw()
    }
    const r = await ctx.fetch(s().url, { ttl: 60 * 60_000, maxBytes: 3_000_000 })
    const it = parseFeed(r.text, s().url).items.sort((a, b) => b.date - a.date)[0]
    feedLine = it ? { text: it.summary || it.title, by: it.summary ? it.title : '' } : null
    draw()
    if (r.stale) ctx.state.offline(r.fetchedAt)
  }

  let stop = () => {}
  const start = () => {
    stop()
    if (s().source === 'feed') stop = ctx.refresh(loadFeed)
    else {
      stop = ctx.every(60_000, () => s().order === 'day' && draw(), { align: 'minute' })
      draw()
    }
  }
  start()
  return { update: start }
}
