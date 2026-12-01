// Deadlines: tasks and assignments sorted by due date, tagged by class or category. Urgency shows as
// accent intensity: faint far off, stronger as the date nears, full when it's due or overdue. Open
// deadlines are published on the bus so Calendar can mark their days.
import { h } from '../common/dom'
import { icons } from '../common/icons'
import type { WidgetContext, WidgetHandle } from './api'
import { CH_DEADLINES, type DeadlinesPayload } from './channels'
import { ask, itemId } from './lib-form'
import { parseLocal } from './lib-time'
import './styles/focus.css'

type S = { remind: 'day' | 'morning' | 'hour' | 'off'; showDone: boolean; calendar: boolean; soon: '1' | '3' | '7' | '14' }
export interface Deadline {
  id: string
  title: string
  /** YYYY-MM-DD (end of that day) or YYYY-MM-DDTHH:MM. */
  due: string
  tag: string
  done: boolean
}
type Data = { items: Deadline[] }

const DAY = 86400_000

/** When it's due, as a time. A date alone means the end of that day. */
export function dueTime(due: string): number {
  const d = parseLocal(due)
  if (!d) return Infinity
  return due.includes('T') ? d.getTime() : new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59).getTime()
}

/** 0 (far off) to 1 (due or overdue), rising over the "urgent within" window. */
export function urgency(due: number, now: number, soonDays: number): number {
  const left = due - now
  if (left <= 0) return 1
  const win = soonDays * DAY
  if (left >= win) return 0
  return 1 - left / win
}

/** "in 3 days", "in 5 h", "today", "2 days late". */
export function relDue(due: number, now: number): string {
  const ms = due - now
  const a = Math.abs(ms)
  if (ms < 0) {
    if (a < 3600_000) return 'just now'
    if (a < DAY) return `${Math.round(a / 3600_000)} h late`
    const n = Math.round(a / DAY)
    return n === 1 ? '1 day late' : `${n} days late`
  }
  if (a < 3600_000) return `in ${Math.max(1, Math.round(a / 60_000))} min`
  if (a < DAY) return `in ${Math.round(a / 3600_000)} h`
  const n = Math.round(a / DAY)
  return n === 1 ? 'tomorrow' : `in ${n} days`
}

/** A stable accent for a tag (the same class always gets the same color). */
export function tagAccent(tag: string): 1 | 2 | 3 {
  let n = 0
  for (const c of tag.toLowerCase()) n = (n * 31 + c.charCodeAt(0)) >>> 0
  return ((n % 3) + 1) as 1 | 2 | 3
}

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wdead')
  ctx.el.append(root)
  let d: Data = { items: [] }
  let filter = ''
  const s = () => ctx.settings as S

  const publish = () => {
    const items = s().calendar ? d.items.filter((x) => !x.done && Number.isFinite(dueTime(x.due))).map((x) => ({ title: x.title, due: dueTime(x.due), tag: x.tag || undefined })) : []
    ctx.bus.emit<DeadlinesPayload>(CH_DEADLINES, { items })
  }
  const save = () => {
    ctx.data.set(d)
    publish()
    draw()
  }

  const edit = async (x: Deadline | null) => {
    const tags = [...new Set(d.items.map((i) => i.tag).filter(Boolean))]
    const r = await ask(
      x ? 'Edit deadline' : 'New deadline',
      [
        { key: 'title', label: 'What’s due', type: 'text', value: x?.title ?? '', max: 120, required: true, placeholder: 'Essay draft' },
        { key: 'due', label: 'Due', type: 'datetime-local', value: x ? (x.due.includes('T') ? x.due : `${x.due}T23:59`) : '' },
        { key: 'tag', label: tags.length ? `Class or category (yours: ${tags.slice(0, 5).join(', ')})` : 'Class or category', type: 'text', value: x?.tag ?? filter, max: 24, placeholder: 'History' }
      ],
      { ok: x ? 'Save' : 'Add', extra: x ? { label: 'Delete', danger: true, value: 'delete' } : undefined }
    )
    if (!r) return
    if (r.__extra === 'delete' && x) {
      d = { items: d.items.filter((i) => i.id !== x.id) }
      return save()
    }
    const title = r.title.trim().slice(0, 120)
    if (!title) return
    const due = /^\d{4}-\d\d-\d\dT23:59$/.test(r.due) ? r.due.slice(0, 10) : /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(r.due) ? r.due : ''
    const tag = r.tag.trim().slice(0, 24)
    // Reminders come from Vertex itself (main); ask once, the first time one would be needed.
    if (due && s().remind !== 'off' && !ctx.preview) void ctx.permission('notifications')
    d = x ? { items: d.items.map((i) => (i.id === x.id ? { ...i, title, due, tag } : i)) } : { items: [...d.items, { id: itemId('d'), title, due, tag, done: false }].slice(0, 300) }
    save()
  }

  const draw = () => {
    const now = Date.now()
    const soon = Number(s().soon) || 3
    const tags = [...new Set(d.items.filter((x) => !x.done || s().showDone).map((x) => x.tag).filter(Boolean))].sort()
    if (filter && !tags.includes(filter)) filter = ''
    const items = d.items
      .filter((x) => (s().showDone || !x.done) && (!filter || x.tag === filter))
      .sort((a, b) => Number(a.done) - Number(b.done) || dueTime(a.due) - dueTime(b.due))
    const head = h(
      'div.wk-head',
      tags.length
        ? h('div.dtags.grow', h(`button.dtag${filter ? '' : '.on'}`, { type: 'button', onclick: () => ((filter = ''), draw()) }, 'All'), ...tags.map((t) => h(`button.dtag${filter === t ? '.on' : ''}`, { type: 'button', style: `--tc:var(--accent-${tagAccent(t)});--otc:var(--on-accent-${tagAccent(t)})`, onclick: () => ((filter = t), draw()) }, t)))
        : h('span.grow.wk-sub', items.length ? `${items.filter((x) => !x.done).length} to go` : ''),
      h('button.wk-icon', { type: 'button', title: 'New deadline', 'aria-label': 'New deadline', html: icons.plus, onclick: () => void edit(null) })
    )
    if (!items.length) {
      root.replaceChildren(head, h('div.hempty', h('div.wk-sub', d.items.length ? 'Nothing here.' : 'No deadlines. Lucky you.'), d.items.length ? null : h('button.wk-btn', { type: 'button', onclick: () => void edit(null) }, h('span', { html: icons.plus }), 'Add a deadline')))
      return
    }
    root.replaceChildren(
      head,
      h(
        'div.wk-list',
        ...items.map((x) => {
          const t = dueTime(x.due)
          const u = x.done ? 0 : Number.isFinite(t) ? urgency(t, now, soon) : 0
          const when = Number.isFinite(t) ? new Date(t) : null
          return h(
            `div.drow${x.done ? '.done' : ''}${u >= 1 ? '.over' : ''}`,
            { style: `--u:${Math.round(12 + u * 88)}%` },
            h('button.dcheck', { type: 'button', 'aria-pressed': String(x.done), title: x.done ? 'Not done' : 'Done', 'aria-label': `${x.title}: ${x.done ? 'done' : 'mark done'}`, html: icons.check, onclick: () => ((d = { items: d.items.map((i) => (i.id === x.id ? { ...i, done: !i.done } : i)) }), save()) }),
            h(
              'button.dbody',
              { type: 'button', title: 'Edit', onclick: () => void edit(x) },
              h('span.dt', x.title),
              h('span.dmeta', x.tag ? h('span.dchip', { style: `--tc:var(--accent-${tagAccent(x.tag)})` }, x.tag) : null, when ? h('span.wk-sub', when.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + (x.due.includes('T') ? ` ${when.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}` : '')) : h('span.wk-sub', 'No date'))
            ),
            when && !x.done ? h('span.drel', relDue(t, now)) : null
          )
        })
      )
    )
  }

  if (ctx.preview) {
    const day = (n: number) => {
      const t = new Date(Date.now() + n * DAY)
      return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`
    }
    d = { items: [
      { id: 'a', title: 'Lab report', due: day(1), tag: 'Chemistry', done: false },
      { id: 'b', title: 'Essay draft', due: day(4), tag: 'History', done: false },
      { id: 'c', title: 'Problem set 6', due: day(9), tag: 'Maths', done: false }
    ] }
    draw()
    return { update: draw }
  }
  if (ctx.private) {
    ctx.state.empty('Hidden in private windows')
    return {}
  }
  ctx.state.loading()
  void ctx.data.get<Data>().then((v) => {
    if (v && Array.isArray(v.items)) d = v
    ctx.state.ready()
    publish()
    draw()
  }, () => ctx.state.error('Couldn’t load your deadlines.'))
  ctx.data.watch<Data>((v) => {
    if (v && Array.isArray(v.items)) {
      d = v
      publish()
      draw()
    }
  })
  ctx.every(60_000, () => draw(), { align: 'minute' })
  return {
    update: () => {
      publish()
      draw()
    },
    unmount: () => ctx.bus.emit<DeadlinesPayload>(CH_DEADLINES, { items: [] })
  }
}
