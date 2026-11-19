// To-do: several lists, due dates, repeating tasks, drag to reorder and a Done section. Finishing a
// repeating task files a copy under Done and moves the task to its next date.
import { h } from '../common/dom'
import { icons } from '../common/icons'
import type { WidgetContext, WidgetHandle } from './api'
import { dayKey } from './lib-time'
import { ask, confirmAsk, itemId } from './lib-form'
import './styles/focus.css'

type Repeat = '' | 'daily' | 'weekdays' | 'weekly' | 'monthly'
export interface Task {
  id: string
  text: string
  done: boolean
  /** YYYY-MM-DD or ''. */
  due: string
  repeat: Repeat
  doneAt?: number
}
interface List {
  id: string
  name: string
  tasks: Task[]
}
interface Data {
  lists: List[]
  active: string
}
type S = { showDone: boolean; sort: 'manual' | 'due'; clearAfter: 'never' | 'day' | 'week' }

const REPEATS: { value: Repeat; label: string }[] = [
  { value: '', label: 'Doesn’t repeat' },
  { value: 'daily', label: 'Every day' },
  { value: 'weekdays', label: 'Every weekday' },
  { value: 'weekly', label: 'Every week' },
  { value: 'monthly', label: 'Every month' }
]

const fresh = (): Data => {
  const id = itemId('l')
  return { lists: [{ id, name: 'To-do', tasks: [] }], active: id }
}

const parseDay = (k: string): Date | null => {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(k)
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null
}

/** The next date a repeating task is due, after `from` (its due date, or today if it had none). */
export function nextDue(repeat: Repeat, due: string, today = new Date()): string {
  const base = parseDay(due) ?? new Date(today.getFullYear(), today.getMonth(), today.getDate())
  const d = new Date(base)
  const step = () => {
    if (repeat === 'daily') d.setDate(d.getDate() + 1)
    else if (repeat === 'weekdays') {
      do d.setDate(d.getDate() + 1)
      while (d.getDay() === 0 || d.getDay() === 6)
    } else if (repeat === 'weekly') d.setDate(d.getDate() + 7)
    else if (repeat === 'monthly') {
      const day = base.getDate()
      d.setDate(1)
      d.setMonth(d.getMonth() + 1)
      d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()))
    }
  }
  step()
  // An overdue repeating task skips ahead to its next date from today, not a date that's already gone.
  const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  let guard = 0
  while (d < t0 && guard++ < 400) step()
  return dayKey(d)
}

/** "Today", "Tomorrow", "Mon", "3 Dec"; and how urgent it is. */
export function dueLabel(due: string, now = new Date()): { text: string; state: 'over' | 'today' | 'soon' | 'later' } {
  const d = parseDay(due)
  if (!d) return { text: '', state: 'later' }
  const t0 = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const days = Math.round((d.getTime() - t0.getTime()) / 86400_000)
  if (days < 0) return { text: days === -1 ? 'Yesterday' : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }), state: 'over' }
  if (days === 0) return { text: 'Today', state: 'today' }
  if (days === 1) return { text: 'Tomorrow', state: 'soon' }
  if (days < 7) return { text: d.toLocaleDateString(undefined, { weekday: 'short' }), state: 'soon' }
  return { text: d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' }), state: 'later' }
}

/** Finish or reopen a task. A repeating task leaves a finished copy and moves to its next date. */
export function toggleTask(tasks: Task[], id: string, now = new Date()): Task[] {
  const t = tasks.find((x) => x.id === id)
  if (!t) return tasks
  if (t.done) return tasks.map((x) => (x.id === id ? { ...x, done: false, doneAt: undefined } : x))
  if (t.repeat) {
    const copy: Task = { ...t, id: itemId('t'), done: true, doneAt: now.getTime(), repeat: '' }
    return [...tasks.map((x) => (x.id === id ? { ...x, due: nextDue(t.repeat, t.due, now) } : x)), copy]
  }
  return tasks.map((x) => (x.id === id ? { ...x, done: true, doneAt: now.getTime() } : x))
}

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wtodo')
  ctx.el.append(root)
  let d: Data = fresh()
  let openDone = false
  const s = () => ctx.settings as S
  const list = () => d.lists.find((l) => l.id === d.active) ?? d.lists[0]
  const save = () => {
    ctx.data.set(d)
    draw()
  }
  const setTasks = (fn: (t: Task[]) => Task[]) => {
    const l = list()
    d = { ...d, lists: d.lists.map((x) => (x.id === l.id ? { ...x, tasks: fn(x.tasks) } : x)) }
    save()
  }

  /** Finished tasks older than the setting are cleared away. */
  const prune = () => {
    const keep = s().clearAfter === 'day' ? 86400_000 : s().clearAfter === 'week' ? 7 * 86400_000 : 0
    if (!keep) return false
    const cut = Date.now() - keep
    let changed = false
    const lists = d.lists.map((l) => {
      const tasks = l.tasks.filter((t) => !(t.done && (t.doneAt ?? 0) < cut))
      if (tasks.length !== l.tasks.length) changed = true
      return { ...l, tasks }
    })
    if (changed) d = { ...d, lists }
    return changed
  }

  const editTask = async (t: Task) => {
    const r = await ask(
      'Edit task',
      [
        { key: 'text', label: 'Task', type: 'text', value: t.text, max: 300, required: true },
        { key: 'due', label: 'Due', type: 'date', value: t.due },
        { key: 'repeat', label: 'Repeats', type: 'select', value: t.repeat, options: REPEATS }
      ],
      { extra: { label: 'Delete', danger: true, value: 'delete' } }
    )
    if (!r) return
    if (r.__extra === 'delete') return setTasks((ts) => ts.filter((x) => x.id !== t.id))
    const repeat = (REPEATS.find((x) => x.value === r.repeat)?.value ?? '') as Repeat
    setTasks((ts) => ts.map((x) => (x.id === t.id ? { ...x, text: r.text.trim().slice(0, 300) || x.text, due: /^\d{4}-\d\d-\d\d$/.test(r.due) ? r.due : '', repeat } : x)))
  }

  const listMenu = async () => {
    const l = list()
    const r = await ask('List', [{ key: 'name', label: 'Name', type: 'text', value: l.name, max: 40, required: true }], { extra: d.lists.length > 1 ? { label: 'Delete list', danger: true, value: 'delete' } : undefined })
    if (!r) return
    if (r.__extra === 'delete') {
      if (l.tasks.some((t) => !t.done) && !(await confirmAsk(`Delete “${l.name}” and its tasks?`))) return
      const lists = d.lists.filter((x) => x.id !== l.id)
      d = { lists, active: lists[0].id }
      return save()
    }
    d = { ...d, lists: d.lists.map((x) => (x.id === l.id ? { ...x, name: r.name.trim().slice(0, 40) || x.name } : x)) }
    save()
  }

  const addList = async () => {
    const r = await ask('New list', [{ key: 'name', label: 'Name', type: 'text', value: '', max: 40, required: true, placeholder: 'Shopping' }], { ok: 'Add' })
    const name = r?.name?.trim()
    if (!name) return
    const id = itemId('l')
    d = { lists: [...d.lists, { id, name: name.slice(0, 40), tasks: [] }].slice(0, 20), active: id }
    save()
  }

  // ---- drag to reorder (open tasks, manual order) ----
  let dragId: string | null = null
  const dragRow = (row: HTMLElement, t: Task) => {
    if (s().sort !== 'manual' || t.done) return
    row.draggable = true
    row.addEventListener('dragstart', (e) => {
      dragId = t.id
      row.classList.add('dragging')
      e.dataTransfer?.setData('text/plain', t.text)
      if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
    })
    row.addEventListener('dragend', () => {
      dragId = null
      row.classList.remove('dragging')
      root.querySelectorAll('.drop-before,.drop-after').forEach((x) => x.classList.remove('drop-before', 'drop-after'))
    })
    row.addEventListener('dragover', (e) => {
      if (!dragId || dragId === t.id) return
      e.preventDefault()
      const r = row.getBoundingClientRect()
      const after = e.clientY > r.top + r.height / 2
      row.classList.toggle('drop-after', after)
      row.classList.toggle('drop-before', !after)
    })
    row.addEventListener('dragleave', () => row.classList.remove('drop-before', 'drop-after'))
    row.addEventListener('drop', (e) => {
      e.preventDefault()
      const from = dragId
      if (!from || from === t.id) return
      const after = row.classList.contains('drop-after')
      setTasks((ts) => {
        const moving = ts.find((x) => x.id === from)
        if (!moving) return ts
        const rest = ts.filter((x) => x.id !== from)
        const i = rest.findIndex((x) => x.id === t.id)
        rest.splice(after ? i + 1 : i, 0, moving)
        return rest
      })
    })
  }

  const taskRow = (t: Task, now: Date) => {
    const box = h('input.wk-check', { type: 'checkbox', 'aria-label': t.done ? `Reopen “${t.text}”` : `Finish “${t.text}”` }) as HTMLInputElement
    box.checked = t.done
    box.addEventListener('change', () => setTasks((ts) => toggleTask(ts, t.id)))
    const due = t.due ? dueLabel(t.due, now) : null
    const row = h(
      `div.task${t.done ? '.done' : ''}`,
      { dataset: { id: t.id } },
      box,
      h('button.tx', { type: 'button', title: 'Edit', onclick: () => void editTask(t) }, t.text),
      t.repeat ? h('span.rep', { title: REPEATS.find((r) => r.value === t.repeat)?.label, html: icons.reload }) : null,
      due && !t.done ? h(`span.due.${due.state}`, due.text) : null
    )
    dragRow(row, t)
    return row
  }

  const draw = () => {
    const now = new Date()
    const l = list()
    const open = l.tasks.filter((t) => !t.done)
    if (s().sort === 'due') open.sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'))
    const done = l.tasks.filter((t) => t.done).sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0))
    const input = h('input.wk-input.add', { placeholder: 'Add a task…', 'aria-label': `Add a task to ${l.name}`, maxlength: '300', disabled: ctx.private }) as HTMLInputElement
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !input.value.trim()) return
      const text = input.value.trim()
      setTasks((ts) => [...ts.filter((x) => !x.done), { id: itemId('t'), text, done: false, due: '', repeat: '' }, ...ts.filter((x) => x.done)])
      ;(root.querySelector('input.add') as HTMLInputElement | null)?.focus()
    })
    const tabs =
      d.lists.length > 1
        ? h(
            'div.wk-seg.lists',
            { role: 'tablist' },
            ...d.lists.map((x) =>
              h(`button${x.id === l.id ? '.on' : ''}`, { type: 'button', role: 'tab', 'aria-selected': String(x.id === l.id), onclick: () => ((d = { ...d, active: x.id }), save()) }, x.name, x.tasks.some((t) => !t.done) ? h('span.n', String(x.tasks.filter((t) => !t.done).length)) : null)
            )
          )
        : h('div.grow.lname', l.name)
    root.replaceChildren(
      h('div.wk-head', tabs, h('span.grow'), h('button.wk-icon', { type: 'button', title: 'Rename or delete this list', 'aria-label': 'List options', html: icons.more, onclick: () => void listMenu() }), h('button.wk-icon', { type: 'button', title: 'New list', 'aria-label': 'New list', html: icons.plus, onclick: () => void addList() })),
      input,
      h(
        'div.wk-list.tasks',
        ...(open.length ? open.map((t) => taskRow(t, now)) : [h('div.wk-sub.none', l.tasks.length ? 'All done.' : 'Nothing to do yet.')]),
        s().showDone && done.length
          ? h(
              'details.donebox',
              { open: openDone, ontoggle: (e: Event) => (openDone = (e.target as HTMLDetailsElement).open) },
              h('summary.wk-sub', `Done (${done.length})`),
              ...done.slice(0, 100).map((t) => taskRow(t, now)),
              h('button.wk-btn.clear', { type: 'button', onclick: () => setTasks((ts) => ts.filter((x) => !x.done)) }, 'Clear finished')
            )
          : null
      )
    )
  }

  if (ctx.preview) {
    const id = itemId('l')
    const today = dayKey()
    d = {
      lists: [{ id, name: 'To-do', tasks: [
        { id: 'a', text: 'Finish the reading', done: false, due: today, repeat: '' },
        { id: 'b', text: 'Water the plants', done: false, due: '', repeat: 'weekly' },
        { id: 'c', text: 'Email Sam', done: true, due: '', repeat: '', doneAt: Date.now() }
      ] }],
      active: id
    }
    draw()
    return { update: draw }
  }
  if (ctx.private) {
    ctx.state.empty('Your to-dos are hidden in private windows')
    return {}
  }
  ctx.state.loading()
  void ctx.data.get<Data>().then((v) => {
    if (v && Array.isArray(v.lists) && v.lists.length) d = v
    if (prune()) ctx.data.set(d)
    ctx.state.ready()
    draw()
  }, () => ctx.state.error('Couldn’t load your to-dos.'))
  ctx.data.watch<Data>((v) => {
    if (v && Array.isArray(v.lists) && v.lists.length) {
      d = v
      draw()
    }
  })
  // Due labels ("Today", "Tomorrow") move on at midnight.
  ctx.every(60 * 60_000, () => draw(), { align: 'minute' })
  return { update: () => (prune() && ctx.data.set(d), draw()) }
}
