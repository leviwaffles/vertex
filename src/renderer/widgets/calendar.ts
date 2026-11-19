// Calendar: a month grid with today highlighted. Days with Agenda events or Deadlines get dots (from
// the board's shared channels); click a day to see what's on it. Arrows move between months.
import { h } from '../common/dom'
import { icons } from '../common/icons'
import type { WidgetContext, WidgetHandle } from './api'
import { CH_AGENDA, CH_DEADLINES, type AgendaPayload, type DeadlinesPayload } from './channels'
import { dayKey, hm, isoWeek, weekNumber } from './lib-time'
import './styles/time.css'

type S = { weeks: boolean }
interface DayItem {
  title: string
  time: string
  kind: 'event' | 'deadline'
  accent: 1 | 2 | 3
}

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wcal')
  ctx.el.append(root)
  let shown = new Date()
  shown.setDate(1)
  let picked: string | null = null
  let agenda: AgendaPayload | undefined = ctx.bus.peek<AgendaPayload>(CH_AGENDA)
  let deadlines: DeadlinesPayload | undefined = ctx.bus.peek<DeadlinesPayload>(CH_DEADLINES)

  const itemsByDay = (): Map<string, DayItem[]> => {
    const m = new Map<string, DayItem[]>()
    const h24 = ctx.globals().hour24
    const add = (k: string, it: DayItem) => (m.get(k) ?? m.set(k, []).get(k)!).push(it)
    for (const e of agenda?.events ?? []) {
      // Multi-day events mark every day they cover.
      const start = new Date(e.start)
      const end = new Date(Math.max(e.end - 1, e.start))
      for (let d = new Date(start.getFullYear(), start.getMonth(), start.getDate()); d <= end; d.setDate(d.getDate() + 1)) {
        const t = hm(start.getHours(), start.getMinutes(), h24)
        add(dayKey(d), { title: e.title, time: e.allDay ? 'All day' : `${t.text}${t.ampm ? ' ' + t.ampm : ''}`, kind: 'event', accent: e.accent })
      }
    }
    for (const dl of deadlines?.items ?? []) {
      const d = new Date(dl.due)
      const t = hm(d.getHours(), d.getMinutes(), h24)
      add(dayKey(d), { title: dl.title, time: `Due ${t.text}${t.ampm ? ' ' + t.ampm : ''}`, kind: 'deadline', accent: 3 })
    }
    return m
  }

  const draw = () => {
    const s = ctx.settings as S
    const g = ctx.globals()
    const today = dayKey()
    const byDay = itemsByDay()
    const y = shown.getFullYear()
    const mo = shown.getMonth()
    const first = new Date(y, mo, 1)
    const lead = (first.getDay() - (g.weekStart === 'monday' ? 1 : 0) + 7) % 7
    const start = new Date(y, mo, 1 - lead)
    const weekdayNames = Array.from({ length: 7 }, (_, i) => new Date(2024, 0, (g.weekStart === 'monday' ? 1 : 7) + i).toLocaleDateString(undefined, { weekday: 'narrow' }))

    const head = h(
      'div.wk-head',
      h('button.wk-icon', { type: 'button', 'aria-label': 'Previous month', html: icons.back, onclick: () => ((shown = new Date(y, mo - 1, 1)), (picked = null), draw()) }),
      h('button.title.grow', { type: 'button', title: 'Back to this month', onclick: () => ((shown = new Date()), shown.setDate(1), (picked = null), draw()) }, first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })),
      h('button.wk-icon', { type: 'button', 'aria-label': 'Next month', html: icons.forward, onclick: () => ((shown = new Date(y, mo + 1, 1)), (picked = null), draw()) })
    )
    const grid = h('div.grid', { role: 'grid', 'aria-label': first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }), style: `--cols:${s.weeks ? 8 : 7}` })
    if (s.weeks) grid.append(h('div.wd.wn', '#'))
    for (const n of weekdayNames) grid.append(h('div.wd', n))
    const rows = Math.ceil((lead + new Date(y, mo + 1, 0).getDate()) / 7)
    for (let r = 0; r < rows; r++) {
      if (s.weeks) {
        const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + r * 7 + (g.weekStart === 'sunday' ? 1 : 0))
        grid.append(h('div.wn', String(g.weekStart === 'monday' ? isoWeek(d) : weekNumber(d, g.weekStart))))
      }
      for (let c = 0; c < 7; c++) {
        const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + r * 7 + c)
        const k = dayKey(d)
        const items = byDay.get(k) ?? []
        const cls = ['day', d.getMonth() !== mo ? 'out' : '', k === today ? 'today' : '', k === picked ? 'picked' : ''].filter(Boolean).join('.')
        const dots = items.length ? h('span.dots', ...[...new Set(items.map((i) => (i.kind === 'deadline' ? 'd' : String(i.accent))))].slice(0, 3).map((a) => h(a === 'd' ? 'i.d' : `i.a${a}`))) : null
        grid.append(
          h(
            `button.${cls}`,
            {
              type: 'button',
              role: 'gridcell',
              'aria-label': `${d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}${items.length ? `, ${items.length} item${items.length === 1 ? '' : 's'}` : ''}`,
              'aria-current': k === today ? 'date' : undefined,
              onclick: () => {
                picked = picked === k ? null : k
                draw()
              }
            },
            String(d.getDate()),
            dots
          )
        )
      }
    }
    const parts: (HTMLElement | null)[] = [head, grid]
    if (picked) {
      const items = byDay.get(picked) ?? []
      const [py, pm, pd] = picked.split('-').map(Number)
      parts.push(
        h(
          'div.detail',
          h('div.wk-sub', new Date(py, pm - 1, pd).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })),
          items.length ? h('div.wk-list', ...items.map((i) => h('div.wk-row', h(`i.mark.${i.kind === 'deadline' ? 'd' : 'a' + i.accent}`), h('span.t', i.title), h('span.s', i.time)))) : h('div.wk-sub', 'Nothing on this day')
        )
      )
    }
    root.replaceChildren(...parts.filter((x): x is HTMLElement => !!x))
  }

  ctx.bus.on<AgendaPayload>(CH_AGENDA, (v) => ((agenda = v), draw()))
  ctx.bus.on<DeadlinesPayload>(CH_DEADLINES, (v) => ((deadlines = v), draw()))
  // Redraw at midnight so "today" moves on.
  ctx.every(60_000, () => {
    if (root.dataset.day !== dayKey()) {
      root.dataset.day = dayKey()
      draw()
    }
  }, { align: 'minute', immediate: false })
  root.dataset.day = dayKey()
  draw()
  return { update: draw }
}
