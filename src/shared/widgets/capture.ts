// Quick capture from the command palette: "todo buy milk", "note call Ana", "timer 10m". Pure parsing,
// plus the change each one makes to a widget's saved data (applied in main). Unit-tested.

export type Capture = { kind: 'todo'; text: string } | { kind: 'note'; text: string } | { kind: 'timer'; ms: number }

const MAX_TIMER = 24 * 3600_000

/** "10m", "1h30m", "90s", "1:30" (minutes:seconds), "10" (minutes) → milliseconds. */
export function parseDuration(text: string): number | null {
  const t = text.trim().toLowerCase().replace(/\s+/g, '')
  let ms = 0
  const clock = /^(\d{1,3}):([0-5]\d)(?::([0-5]\d))?$/.exec(t)
  if (clock) ms = clock[3] !== undefined ? (Number(clock[1]) * 3600 + Number(clock[2]) * 60 + Number(clock[3])) * 1000 : (Number(clock[1]) * 60 + Number(clock[2])) * 1000
  else if (/^\d+(\.\d+)?$/.test(t)) ms = Number(t) * 60_000
  else {
    const m = /^(?:(\d+(?:\.\d+)?)h(?:ours?|rs?)?)?(?:(\d+(?:\.\d+)?)m(?:in(?:ute)?s?)?)?(?:(\d+(?:\.\d+)?)s(?:ec(?:ond)?s?)?)?$/.exec(t)
    if (!m || (!m[1] && !m[2] && !m[3])) return null
    ms = Number(m[1] ?? 0) * 3600_000 + Number(m[2] ?? 0) * 60_000 + Number(m[3] ?? 0) * 1000
  }
  ms = Math.round(ms)
  return ms >= 1000 && ms <= MAX_TIMER ? ms : null
}

/** A palette line as a capture, or null when it isn't one. */
export function parseCapture(line: string): Capture | null {
  const m = /^(to-?do|note|timer)(?::\s*|\s+)(.+)$/is.exec(line.trim())
  if (!m) return null
  const rest = m[2].trim()
  if (!rest) return null
  const word = m[1].toLowerCase()
  if (word === 'timer') {
    const ms = parseDuration(rest)
    return ms === null ? null : { kind: 'timer', ms }
  }
  return word === 'note' ? { kind: 'note', text: rest.slice(0, 2000) } : { kind: 'todo', text: rest.slice(0, 300) }
}

/** "10 min", "1 h 30 min", "45 s". */
export function durationText(ms: number): string {
  const s = Math.round(ms / 1000)
  const parts = [Math.floor(s / 3600) ? `${Math.floor(s / 3600)} h` : '', Math.floor((s % 3600) / 60) ? `${Math.floor((s % 3600) / 60)} min` : '', s % 60 ? `${s % 60} s` : '']
  return parts.filter(Boolean).join(' ')
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)

/** Add a task to a To-do widget's data (its open list), above the finished ones. */
export function addTodo(data: unknown, text: string, id: (p: string) => string): unknown {
  const task = { id: id('t'), text, done: false, due: '', repeat: '' }
  const lists = isObj(data) && Array.isArray(data.lists) ? (data.lists as Record<string, unknown>[]).filter(isObj) : []
  if (!lists.length) {
    const lid = id('l')
    return { lists: [{ id: lid, name: 'To-do', tasks: [task] }], active: lid }
  }
  const active = isObj(data) && typeof data.active === 'string' && lists.some((l) => l.id === data.active) ? data.active : lists[0].id
  return {
    ...(data as object),
    active,
    lists: lists.map((l) => {
      if (l.id !== active) return l
      const tasks = Array.isArray(l.tasks) ? (l.tasks as { done?: boolean }[]) : []
      return { ...l, tasks: [...tasks.filter((t) => !t.done), task, ...tasks.filter((t) => t.done)] }
    })
  }
}

/**
 * Add a note to a Notes widget's data: a new tab when the widget shows tabs, otherwise (or when the
 * note showing is empty) into that note, on a new line.
 */
export function addNote(data: unknown, text: string, tabs: boolean, id: (p: string) => string): unknown {
  let notes = isObj(data) && Array.isArray(data.notes) ? (data.notes as { id: string; text: string }[]).filter((n) => isObj(n) && typeof n.id === 'string' && typeof n.text === 'string') : []
  // Data from before tabs: one text.
  if (!notes.length && isObj(data) && typeof data.text === 'string') notes = [{ id: id('n'), text: data.text }]
  const active = isObj(data) && typeof data.active === 'string' && notes.some((n) => n.id === data.active) ? data.active : notes[0]?.id
  const cur = notes.find((n) => n.id === active)
  if (cur && (!cur.text.trim() || !tabs || notes.length >= 30)) {
    const joined = cur.text.trim() ? `${cur.text.replace(/\s+$/, '')}\n${text}` : text
    return { notes: notes.map((n) => (n.id === active ? { ...n, text: joined } : n)), active }
  }
  const nid = id('n')
  return { notes: [...notes, { id: nid, text }], active: nid }
}

/** Is this Timer widget's countdown running or paused part-way? (A capture never replaces one.) */
export const timerBusy = (data: unknown, now: number): boolean =>
  isObj(data) && isObj(data.timer) && ((typeof data.timer.endAt === 'number' && data.timer.endAt > now) || typeof data.timer.left === 'number')

/** Start a countdown in a Timer widget's data (its stopwatch is kept). */
export function startTimer(data: unknown, ms: number, now: number): unknown {
  const sw = isObj(data) && isObj(data.sw) ? data.sw : { startAt: null, acc: 0, laps: [] }
  return { mode: 'timer', timer: { total: ms, endAt: now + ms, left: null, doneAt: null }, sw }
}
