// Windows notifications for widgets (timers, Pomodoro). Scheduled in main, so they still arrive after
// the new tab that started them is closed; kept in a file so they survive a restart while pending.
import { Notification } from 'electron'
import { JsonStore, dataPath } from '../store'
import { settings } from '../settings'
import { findInstance } from './boards'
import { offscreen } from '../testmode'

export interface Scheduled {
  key: string
  at: number
  title: string
  body: string
}

let store: JsonStore<{ items: Scheduled[] }> | null = null
const file = () =>
  (store ??= new JsonStore(dataPath('widget-notify.json'), (raw) => {
    const items = Array.isArray((raw as { items?: unknown })?.items) ? ((raw as { items: unknown[] }).items as Scheduled[]) : []
    return { items: items.filter((x) => x && typeof x.key === 'string' && typeof x.at === 'number' && typeof x.title === 'string' && typeof x.body === 'string').slice(0, 50) }
  }))
const timers = new Map<string, NodeJS.Timeout>()

/** Is this kind of notification switched on (Settings › New Tab › Widget notifications)? Keys are "<widget id>:<purpose>". */
function allowed(key: string): boolean {
  const type = findInstance(key.split(':')[0])?.type
  const n = settings.value.newTab.notify
  return type === 'timer' ? n.timers : type === 'pomodoro' ? n.pomodoro : type === 'deadlines' ? n.deadlines : !!type
}
let onClick: () => void = () => {}

export function show(title: string, body: string): void {
  // Off-screen tests record what would have shown instead of putting it on the screen.
  if (offscreen) {
    const g = globalThis as { __vxNotes?: { title: string; body: string }[] }
    ;(g.__vxNotes ??= []).push({ title, body })
    return
  }
  if (!Notification.isSupported()) return
  const n = new Notification({ title: title.slice(0, 80), body: body.slice(0, 200), silent: false })
  n.on('click', () => onClick())
  n.show()
}

function arm(s: Scheduled): void {
  clearTimeout(timers.get(s.key))
  const fire = () => {
    timers.delete(s.key)
    file().data.items = file().data.items.filter((x) => x.key !== s.key)
    file().save(0)
    if (allowed(s.key)) show(s.title, s.body)
  }
  const wait = s.at - Date.now()
  // Late by more than 10 minutes (Vertex was closed): say nothing rather than surprise later.
  if (wait < -10 * 60_000) {
    file().data.items = file().data.items.filter((x) => x.key !== s.key)
    return
  }
  timers.set(s.key, setTimeout(fire, Math.max(0, Math.min(wait, 2 ** 31 - 1))))
}

/** Schedule (or replace) a notification. `key` is per widget instance and purpose. */
export function schedule(s: Scheduled): void {
  const items = file().data.items.filter((x) => x.key !== s.key)
  if (items.length >= 50) return
  file().data.items = [...items, s]
  file().save(0)
  arm(s)
}

export function cancel(keyPrefix: string): void {
  for (const [k, t] of timers) {
    if (!k.startsWith(keyPrefix)) continue
    clearTimeout(t)
    timers.delete(k)
  }
  file().data.items = file().data.items.filter((x) => !x.key.startsWith(keyPrefix))
  file().save(0)
}

export function initNotify(click: () => void): void {
  onClick = click
  for (const s of file().data.items) arm(s)
  file().save(0)
}
