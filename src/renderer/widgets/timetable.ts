// Timetable: a weekly schedule (set up in the widget's settings). "Today" lists today's classes with
// the current one highlighted and how long until the next; "The week" draws the days side by side
// with a line at the current time. "Fit the size" picks the week view when the widget is wide enough.
import { h } from '../common/dom'
import type { WidgetContext, WidgetHandle } from './api'
import { hm } from './lib-time'
import './styles/focus.css'

type DayId = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun'
export interface Entry {
  title: string
  day: DayId
  start: string
  end: string
  place: string
  color: 'inherit' | 1 | 2 | 3
}
type S = { entries: Entry[]; view: 'auto' | 'today' | 'week'; weekend: boolean; hour: 'global' | '12' | '24' }

const DAYS: DayId[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const WEEK: DayId[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']

/** "09:30" → 570 minutes; null if it isn't a time. */
export function minutes(t: string): number | null {
  const m = /^(\d{1,2}):(\d\d)$/.exec(t.trim())
  if (!m) return null
  const v = Number(m[1]) * 60 + Number(m[2])
  return Number(m[1]) < 24 && Number(m[2]) < 60 ? v : null
}

interface Slot extends Entry {
  s: number
  e: number
}

export function slots(entries: Entry[]): Slot[] {
  return entries
    .map((x) => ({ ...x, s: minutes(x.start) ?? -1, e: minutes(x.end) ?? -1 }))
    .filter((x) => x.s >= 0 && x.e > x.s && x.title.trim())
    .sort((a, b) => a.s - b.s)
}

/** What's on now and what's next today (next may be on a later day). */
export function nowNext(entries: Entry[], now: Date): { current: Slot | null; next: { slot: Slot; inDays: number } | null } {
  const all = slots(entries)
  const mins = now.getHours() * 60 + now.getMinutes()
  const today = DAYS[now.getDay()]
  const current = all.find((x) => x.day === today && x.s <= mins && mins < x.e) ?? null
  for (let i = 0; i < 7; i++) {
    const day = DAYS[(now.getDay() + i) % 7]
    const n = all.find((x) => x.day === day && (i > 0 || x.s > mins))
    if (n) return { current, next: { slot: n, inDays: i } }
  }
  return { current, next: null }
}

const accentOf = (c: Entry['color']) => (c === 1 || c === 2 || c === 3 ? `var(--accent-${c})` : 'var(--w-accent)')

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wtt')
  ctx.el.append(root)
  let width = 0
  const s = () => ctx.settings as S
  const h24 = () => (s().hour === 'global' ? ctx.globals().hour24 : s().hour === '24')
  const fmt = (m: number) => {
    const t = hm(Math.floor(m / 60), m % 60, h24())
    return t.ampm ? `${t.text} ${t.ampm}` : t.text
  }

  const today = (now: Date) => {
    const all = slots(s().entries)
    const day = DAYS[now.getDay()]
    const list = all.filter((x) => x.day === day)
    const mins = now.getHours() * 60 + now.getMinutes()
    const { current, next } = nowNext(s().entries, now)
    const nextNote = next
      ? next.inDays === 0
        ? `Next: ${next.slot.title} in ${mins < next.slot.s ? fmtGap(next.slot.s - mins) : ''}`
        : `Next: ${next.slot.title}, ${next.inDays === 1 ? 'tomorrow' : new Date(now.getTime() + next.inDays * 86400_000).toLocaleDateString(undefined, { weekday: 'long' })} ${fmt(next.slot.s)}`
      : ''
    return h(
      'div.ttday',
      h('div.wk-head', h('span.grow.wk-sub', now.toLocaleDateString(undefined, { weekday: 'long' })), nextNote ? h('span.wk-sub.ttnext', nextNote) : null),
      list.length
        ? h(
            'div.wk-list',
            ...list.map((x) => {
              const on = x === current || (current && x.s === current.s && x.title === current.title)
              const past = x.e <= mins
              return h(
                `div.ttrow${on ? '.now' : ''}${past ? '.past' : ''}`,
                { style: `--tc:${accentOf(x.color)}` },
                h('span.tttime', fmt(x.s), h('span.wk-sub', fmt(x.e))),
                h('span.ttbar'),
                h('span.ttname', x.title, x.place ? h('span.wk-sub', x.place) : null),
                on ? h('span.ttprog', { style: `--p:${Math.round(((mins - x.s) / (x.e - x.s)) * 100)}%`, title: `${x.e - mins} min left` }) : null
              )
            })
          )
        : h('div.hempty', h('div.wk-sub', 'Nothing on today.'))
    )
  }

  const week = (now: Date) => {
    const all = slots(s().entries)
    const days = WEEK.filter((dd) => s().weekend || (dd !== 'sat' && dd !== 'sun') || all.some((x) => x.day === dd))
    const lo = Math.floor(Math.min(8 * 60, ...all.map((x) => x.s)) / 60) * 60
    const hi = Math.ceil(Math.max(17 * 60, ...all.map((x) => x.e)) / 60) * 60
    const span = hi - lo
    const pos = (m: number) => `${(((m - lo) / span) * 100).toFixed(2)}%`
    const mins = now.getHours() * 60 + now.getMinutes()
    const todayId = DAYS[now.getDay()]
    const hours: HTMLElement[] = []
    for (let m = lo; m <= hi; m += 60) hours.push(h('span.tth', { style: `top:${pos(m)}` }, fmt(m).replace(/:00/, '')))
    return h(
      'div.ttweek',
      { style: `--cols:${days.length}` },
      h('div.ttdays', h('span'), ...days.map((dd) => h(`span.wk-sub${dd === todayId ? '.today' : ''}`, new Date(2024, 0, 1 + WEEK.indexOf(dd)).toLocaleDateString(undefined, { weekday: 'short' })))),
      h(
        'div.ttgrid',
        h('div.tthours', ...hours),
        ...days.map((dd) =>
          h(
            `div.ttcol${dd === todayId ? '.today' : ''}`,
            ...all
              .filter((x) => x.day === dd)
              .map((x) => {
                const on = dd === todayId && x.s <= mins && mins < x.e
                return h(`div.ttblock${on ? '.now' : ''}`, { style: `top:${pos(x.s)};height:calc(${pos(x.e)} - ${pos(x.s)});--tc:${accentOf(x.color)}`, title: `${x.title}${x.place ? ` · ${x.place}` : ''} · ${fmt(x.s)}–${fmt(x.e)}` }, h('b', x.title), x.place ? h('span', x.place) : null)
              }),
            dd === todayId && mins >= lo && mins <= hi ? h('div.ttnow', { style: `top:${pos(mins)}` }) : null
          )
        )
      )
    )
  }

  const draw = (now = new Date()) => {
    if (!slots(s().entries).length) {
      ctx.state.empty('Add your classes in this widget’s settings')
      root.replaceChildren()
      return
    }
    ctx.state.ready()
    const v = s().view === 'auto' ? (width >= 520 && ctx.size() !== 'small' && ctx.size() !== 'tiny' ? 'week' : 'today') : s().view
    root.className = `wtt ${v}`
    root.replaceChildren(v === 'week' ? week(now) : today(now))
  }
  let stop = ctx.every(60_000, draw, { align: 'minute', immediate: true })
  return {
    update: () => {
      stop()
      stop = ctx.every(60_000, draw, { align: 'minute', immediate: true })
    },
    resize: (_s, box) => {
      const was = width >= 520
      width = box.width
      if (was !== width >= 520) draw()
    }
  }
}

function fmtGap(m: number): string {
  if (m < 60) return `${m} min`
  const hh = Math.floor(m / 60)
  const mm = m % 60
  return mm ? `${hh} h ${mm} min` : `${hh} h`
}
