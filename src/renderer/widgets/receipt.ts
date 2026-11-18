// Browsing receipt: today's browsing printed like a store receipt. Each site is a line item and the
// time spent is its "price", with dashed dividers, a total and a timestamp. Time is recorded only on
// this device, only while a widget like this one is allowed to, never in private windows; there's an
// off switch in Settings › Privacy and a Clear button here.
import { h } from '../common/dom'
import type { WidgetContext, WidgetHandle } from './api'
import { duration, hm } from './lib-time'
import './styles/browser.css'

type S = { lines: number }
interface Time {
  today: { host: string; ms: number }[]
  days: { date: string; ms: number }[]
  since: string | null
  on: boolean
}

const SAMPLE: Time = {
  today: [
    { host: 'github.com', ms: 5_400_000 },
    { host: 'docs.google.com', ms: 3_100_000 },
    { host: 'youtube.com', ms: 1_900_000 },
    { host: 'wikipedia.org', ms: 840_000 },
    { host: 'news.ycombinator.com', ms: 600_000 }
  ],
  days: [],
  since: null,
  on: true
}

/** "1:32" hours:minutes, the receipt's price column. */
const price = (ms: number) => {
  const m = Math.round(ms / 60_000)
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`
}

export function mount(ctx: WidgetContext): WidgetHandle {
  const paper = h('div.receipt', { role: 'document', 'aria-label': 'Browsing receipt' })
  ctx.el.append(h('div.wreceipt', paper))
  let t: Time | null = null

  const draw = () => {
    if (!t) return
    const s = ctx.settings as S
    const now = new Date()
    const clock = hm(now.getHours(), now.getMinutes(), ctx.globals().hour24)
    const lines = t.today.slice(0, s.lines)
    const rest = t.today.slice(s.lines)
    const total = t.today.reduce((a, b) => a + b.ms, 0)
    const restMs = rest.reduce((a, b) => a + b.ms, 0)
    ctx.state.ready()
    paper.replaceChildren(
      h('div.hd', h('div.shop', 'VERTEX'), h('div', 'BROWSING RECEIPT'), h('div', now.toLocaleDateString(undefined, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' }).toUpperCase())),
      h('div.dash'),
      ...(lines.length ? lines.map((l) => h('div.li', h('span.it', l.host), h('span.dots'), h('span.pr', price(l.ms)))) : [h('div.li.none', t.on ? 'Nothing yet today' : 'Recording is off')]),
      rest.length ? h('div.li', h('span.it', `${rest.length} more site${rest.length === 1 ? '' : 's'}`), h('span.dots'), h('span.pr', price(restMs))) : '',
      h('div.dash'),
      h('div.li.tot', h('span.it', 'TOTAL'), h('span.dots'), h('span.pr', price(total))),
      h('div.li.small', h('span.it', `${t.today.length} SITES`), h('span'), h('span.pr', duration(total).toUpperCase())),
      h('div.dash'),
      h('div.ft', `${clock.text}${clock.ampm ? ' ' + clock.ampm : ''} · THANK YOU FOR BROWSING`),
      h('div.ft.tiny', 'Kept only on this device'),
      ctx.preview ? '' : h('button.clear', { type: 'button', onclick: () => void clear() }, 'Clear')
    )
  }
  const clear = async () => {
    await ctx.sys('siteTime.clear')
    await load()
  }
  const load = async () => {
    if (ctx.preview) {
      t = SAMPLE
      return draw()
    }
    if (!(await ctx.permission('tracking'))) {
      paper.replaceChildren()
      ctx.state.empty('The receipt needs to record time on sites (only on this device)', { label: 'Allow', run: () => void load() })
      return
    }
    t = await ctx.sys<Time>('siteTime.get')
    draw()
  }
  void load().catch(() => ctx.state.error('Couldn’t read today’s browsing', () => void load()))
  ctx.every(60_000, () => void load().catch(() => {}), { align: 'minute', immediate: false })
  return { update: draw, show: () => void load().catch(() => {}) }
}
