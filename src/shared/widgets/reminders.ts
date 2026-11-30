// Deadline reminders: when each open deadline's Windows notification is due. Pure, unit-tested; the
// scheduling itself is in main (widgets/due.ts).

export type Remind = 'off' | 'hour' | 'morning' | 'day'

/** When it's due, as a time (a date alone means the end of that day); null if it has no valid date. */
export function dueAt(due: string): number | null {
  const m = /^(\d{4})-(\d\d)-(\d\d)(?:T(\d\d):(\d\d))?$/.exec(due)
  if (!m) return null
  const t = new Date(+m[1], +m[2] - 1, +m[3], m[4] ? +m[4] : 23, m[5] ? +m[5] : 59).getTime()
  return Number.isFinite(t) ? t : null
}

/** When to remind: an hour before, at 9:00 on the day, or at 9:00 the day before. Always before it's due. */
export function remindAt(due: string, mode: Remind): number | null {
  const t = dueAt(due)
  if (t === null || mode === 'off') return null
  if (mode === 'hour') return t - 3600_000
  const d = new Date(t)
  const nine = new Date(d.getFullYear(), d.getMonth(), d.getDate() - (mode === 'day' ? 1 : 0), 9).getTime()
  // Due before 9:00 that morning: an hour before instead.
  return Math.min(nine, t - 3600_000)
}

export interface Reminder {
  /** Widget, item and date: editing the date makes it a new reminder. */
  key: string
  at: number
  due: number
  title: string
  body: string
}

export function remindersFor(widgetId: string, items: unknown, mode: Remind): Reminder[] {
  if (!Array.isArray(items)) return []
  const out: Reminder[] = []
  for (const x of items.slice(0, 300) as Record<string, unknown>[]) {
    if (!x || typeof x !== 'object' || x.done || typeof x.id !== 'string' || typeof x.title !== 'string' || typeof x.due !== 'string') continue
    const at = remindAt(x.due, mode)
    const due = dueAt(x.due)
    if (at === null || due === null) continue
    const d = new Date(due)
    const day = d.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })
    const time = x.due.includes('T') ? `, ${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}` : ''
    const tag = typeof x.tag === 'string' && x.tag ? ` · ${x.tag}` : ''
    out.push({ key: `${widgetId}:${x.id}:${x.due}`, at, due, title: x.title.slice(0, 80), body: `Due ${day}${time}${tag}`.slice(0, 200) })
  }
  return out
}

/** What to show now and when to look again. Late reminders still count until the deadline itself passes. */
export function planReminders(all: Reminder[], done: ReadonlySet<string>, now: number): { fire: Reminder[]; next: number | null } {
  const open = all.filter((r) => !done.has(r.key) && r.due > now)
  const later = open.filter((r) => r.at > now).map((r) => r.at)
  return { fire: open.filter((r) => r.at <= now), next: later.length ? Math.min(...later) : null }
}
