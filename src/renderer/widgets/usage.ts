// Usage chart: browsing time per day for the last week (the same on-device record as the receipt).
import { h } from '../common/dom'
import type { WidgetContext, WidgetHandle } from './api'
import { duration } from './lib-time'
import { bars } from './lib-ui'
import './styles/browser.css'

interface Time {
  today: { host: string; ms: number }[]
  days: { date: string; ms: number }[]
  on: boolean
}

const SAMPLE_DAYS = [3.2, 4.1, 2.5, 5.0, 3.8, 1.2, 2.9].map((h, i) => ({ date: `2026-01-0${i + 1}`, ms: h * 3600_000 }))

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wusage')
  ctx.el.append(root)

  const draw = (t: Time) => {
    ctx.state.ready()
    const days = t.days
    const labels = days.map((d) => {
      const [y, m, dd] = d.date.split('-').map(Number)
      return new Date(y, m - 1, dd).toLocaleDateString(undefined, { weekday: 'narrow' })
    })
    const total = days.reduce((a, b) => a + b.ms, 0)
    const avg = total / Math.max(1, days.filter((d) => d.ms > 0).length)
    const today = days[days.length - 1]?.ms ?? 0
    root.replaceChildren(
      h('div.wk-head', h('div.grow', h('div.big.wk-num', duration(today)), h('div.wk-sub', 'today')), h('div.right', h('div.wk-num', duration(avg)), h('div.wk-sub', 'daily average'))),
      bars(days.map((d) => d.ms), labels, { highlight: days.length - 1, title: (v) => duration(v) }),
      t.on ? '' : h('div.wk-sub', 'Recording is off (Settings › Privacy)')
    )
  }
  const load = async () => {
    if (ctx.preview) return draw({ today: [], days: SAMPLE_DAYS, on: true })
    if (!(await ctx.permission('tracking'))) {
      root.replaceChildren()
      ctx.state.empty('The chart needs to record time on sites (only on this device)', { label: 'Allow', run: () => void load() })
      return
    }
    draw(await ctx.sys<Time>('siteTime.get'))
  }
  void load().catch(() => ctx.state.error('Couldn’t read your browsing time', () => void load()))
  ctx.every(5 * 60_000, () => void load().catch(() => {}), { immediate: false })
  return { update: () => void load(), show: () => void load().catch(() => {}) }
}
