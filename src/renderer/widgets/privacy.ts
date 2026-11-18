// Privacy stats: ads and trackers Vertex blocked today, this week and in total, with a two-week sparkline.
import { h } from '../common/dom'
import type { WidgetContext, WidgetHandle } from './api'
import { compact, sparkline } from './lib-ui'
import './styles/browser.css'

type S = { spark: boolean }
interface Stats {
  today: number
  week: number
  total: number
  days: { date: string; n: number }[]
  on: boolean
}

const SAMPLE: Stats = { today: 214, week: 1830, total: 48211, days: [120, 180, 90, 260, 300, 210, 160, 240, 310, 280, 190, 230, 260, 214].map((n, i) => ({ date: String(i), n })), on: true }

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wpriv')
  ctx.el.append(root)
  let st: Stats | null = null

  const draw = () => {
    if (!st) return
    const s = ctx.settings as S
    ctx.state.ready()
    const cell = (n: number, label: string, big = false) => h(`div.cell${big ? '.big' : ''}`, h('div.n.wk-num', compact(n)), h('div.wk-sub', label))
    root.replaceChildren(
      h('div.cells', cell(st.today, 'today', true), cell(st.week, 'this week'), cell(st.total, 'all time')),
      s.spark ? h('div.sp', { html: sparkline(st.days.map((d) => d.n), { fill: true, label: 'Blocked per day, last two weeks' }) }) : '',
      st.on ? '' : h('div.wk-sub.off', 'Ad and tracker blocking is off (Settings › Privacy)')
    )
  }
  const load = async () => {
    st = ctx.preview ? SAMPLE : await ctx.sys<Stats>('privacy.stats')
    draw()
  }
  void load().catch(() => ctx.state.error('Couldn’t read the counts', () => void load()))
  ctx.every(30_000, () => void load().catch(() => {}), { immediate: false })
  return { update: draw, show: () => void load().catch(() => {}) }
}
