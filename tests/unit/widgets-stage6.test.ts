import { describe, expect, it } from 'vitest'
import { cleanMembership, copyWithMembers, groupInto, memberIds, removeWidgets, reorderMember, takeOut, topLevel, MAX_MEMBERS } from '../../src/shared/widgets/groups'
import { cleanBoard, newBoard, newInstance, type WidgetInstance } from '../../src/shared/widgets/model'
import { CATALOG, widgetDef } from '../../src/shared/widgets/catalog'
import { defaultsFor, validateSettings, coerceField } from '../../src/shared/widgets/schema'
import { availableStarters } from '../../src/shared/widgets/starters'
import { cleanReading } from '../../src/shared/widgets/readinglist'
import { dueLabel, nextDue, toggleTask, type Task } from '../../src/renderer/widgets/todo'
import { loadNotes, noteTitle, toggleTaskBox } from '../../src/renderer/widgets/notes'
import { trimDays } from '../../src/renderer/widgets/dailyfocus'
import { yearAgoKey } from '../../src/renderer/widgets/oneline'
import { bestStreak, streak } from '../../src/renderer/widgets/habits'
import { dueTime, relDue, tagAccent, urgency } from '../../src/renderer/widgets/deadlines'
import { minutes, nowNext, slots, type Entry } from '../../src/renderer/widgets/timetable'
import { moveCard } from '../../src/renderer/widgets/kanban'
import { hits, simplify } from '../../src/renderer/widgets/doodle'
import { fillIn, partOfDay } from '../../src/renderer/widgets/text'
import { photoIndex, shuffled } from '../../src/renderer/widgets/image'
import { labelFor, tabSet } from '../../src/renderer/widgets/links'
import { blobPath, shapeMarkup } from '../../src/renderer/widgets/shape'
import { dayKey } from '../../src/renderer/widgets/lib-time'

const inst = (id: string, type = 'clock', rect = { x: 0, y: 0, w: 2, h: 2 }, extra: Partial<WidgetInstance> = {}): WidgetInstance => ({ ...newInstance(type, rect), id, rect, ...extra })

describe('catalog: stage 6', () => {
  const types = ['todo', 'notes', 'sticky', 'dailyfocus', 'oneline', 'habits', 'deadlines', 'timetable', 'kanban', 'doodle', 'readinglist', 'snippets', 'text', 'image', 'links', 'divider', 'spacer', 'shape', 'group', 'stack']
  it('has every Focus widget and building block, with valid defaults', () => {
    for (const t of types) {
      const d = widgetDef(t)
      expect(d, t).toBeTruthy()
      // Defaults survive validation unchanged (so a fresh widget is never "corrected").
      expect(validateSettings(d!.settings, defaultsFor(d!.settings))).toEqual(defaultsFor(d!.settings))
      expect(d!.size.min.w).toBeLessThanOrEqual(d!.size.default.w)
      expect(d!.size.default.h).toBeLessThanOrEqual(d!.size.max.h)
    }
    expect(new Set(CATALOG.map((d) => d.type)).size).toBe(CATALOG.length)
  })
  it('personal widgets are hidden in private windows', () => {
    for (const t of ['todo', 'sticky', 'dailyfocus', 'oneline', 'habits', 'deadlines', 'kanban', 'doodle', 'readinglist', 'snippets', 'notes']) expect(widgetDef(t)!.personal, t).toBe(true)
  })
  it('fresh blocks start with their own style', () => {
    expect(newInstance('divider', { x: 0, y: 0 }).style).toEqual({ surface: 'ghost', padding: 0 })
    expect(newInstance('clock', { x: 0, y: 0 }).style).toEqual({})
  })
  it('validates photo-set names', () => {
    const f = widgetDef('image')!.settings.find((x) => x.key === 'folder')!
    expect(coerceField(f, 'setabc123')).toBe('setabc123')
    expect(coerceField(f, '../etc')).toBe('')
    expect(coerceField(f, 'set/../../x')).toBe('')
  })
  it('the Student starter is available now; Focus waits for ambient sound', () => {
    const ids = availableStarters().map((s) => s.id)
    expect(ids).toContain('student')
    expect(ids).not.toContain('focus')
  })
})

describe('groups', () => {
  const board = () => newBoard('B', [inst('a', 'clock', { x: 0, y: 0, w: 3, h: 2 }), inst('b', 'date', { x: 3, y: 0, w: 3, h: 2 }), inst('c', 'notes', { x: 0, y: 2, w: 4, h: 3 })])
  const lim = widgetDef('group')!.size

  it('groups widgets over their combined area', () => {
    const b = groupInto(board(), ['a', 'b'], inst('g', 'group'), lim, 12)!
    const g = b.widgets.find((w) => w.id === 'g')!
    expect(g.children).toEqual(['a', 'b'])
    expect(g.rect).toEqual({ x: 0, y: 0, w: 6, h: 2 })
    expect(topLevel(b.widgets).map((w) => w.id).sort()).toEqual(['c', 'g'])
    expect(memberIds(b.widgets)).toEqual(new Set(['a', 'b']))
  })
  it('needs two widgets, and skips containers and members', () => {
    expect(groupInto(board(), ['a'], inst('g', 'group'), lim, 12)).toBeNull()
    const b = groupInto(board(), ['a', 'b'], inst('g', 'group'), lim, 12)!
    expect(groupInto(b, ['g', 'a', 'c'], inst('h', 'stack'), lim, 12)).toBeNull()
  })
  it('keeps membership consistent', () => {
    const ws = [inst('a'), inst('b'), inst('g', 'group', undefined, { children: ['a', 'missing', 'a', 'g'] }), inst('h', 'stack', undefined, { children: ['a', 'b', 'g'] }), inst('x', 'clock', undefined, { children: ['a'] })]
    const out = cleanMembership(ws)
    expect(out.find((w) => w.id === 'g')!.children).toEqual(['a'])
    expect(out.find((w) => w.id === 'h')!.children).toEqual(['b'])
    expect(out.find((w) => w.id === 'x')!.children).toBeUndefined()
    const many = cleanMembership([...Array.from({ length: 12 }, (_, i) => inst(`m${i}`)), inst('g', 'group', undefined, { children: Array.from({ length: 12 }, (_, i) => `m${i}`) })])
    expect(many.find((w) => w.id === 'g')!.children).toHaveLength(MAX_MEMBERS)
  })
  it('loaded boards are cleaned too', () => {
    const b = cleanBoard({ ...newBoard('B'), widgets: [inst('a'), inst('g', 'group', undefined, { children: ['a', 'nope'] })] })!
    expect(b.widgets.find((w) => w.id === 'g')!.children).toEqual(['a'])
  })
  it('removing a container removes its members; removing a member takes it out', () => {
    const b = groupInto(board(), ['a', 'b'], inst('g', 'group'), lim, 12)!
    const r1 = removeWidgets(b.widgets, ['g'])
    expect(r1.widgets.map((w) => w.id)).toEqual(['c'])
    expect(r1.removed).toEqual(new Set(['g', 'a', 'b']))
    const r2 = removeWidgets(b.widgets, ['a'])
    expect(r2.widgets.find((w) => w.id === 'g')!.children).toEqual(['b'])
  })
  it('ungroups back onto the board in the container’s area', () => {
    const b = groupInto(board(), ['a', 'b'], inst('g', 'group'), lim, 12)!
    const u = takeOut(b, 'g')
    expect(u.widgets.find((w) => w.id === 'g')).toBeUndefined()
    expect(u.widgets.find((w) => w.id === 'a')!.rect).toEqual({ x: 0, y: 0, w: 3, h: 2 })
    expect(u.widgets.find((w) => w.id === 'b')!.rect).toEqual({ x: 3, y: 0, w: 3, h: 2 })
    // Taking one out keeps the container; the member goes below it.
    const one = takeOut(b, 'g', ['b'])
    expect(one.widgets.find((w) => w.id === 'g')!.children).toEqual(['a'])
    expect(one.widgets.find((w) => w.id === 'b')!.rect.y).toBe(2)
  })
  it('reorders members', () => {
    const b = groupInto(board(), ['a', 'b'], inst('g', 'group'), lim, 12)!
    expect(reorderMember(b, 'g', 'b', -1).widgets.find((w) => w.id === 'g')!.children).toEqual(['b', 'a'])
    expect(reorderMember(b, 'g', 'a', -1).widgets.find((w) => w.id === 'g')!.children).toEqual(['a', 'b'])
  })
  it('copies containers whole, with fresh ids', () => {
    const b = groupInto(board(), ['a', 'b'], inst('g', 'group'), lim, 12)!
    let n = 0
    const { items, pairs, members } = copyWithMembers(b.widgets, [b.widgets.find((w) => w.id === 'g')!], () => `n${++n}`)
    expect(items).toHaveLength(3)
    const g = items.find((w) => w.type === 'group')!
    expect(g.children).toHaveLength(2)
    expect(g.children!.every((c) => members.has(c) && items.some((w) => w.id === c))).toBe(true)
    expect(new Map(pairs).get('a')).toBeTruthy()
    // A member copied without its container becomes an ordinary widget.
    const solo = copyWithMembers(b.widgets, [b.widgets.find((w) => w.id === 'a')!], () => 'z')
    expect(solo.members.size).toBe(0)
    expect(solo.items[0].children).toBeUndefined()
  })
})

describe('to-do', () => {
  const today = new Date(2026, 10, 18, 10) // Wednesday
  it('works out the next date of repeating tasks', () => {
    expect(nextDue('daily', '2026-11-18', today)).toBe('2026-11-19')
    expect(nextDue('weekly', '2026-11-18', today)).toBe('2026-11-25')
    expect(nextDue('weekdays', '2026-11-20', today)).toBe('2026-11-23') // Friday → Monday
    expect(nextDue('monthly', '2026-01-31', new Date(2026, 0, 31))).toBe('2026-02-28')
    // Overdue: skips ahead from today, not to a date that's already gone.
    expect(nextDue('daily', '2026-11-01', today)).toBe('2026-11-18')
    expect(nextDue('weekly', '', today)).toBe('2026-11-25')
  })
  it('labels due dates', () => {
    expect(dueLabel('2026-11-18', today)).toEqual({ text: 'Today', state: 'today' })
    expect(dueLabel('2026-11-19', today).text).toBe('Tomorrow')
    expect(dueLabel('2026-11-17', today)).toMatchObject({ text: 'Yesterday', state: 'over' })
    expect(dueLabel('2026-11-21', today).state).toBe('soon')
  })
  it('finishing a repeating task files a copy and moves it on', () => {
    const tasks: Task[] = [{ id: 't', text: 'Water plants', done: false, due: '2026-11-18', repeat: 'weekly' }]
    const out = toggleTask(tasks, 't', today)
    expect(out).toHaveLength(2)
    expect(out[0]).toMatchObject({ id: 't', done: false, due: '2026-11-25' })
    expect(out[1]).toMatchObject({ done: true, text: 'Water plants', repeat: '' })
    const plain = toggleTask([{ id: 'p', text: 'x', done: false, due: '', repeat: '' }], 'p', today)
    expect(plain[0].done).toBe(true)
    expect(toggleTask(plain, 'p', today)[0].done).toBe(false)
  })
})

describe('notes', () => {
  it('loads old single notes and new tabbed notes', () => {
    const old = loadNotes({ text: 'hello' })
    expect(old.notes).toHaveLength(1)
    expect(old.notes[0].text).toBe('hello')
    expect(old.active).toBe(old.notes[0].id)
    const tabs = loadNotes({ notes: [{ id: 'a', text: '1' }, { id: 'b', text: '2' }], active: 'b' })
    expect(tabs.active).toBe('b')
    expect(loadNotes(null).notes[0].text).toBe('')
    expect(loadNotes({ notes: [{ id: 'a', text: 'x' }], active: 'gone' }).active).toBe('a')
  })
  it('names tabs from the first line', () => {
    expect(noteTitle('# Shopping list\n- eggs', 0)).toBe('Shopping list')
    expect(noteTitle('- [ ] **Call** mum', 0)).toBe('Call mum')
    expect(noteTitle('\n\n', 2)).toBe('Note 3')
  })
  it('ticks the right task box', () => {
    const t = '- [ ] one\n- [x] two\n* [ ] three'
    expect(toggleTaskBox(t, 0)).toBe('- [x] one\n- [x] two\n* [ ] three')
    expect(toggleTaskBox(t, 1)).toBe('- [ ] one\n- [ ] two\n* [ ] three')
    expect(toggleTaskBox(t, 2)).toBe('- [ ] one\n- [x] two\n* [x] three')
  })
})

describe('daily widgets', () => {
  it('keeps the newest days', () => {
    const days = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`2026-01-${String(i + 1).padStart(2, '0')}`, i]))
    expect(Object.keys(trimDays(days, 3))).toEqual(['2026-01-10', '2026-01-09', '2026-01-08'])
  })
  it('finds a year ago, leap days included', () => {
    expect(yearAgoKey('2026-11-18')).toBe('2025-11-18')
    expect(yearAgoKey('2028-02-29')).toBe('2027-02-28')
  })
  it('counts habit streaks', () => {
    const now = new Date(2026, 10, 18, 9)
    const k = (n: number) => dayKey(new Date(2026, 10, 18 - n))
    expect(streak([k(0), k(1), k(2), k(4)], now)).toBe(3)
    // Today not ticked yet: yesterday's run still counts.
    expect(streak([k(1), k(2)], now)).toBe(2)
    expect(streak([k(2)], now)).toBe(0)
    expect(bestStreak([k(9), k(8), k(7), k(6), k(1), k(0)])).toBe(4)
    expect(bestStreak(['2026-02-28', '2026-03-01', '2026-03-02'])).toBe(3)
  })
})

describe('deadlines', () => {
  const now = new Date(2026, 10, 18, 12).getTime()
  it('reads due dates (a date alone is the end of that day)', () => {
    expect(new Date(dueTime('2026-11-20')).getHours()).toBe(23)
    expect(new Date(dueTime('2026-11-20T09:30')).getMinutes()).toBe(30)
    expect(dueTime('')).toBe(Infinity)
  })
  it('gets more urgent as the date nears', () => {
    expect(urgency(now + 10 * 86400_000, now, 3)).toBe(0)
    expect(urgency(now - 1, now, 3)).toBe(1)
    const half = urgency(now + 1.5 * 86400_000, now, 3)
    expect(half).toBeGreaterThan(0.4)
    expect(half).toBeLessThan(0.6)
  })
  it('says when', () => {
    expect(relDue(now + 3 * 86400_000, now)).toBe('in 3 days')
    expect(relDue(now + 86400_000, now)).toBe('tomorrow')
    expect(relDue(now + 5 * 3600_000, now)).toBe('in 5 h')
    expect(relDue(now - 2 * 86400_000, now)).toBe('2 days late')
  })
  it('gives a tag the same color every time', () => {
    expect(tagAccent('History')).toBe(tagAccent('history'))
    expect([1, 2, 3]).toContain(tagAccent('Maths'))
  })
})

describe('timetable', () => {
  const e = (day: Entry['day'], start: string, end: string, title: string): Entry => ({ day, start, end, title, place: '', color: 1 })
  const list = [e('wed', '09:00', '10:30', 'Maths'), e('wed', '11:00', '12:00', 'History'), e('fri', '14:00', '15:00', 'Art'), e('wed', '25:00', '26:00', 'Bad')]
  it('reads times', () => {
    expect(minutes('09:30')).toBe(570)
    expect(minutes('9:05')).toBe(545)
    expect(minutes('24:00')).toBeNull()
    expect(minutes('nope')).toBeNull()
    expect(slots(list).map((s) => s.title)).toEqual(['Maths', 'History', 'Art'])
  })
  it('knows what’s on now and next', () => {
    const wed = (h: number, m: number) => new Date(2026, 10, 18, h, m)
    expect(nowNext(list, wed(9, 30)).current?.title).toBe('Maths')
    expect(nowNext(list, wed(9, 30)).next).toMatchObject({ slot: { title: 'History' }, inDays: 0 })
    expect(nowNext(list, wed(10, 45)).current).toBeNull()
    expect(nowNext(list, wed(13, 0)).next).toMatchObject({ slot: { title: 'Art' }, inDays: 2 })
    expect(nowNext([], wed(13, 0))).toEqual({ current: null, next: null })
  })
})

describe('kanban, doodle', () => {
  it('moves cards between columns', () => {
    const d = { cols: [[{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }], [{ id: 'c', text: 'C' }], []] as [{ id: string; text: string }[], { id: string; text: string }[], { id: string; text: string }[]] }
    expect(moveCard(d, 'a', 1, 'c').cols[1].map((x) => x.id)).toEqual(['a', 'c'])
    expect(moveCard(d, 'a', 2, null).cols.map((c) => c.length)).toEqual([1, 1, 1])
    expect(moveCard(d, 'b', 0, 'a').cols[0].map((x) => x.id)).toEqual(['b', 'a'])
    expect(moveCard(d, 'zz', 0, null)).toBe(d)
  })
  it('thins strokes and finds them for the eraser', () => {
    const p = [0, 0, 0.5, 0, 1, 0, 3, 0, 3.2, 0, 10, 0]
    const s = simplify(p)
    expect(s.slice(0, 2)).toEqual([0, 0])
    expect(s.slice(-2)).toEqual([10, 0])
    expect(s.length).toBeLessThan(p.length)
    expect(hits({ c: 1, w: 4, p: [10, 10, 20, 10] }, 21, 12, 3)).toBe(true)
    expect(hits({ c: 1, w: 4, p: [10, 10, 20, 10] }, 40, 40, 3)).toBe(false)
  })
})

describe('building blocks', () => {
  it('fills in text', () => {
    const now = new Date(2026, 10, 18, 8, 5)
    expect(fillIn('{greeting}, {name}', { name: 'Levi', now, hour24: true })).toBe('Good morning, Levi')
    expect(fillIn('{greeting}, {name}', { name: '', now, hour24: true })).toBe('Good morning')
    expect(fillIn('It’s {time} on {weekday}', { name: '', now, hour24: true })).toMatch(/^It’s 08:05 on \w+day$/)
    expect(fillIn('{unknown} stays', { name: '', now, hour24: true })).toBe('{unknown} stays')
    expect(partOfDay(20)).toBe('Good evening')
  })
  it('picks slideshow photos', () => {
    expect(photoIndex(5, '10', 25_000, 0)).toBe(2)
    expect(photoIndex(5, 'tab', 0, 13)).toBe(3)
    expect(photoIndex(0, '10', 1, 1)).toBe(0)
    const s = shuffled([1, 2, 3, 4, 5, 6], 42)
    expect([...s].sort()).toEqual([1, 2, 3, 4, 5, 6])
    expect(shuffled([1, 2, 3, 4, 5, 6], 42)).toEqual(s)
  })
  it('reads tab sets and button labels', () => {
    expect(tabSet('news.ycombinator.com\nhttps://example.com  javascript:alert(1)\nfile:///c:/x')).toEqual(['https://news.ycombinator.com', 'https://example.com'])
    expect(tabSet(Array.from({ length: 20 }, (_, i) => `a${i}.com`).join('\n'))).toHaveLength(12)
    expect(labelFor({ label: '', kind: 'url', url: 'https://www.github.com/x', urls: '', command: '', accent: 'inherit' })).toBe('github.com')
    expect(labelFor({ label: '', kind: 'command', url: '', urls: '', command: 'tab.new', accent: 'inherit' })).toBe('New tab')
  })
  it('draws shapes', () => {
    expect(blobPath(3)).toBe(blobPath(3))
    expect(blobPath(3)).not.toBe(blobPath(4))
    expect(blobPath(3)).toMatch(/^M[\d. ]+(Q[\d. ]+)+Z$/)
    expect(shapeMarkup('star', 1)).toContain('polygon')
  })
})

describe('reading list file', () => {
  it('keeps valid web pages only, once each', () => {
    const out = cleanReading([
      { id: 'a', url: 'https://a.com', title: 'A', addedAt: 1 },
      { id: 'b', url: 'https://a.com', title: 'dupe', addedAt: 2 },
      { id: 'c', url: 'javascript:alert(1)', title: 'x', addedAt: 3 },
      { id: '../d', url: 'https://d.com', title: 'x', addedAt: 3 },
      { id: 'e', url: 'http://e.com', title: 5, addedAt: 'x', readAt: 9 },
      'junk'
    ])
    expect(out.map((x) => x.id)).toEqual(['a', 'e'])
    expect(out[1]).toMatchObject({ title: '', readAt: 9 })
    expect(cleanReading(null)).toEqual([])
  })
})
