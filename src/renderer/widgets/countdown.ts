// Countdown: time until an event, or days since one. Several events stack as a list; one event gets the
// big number.
import { h } from '../common/dom'
import type { WidgetContext, WidgetHandle } from './api'
import { parseLocal } from './lib-time'
import './styles/time.css'

type S = { events: { title: string; when: string; since: boolean }[]; detail: 'auto' | 'days' | 'full' }

const DAY = 86400_000

/** The next New Year when no date is set. */
function target(when: string, now: Date): Date {
  return parseLocal(when) ?? new Date(now.getFullYear() + 1, 0, 1)
}

export function describe(ms: number, detail: S['detail']): { big: string; unit: string } {
  const a = Math.abs(ms)
  const days = Math.floor(a / DAY)
  const hours = Math.floor((a % DAY) / 3600_000)
  const mins = Math.floor((a % 3600_000) / 60_000)
  if (detail === 'full') return { big: `${days}d ${hours}h ${mins}m`, unit: '' }
  if (detail === 'auto' && a < 2 * DAY) {
    if (a < 3600_000) return { big: String(mins), unit: mins === 1 ? 'minute' : 'minutes' }
    const hh = Math.floor(a / 3600_000)
    return { big: String(hh), unit: hh === 1 ? 'hour' : 'hours' }
  }
  return { big: days.toLocaleString(), unit: days === 1 ? 'day' : 'days' }
}

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wcount')
  ctx.el.append(root)

  const draw = (now: Date) => {
    const s = ctx.settings as S
    const items = s.events.length ? s.events : [{ title: 'New Year', when: '', since: false }]
    const rows = items.map((e) => {
      const t = target(e.when, now)
      const ms = e.since ? now.getTime() - t.getTime() : t.getTime() - now.getTime()
      const past = ms < 0
      const d = describe(ms, s.detail)
      const label = e.title?.trim() || (e.when ? t.toLocaleDateString() : 'New Year')
      const verb = e.since ? (past ? 'starts in' : 'since') : past ? 'ago' : 'until'
      return { label, d, verb, past, since: e.since, date: t }
    })
    root.className = `wcount ${rows.length === 1 ? 'one' : 'many'}`
    if (rows.length === 1) {
      const r = rows[0]
      root.replaceChildren(
        h('div.wk-big', r.d.big),
        h('div.cap', r.d.unit ? `${r.d.unit} ${r.verb} ` : `${r.verb} `, h('b', r.label)),
        h('div.wk-sub', r.date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }))
      )
      return
    }
    root.replaceChildren(
      ...rows.map((r) =>
        h(
          'div.ev',
          h('div.t', r.label, h('div.wk-sub', r.date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: r.date.getFullYear() === now.getFullYear() ? undefined : 'numeric' }))),
          h('div.n', h('span.num', r.d.big), r.d.unit ? h('span.u', ` ${r.d.unit}`) : null, h('div.wk-sub', r.verb))
        )
      )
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
