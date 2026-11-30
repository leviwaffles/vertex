// Windows reminders for Deadlines widgets. Kept in main so they arrive with no new tab open. One timer
// waits for the next reminder; what was already shown is remembered in a small file. A deadline added
// after its reminder time has passed is not announced (you just typed it in), but one missed because
// Vertex was closed is shown at the next start, if it isn't past due yet.
import { planReminders, remindersFor, type Remind, type Reminder } from '@shared/widgets/reminders'
import { settings } from '../settings'
import { JsonStore, dataPath } from '../store'
import { boardsDoc, onBoardsChanged, onWidgetData, findInstance, widgetData } from './boards'
import { show } from './notify'
import { hasPermission } from './permissions'

let store: JsonStore<string[]> | null = null
const file = () => (store ??= new JsonStore(dataPath('widget-reminders.json'), (raw) => (Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string').slice(-1000) : [])))
let timer: NodeJS.Timeout | null = null
let soon: NodeJS.Timeout | null = null
/** Reminders planned at the last look (key → time). Null until the first look after starting. */
let planned: Map<string, number> | null = null

function all(): Reminder[] {
  const out: Reminder[] = []
  for (const b of boardsDoc().boards) {
    for (const w of b.widgets) {
      if (w.type !== 'deadlines') continue
      const d = widgetData(w.id) as { items?: unknown } | null
      out.push(...remindersFor(w.id, d?.items, (w.settings.remind as Remind) ?? 'day'))
    }
  }
  return out
}

export function checkReminders(): void {
  if (timer) clearTimeout(timer)
  timer = null
  const list = all()
  const { fire, next } = planReminders(list, new Set(file().data), Date.now())
  // New or moved since the last look, with its reminder time already past: not announced.
  const before = planned
  const ready = fire.filter((r) => !before || before.get(r.key) === r.at)
  const passed = fire.filter((r) => !ready.includes(r))
  const on = settings.value.newTab.notify.deadlines && hasPermission('deadlines', 'notifications')
  if (on) for (const r of ready.slice(0, 5)) show(r.title, r.body)
  // Switched off or not allowed yet: those stay open, so turning it on still tells you what's ahead.
  const closed = [...passed, ...(on ? ready : [])].map((r) => r.key)
  if (closed.length) {
    const alive = new Set(list.map((r) => r.key))
    file().data = [...file().data.filter((k) => alive.has(k)), ...closed]
    file().save()
  }
  planned = new Map(list.map((r) => [r.key, r.at]))
  // Look again at the next reminder, and at least hourly (the clock or the switches can change).
  if (list.length) timer = setTimeout(checkReminders, Math.max(1000, Math.min((next ?? Infinity) - Date.now(), 3600_000)))
}

/** After an edit: wait for it to settle, then re-plan. Nothing before the first look after starting. */
function later(): void {
  if (!planned) return
  if (soon) clearTimeout(soon)
  soon = setTimeout(checkReminders, 1500)
}

export function initDue(): void {
  onWidgetData((id) => findInstance(id)?.type === 'deadlines' && later())
  onBoardsChanged(later)
  // A moment after start, so it doesn't compete with opening the window.
  setTimeout(checkReminders, 8000)
}
