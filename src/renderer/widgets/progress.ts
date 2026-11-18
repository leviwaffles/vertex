// Progress: how much of the day, week, month, year (or your own range) has gone, as bars or dot grids.
import { h } from '../common/dom'
import type { WidgetContext, WidgetHandle } from './api'
import { parseLocal } from './lib-time'
import './styles/time.css'

type S = { day: boolean; week: boolean; month: boolean; year: boolean; ranges: { label: string; from: string; to: string }[]; look: 'bars' | 'dots' }

interface Span {
  label: string
  start: Date
  end: Date
  /** Units for the dot grid (hours, days…). */
  units: number
}

export function spans(now: Date, s: S, weekStart: 'monday' | 'sunday'): Span[] {
  const y = now.getFullYear()
  const m = now.getMonth()
  const d = now.getDate()
  const out: Span[] = []
  if (s.day) out.push({ label: 'Day', start: new Date(y, m, d), end: new Date(y, m, d + 1), units: 24 })
  if (s.week) {
    const back = (now.getDay() - (weekStart === 'monday' ? 1 : 0) + 7) % 7
    out.push({ label: 'Week', start: new Date(y, m, d - back), end: new Date(y, m, d - back + 7), units: 7 })
  }
  if (s.month) out.push({ label: now.toLocaleDateString(undefined, { month: 'long' }), start: new Date(y, m, 1), end: new Date(y, m + 1, 1), units: new Date(y, m + 1, 0).getDate() })
  if (s.year) out.push({ label: String(y), start: new Date(y, 0, 1), end: new Date(y + 1, 0, 1), units: 52 })
  for (const r of s.ranges) {
    const a = parseLocal(r.from)
    const b = parseLocal(r.to)
    if (!a || !b || b <= a) continue
    const end = new Date(b.getFullYear(), b.getMonth(), b.getDate() + 1)
    const days = Math.round((end.getTime() - a.getTime()) / 86400_000)
    out.push({ label: r.label || 'Range', start: a, end, units: days <= 120 ? days : Math.ceil(days / 7) })
  }
  return out
}

export const fraction = (now: Date, sp: Span): number => Math.min(1, Math.max(0, (now.getTime() - sp.start.getTime()) / (sp.end.getTime() - sp.start.getTime())))

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wprog')
  ctx.el.append(root)
  const draw = (now: Date) => {
    const s = ctx.settings as S
    const list = spans(now, s, ctx.globals().weekStart)
    if (!list.length) {
      root.replaceChildren()
      ctx.state.empty('Pick what to show in this widget’s settings')
      return
    }
    ctx.state.ready()
    root.className = `wprog ${s.look}`
    root.replaceChildren(
      ...list.map((sp) => {
        const f = fraction(now, sp)
        const pct = Math.floor(f * 100)
        const head = h('div.head', h('span.l', sp.label), h('span.p.wk-num', `${pct}%`))
        if (s.look === 'dots') {
          const done = Math.floor(f * sp.units)
          const grid = h('div.dots', { role: 'img', 'aria-label': `${sp.label}: ${pct}% done` })
          for (let i = 0; i < sp.units; i++) grid.append(h(`i${i < done ? '.on' : i === done ? '.now' : ''}`))
          return h('div.item', head, grid)
        }
        return h('div.item', head, h('div.bar', { role: 'progressbar', 'aria-valuenow': String(pct), 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-label': sp.label }, h('div.fill', { style: `width:${(f * 100).toFixed(2)}%` })))
      })
    )
  }
  let stop = ctx.every(60_000, draw, { align: 'minute', immediate: true })
  return {
    update: () => {
      stop()
      stop = ctx.every(60_000, draw, { align: 'minute', immediate: true })
    }
  }
}
