// Habit tracker: tick habits off each day. "Heat map" shows the chosen habit's last weeks as a grid
// (darker = done, across all habits when none is chosen) with the habit list and streaks below; "This
// week" is a small table to tick any day of the current week.
import { h } from '../common/dom'
import { icons } from '../common/icons'
import type { WidgetContext, WidgetHandle } from './api'
import { dayKey } from './lib-time'
import { ask, itemId } from './lib-form'
import './styles/focus.css'

type S = { weeks: number; look: 'grid' | 'week' }
interface Habit {
  id: string
  name: string
  accent: 1 | 2 | 3
  /** Days it was done (YYYY-MM-DD). */
  days: string[]
}
interface Data {
  habits: Habit[]
  pick?: string
}

const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)

/** Days in a row up to today (or up to yesterday, while today isn't ticked yet). */
export function streak(days: Iterable<string>, now = new Date()): number {
  const set = new Set(days)
  let d = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  if (!set.has(dayKey(d))) d = addDays(d, -1)
  let n = 0
  while (set.has(dayKey(d)) && n < 10_000) {
    n++
    d = addDays(d, -1)
  }
  return n
}

/** Longest run ever. */
export function bestStreak(days: string[]): number {
  const sorted = [...new Set(days)].sort()
  let best = 0
  let run = 0
  let prev: Date | null = null
  for (const k of sorted) {
    const [y, m, dd] = k.split('-').map(Number)
    const d = new Date(y, m - 1, dd)
    run = prev && dayKey(addDays(prev, 1)) === k ? run + 1 : 1
    best = Math.max(best, run)
    prev = d
  }
  return best
}

/** The first day of the week containing `d`. */
const weekStartOf = (d: Date, start: 'monday' | 'sunday') => addDays(d, -((d.getDay() + (start === 'monday' ? 6 : 7)) % 7))

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.whabits')
  ctx.el.append(root)
  let d: Data = { habits: [] }
  const s = () => ctx.settings as S
  const save = () => {
    ctx.data.set(d)
    draw()
  }

  const toggle = (id: string, key: string) => {
    d = {
      ...d,
      habits: d.habits.map((x) => (x.id !== id ? x : { ...x, days: x.days.includes(key) ? x.days.filter((k) => k !== key) : [...x.days, key].sort().slice(-1500) }))
    }
    save()
  }

  const edit = async (x: Habit | null) => {
    const r = await ask(
      x ? 'Edit habit' : 'New habit',
      [
        { key: 'name', label: 'Habit', type: 'text', value: x?.name ?? '', max: 40, required: true, placeholder: 'Read 20 minutes' },
        { key: 'accent', label: 'Color', type: 'select', value: String(x?.accent ?? ((d.habits.length % 3) + 1)), options: [{ value: '1', label: 'Accent 1' }, { value: '2', label: 'Accent 2' }, { value: '3', label: 'Accent 3' }] }
      ],
      { ok: x ? 'Save' : 'Add', extra: x ? { label: 'Delete', danger: true, value: 'delete' } : undefined }
    )
    if (!r) return
    if (r.__extra === 'delete' && x) {
      d = { ...d, habits: d.habits.filter((h2) => h2.id !== x.id), pick: d.pick === x.id ? undefined : d.pick }
      return save()
    }
    const name = r.name.trim().slice(0, 40)
    if (!name) return
    const accent = (Number(r.accent) || 1) as 1 | 2 | 3
    d = x ? { ...d, habits: d.habits.map((h2) => (h2.id === x.id ? { ...h2, name, accent } : h2)) } : { ...d, habits: [...d.habits, { id: itemId('h'), name, accent, days: [] }].slice(0, 20) }
    save()
  }

  const heat = (now: Date) => {
    const weeks = s().weeks
    const ws = ctx.globals().weekStart
    const pick = d.habits.find((x) => x.id === d.pick)
    const shown = pick ? [pick] : d.habits
    const count = new Map<string, number>()
    for (const x of shown) for (const k of x.days) count.set(k, (count.get(k) ?? 0) + 1)
    const end = weekStartOf(now, ws)
    const first = addDays(end, -(weeks - 1) * 7)
    const todayKey = dayKey(now)
    const cols: HTMLElement[] = []
    for (let w = 0; w < weeks; w++) {
      const cells: HTMLElement[] = []
      for (let i = 0; i < 7; i++) {
        const day = addDays(first, w * 7 + i)
        const k = dayKey(day)
        const future = k > todayKey
        const n = count.get(k) ?? 0
        const level = future ? -1 : shown.length ? Math.ceil((n / shown.length) * 4) : 0
        cells.push(h(`i.c.l${level}${k === todayKey ? '.today' : ''}`, { title: future ? '' : `${day.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}: ${pick ? (n ? 'done' : 'not done') : `${n} of ${shown.length}`}` }))
      }
      cols.push(h('div.wcol', ...cells))
    }
    const accent = pick ? `var(--accent-${pick.accent})` : 'var(--w-accent)'
    return h('div.heat', { style: `--hc:${accent};--wk:${weeks}`, role: 'img', 'aria-label': `${pick?.name ?? 'All habits'}, last ${weeks} weeks` }, ...cols)
  }

  const list = (now: Date) => {
    const key = dayKey(now)
    return h(
      'div.wk-list.hlist',
      ...d.habits.map((x) => {
        const done = x.days.includes(key)
        const st = streak(x.days, now)
        return h(
          `div.hrow${d.pick === x.id ? '.picked' : ''}`,
          { style: `--hc:var(--accent-${x.accent});--ohc:var(--on-accent-${x.accent})` },
          h(`button.hcheck${done ? '.on' : ''}`, { type: 'button', 'aria-pressed': String(done), title: done ? 'Done today (click to undo)' : 'Mark done today', 'aria-label': `${x.name}: ${done ? 'done today' : 'not done today'}`, html: icons.check, onclick: () => toggle(x.id, key) }),
          h('button.hname', { type: 'button', title: 'Show this habit in the grid', onclick: () => ((d = { ...d, pick: d.pick === x.id ? undefined : x.id }), save()) }, x.name),
          st ? h('span.hstreak', { title: `Best: ${bestStreak(x.days)} days` }, h('span', { html: icons.flame }), String(st)) : null,
          h('button.wk-icon.hedit', { type: 'button', title: 'Edit', 'aria-label': `Edit ${x.name}`, html: icons.more, onclick: () => void edit(x) })
        )
      })
    )
  }

  const weekTable = (now: Date) => {
    const start = weekStartOf(now, ctx.globals().weekStart)
    const days = Array.from({ length: 7 }, (_, i) => addDays(start, i))
    const todayKey = dayKey(now)
    return h(
      'div.hweek',
      h('div.hwr.head', h('span'), ...days.map((dd) => h(`span.wk-sub${dayKey(dd) === todayKey ? '.today' : ''}`, dd.toLocaleDateString(undefined, { weekday: 'narrow' })))),
      ...d.habits.map((x) =>
        h(
          'div.hwr',
          { style: `--hc:var(--accent-${x.accent});--ohc:var(--on-accent-${x.accent})` },
          h('button.hname', { type: 'button', onclick: () => void edit(x) }, x.name),
          ...days.map((dd) => {
            const k = dayKey(dd)
            const on = x.days.includes(k)
            return h(`button.hcell${on ? '.on' : ''}`, { type: 'button', disabled: k > todayKey, 'aria-pressed': String(on), 'aria-label': `${x.name}, ${dd.toLocaleDateString(undefined, { weekday: 'long' })}`, onclick: () => toggle(x.id, k) })
          })
        )
      )
    )
  }

  const draw = () => {
    const now = new Date()
    const add = h('button.wk-icon', { type: 'button', title: 'New habit', 'aria-label': 'New habit', html: icons.plus, onclick: () => void edit(null) })
    if (!d.habits.length) {
      root.replaceChildren(h('div.hempty', h('div.wk-sub', 'Add a habit to start tracking it.'), h('button.wk-btn', { type: 'button', onclick: () => void edit(null) }, h('span', { html: icons.plus }), 'New habit')))
      return
    }
    const pick = d.habits.find((x) => x.id === d.pick)
    root.replaceChildren(
      h('div.wk-head', h('span.grow.wk-sub', s().look === 'grid' ? (pick ? pick.name : 'All habits') : 'This week'), add),
      ...(s().look === 'grid' ? [heat(now), list(now)] : [weekTable(now)])
    )
  }

  if (ctx.preview) {
    const days = (p: number) => Array.from({ length: 70 }, (_, i) => dayKey(addDays(new Date(), -i))).filter((_, i) => (i * 7 + p) % 10 < 7)
    d = { habits: [{ id: 'a', name: 'Read', accent: 1, days: days(1) }, { id: 'b', name: 'Walk', accent: 2, days: days(4) }, { id: 'c', name: 'Stretch', accent: 3, days: days(8) }] }
    draw()
    return { update: draw }
  }
  if (ctx.private) {
    ctx.state.empty('Hidden in private windows')
    return {}
  }
  ctx.state.loading()
  void ctx.data.get<Data>().then((v) => {
    if (v && Array.isArray(v.habits)) d = v
    ctx.state.ready()
    draw()
  }, () => ctx.state.error('Couldn’t load your habits.'))
  ctx.data.watch<Data>((v) => {
    if (v && Array.isArray(v.habits)) {
      d = v
      draw()
    }
  })
  ctx.every(60 * 60_000, () => draw(), { align: 'minute' })
  return { update: draw }
}
