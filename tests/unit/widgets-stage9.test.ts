import { describe, expect, it } from 'vitest'
import { addNote, addTodo, durationText, parseCapture, parseDuration, startTimer, timerBusy } from '../../src/shared/widgets/capture'
import { dueAt, planReminders, remindAt, remindersFor } from '../../src/shared/widgets/reminders'
import { defaultSettings, DEFAULT_SHORTCUTS } from '../../src/shared/defaults'
import { normalizeSettings } from '../../src/shared/settings'
import { findConflicts } from '../../src/shared/shortcuts'
import { SETTINGS_INDEX } from '../../src/shared/settings-index'
import { widgetDef } from '../../src/shared/widgets/catalog'

let n = 0
const id = (p: string) => `${p}${++n}`

describe('quick capture', () => {
  it('reads durations', () => {
    const min = 60_000
    expect(parseDuration('10m')).toBe(10 * min)
    expect(parseDuration('1h30m')).toBe(90 * min)
    expect(parseDuration('1 h 30 min')).toBe(90 * min)
    expect(parseDuration('90s')).toBe(90_000)
    expect(parseDuration('25')).toBe(25 * min)
    expect(parseDuration('1.5h')).toBe(90 * min)
    expect(parseDuration('1:30')).toBe(90_000)
    expect(parseDuration('1:00:00')).toBe(60 * min)
    for (const bad of ['', 'm', 'soon', '10x', '0', '25h', '-5m', '1:75']) expect(parseDuration(bad), bad).toBeNull()
  })
  it('reads captures, and leaves ordinary searches alone', () => {
    expect(parseCapture('todo buy milk')).toEqual({ kind: 'todo', text: 'buy milk' })
    expect(parseCapture('To-do: call Ana')).toEqual({ kind: 'todo', text: 'call Ana' })
    expect(parseCapture('note ideas for Friday')).toEqual({ kind: 'note', text: 'ideas for Friday' })
    expect(parseCapture('timer 10m')).toEqual({ kind: 'timer', ms: 600_000 })
    for (const plain of ['todo', 'notes app', 'timer', 'timer app', 'notebook', 'buy milk todo', '']) expect(parseCapture(plain), plain).toBeNull()
    expect(durationText(5_430_000)).toBe('1 h 30 min 30 s')
    expect(durationText(45_000)).toBe('45 s')
  })
  it('adds to-dos to the open list, above finished ones, keeping everything else', () => {
    const d = { lists: [{ id: 'a', name: 'Home', tasks: [{ id: '1', text: 'x', done: false }, { id: '2', text: 'y', done: true }] }, { id: 'b', name: 'Work', tasks: [] }], active: 'a' }
    const out = addTodo(d, 'milk', id) as typeof d
    expect(out.lists[0].tasks.map((t) => t.text)).toEqual(['x', 'milk', 'y'])
    expect(out.lists[1]).toEqual(d.lists[1])
    expect(d.lists[0].tasks).toHaveLength(2)
    expect((addTodo(null, 'first', id) as typeof d).lists[0].tasks[0].text).toBe('first')
    expect((addTodo({ lists: 'junk' }, 'first', id) as typeof d).lists).toHaveLength(1)
  })
  it('adds notes as a tab, or into the one note shown', () => {
    const d = { notes: [{ id: 'a', text: 'old' }], active: 'a' }
    const tab = addNote(d, 'new', true, id) as typeof d
    expect(tab.notes.map((x) => x.text)).toEqual(['old', 'new'])
    expect(tab.active).toBe(tab.notes[1].id)
    expect((addNote(d, 'new', false, id) as typeof d).notes).toEqual([{ id: 'a', text: 'old\nnew' }])
    expect((addNote({ text: 'legacy' }, 'new', true, id) as typeof d).notes.map((x) => x.text)).toEqual(['legacy', 'new'])
    expect((addNote({ notes: [{ id: 'a', text: '  ' }], active: 'a' }, 'new', true, id) as typeof d).notes).toEqual([{ id: 'a', text: 'new' }])
    const full = { notes: Array.from({ length: 30 }, (_, i) => ({ id: `n${i}`, text: 'x' })), active: 'n0' }
    expect((addNote(full, 'new', true, id) as typeof d).notes).toHaveLength(30)
  })
  it('starts timers without touching a running or paused one, and keeps the stopwatch', () => {
    expect(timerBusy({ timer: { endAt: 2000, left: null } }, 1000)).toBe(true)
    expect(timerBusy({ timer: { endAt: null, left: 500 } }, 1000)).toBe(true)
    expect(timerBusy({ timer: { endAt: 500, left: null } }, 1000)).toBe(false)
    expect(timerBusy(null, 1000)).toBe(false)
    const t = startTimer({ sw: { startAt: 5, acc: 1, laps: [1] } }, 60_000, 1000) as { mode: string; timer: { endAt: number }; sw: unknown }
    expect(t).toMatchObject({ mode: 'timer', timer: { total: 60_000, endAt: 61_000 }, sw: { startAt: 5, acc: 1, laps: [1] } })
  })
})

describe('deadline reminders', () => {
  const at = (y: number, mo: number, d: number, h = 0, m = 0) => new Date(y, mo - 1, d, h, m).getTime()
  it('picks the reminder time', () => {
    expect(dueAt('2026-12-05')).toBe(at(2026, 12, 5, 23, 59))
    expect(dueAt('nope')).toBeNull()
    expect(remindAt('2026-12-05', 'day')).toBe(at(2026, 12, 4, 9))
    expect(remindAt('2026-12-05', 'morning')).toBe(at(2026, 12, 5, 9))
    expect(remindAt('2026-12-05T14:00', 'hour')).toBe(at(2026, 12, 5, 13))
    // Due before 9:00: an hour before instead of after it's due.
    expect(remindAt('2026-12-05T08:00', 'morning')).toBe(at(2026, 12, 5, 7))
    expect(remindAt('2026-12-01', 'day')).toBe(at(2026, 11, 30, 9))
    expect(remindAt('2026-12-05', 'off')).toBeNull()
  })
  it('lists open deadlines only and survives junk', () => {
    const r = remindersFor('w1', [{ id: 'a', title: 'Essay', due: '2026-12-05T10:00', tag: 'History' }, { id: 'b', title: 'Done', due: '2026-12-05', done: true }, { id: 'c', title: 'No date', due: '' }, null, 'x', { id: 4 }], 'day')
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ key: 'w1:a:2026-12-05T10:00', title: 'Essay' })
    expect(r[0].body).toMatch(/^Due .+ · History$/)
    expect(remindersFor('w1', 'junk', 'day')).toEqual([])
  })
  it('fires once, late ones until they’re past due, and knows when to look next', () => {
    const r = (key: string, t: number, due: number) => ({ key, at: t, due, title: key, body: '' })
    const all = [r('late', 10, 1000), r('past', 10, 50), r('soon', 200, 1000), r('later', 300, 1000)]
    const p = planReminders(all, new Set(), 100)
    expect(p.fire.map((x) => x.key)).toEqual(['late'])
    expect(p.next).toBe(200)
    expect(planReminders(all, new Set(['late']), 100).fire).toEqual([])
    expect(planReminders([], new Set(), 100)).toEqual({ fire: [], next: null })
  })
})

describe('stage 9 settings', () => {
  it('old settings gain the new ones; bad values fall back', () => {
    const old = JSON.parse(JSON.stringify(defaultSettings()))
    delete old.newTab.peekKey
    delete old.newTab.notify
    delete old.shortcuts['view.board']
    const s = normalizeSettings(old)
    expect(s.newTab.peekKey).toBe('Backquote')
    expect(s.newTab.notify).toEqual({ timers: true, pomodoro: true, deadlines: true })
    expect(s.shortcuts['view.board']).toBe(DEFAULT_SHORTCUTS['view.board'])
    old.newTab.peekKey = 'KeyA'
    expect(normalizeSettings(old).newTab.peekKey).toBe('Backquote')
    old.newTab.peekKey = ''
    expect(normalizeSettings(old).newTab.peekKey).toBe('')
  })
  it('the board shortcut clashes with nothing', () => {
    expect(findConflicts(DEFAULT_SHORTCUTS)).toEqual(findConflicts(Object.fromEntries(Object.entries(DEFAULT_SHORTCUTS).filter(([k]) => k !== 'view.board'))))
  })
  it('is findable in Settings search, and Deadlines asks before notifying', () => {
    for (const k of ['peek', 'notify', 'overlay', 'capture']) expect(SETTINGS_INDEX.some((x) => x.section === 'newtab' && x.key === k), k).toBe(true)
    expect(widgetDef('deadlines')!.permissions).toEqual(['notifications'])
  })
})
