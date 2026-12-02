import { describe, expect, it } from 'vitest'
import {
  applyEdit,
  BIBLE_KINDS,
  cleanDay,
  cleanUserData,
  cleanUserDataCounted,
  cleanVerseKey,
  countUserData,
  describeCounts,
  dropKinds,
  emptyUserData,
  exportUserData,
  LIMITS,
  LIST_KINDS,
  localDay,
  mergeUserData,
  readExport,
  type BibleUserData
} from '../../src/shared/bible/userdata'
import { BIBLE_DEFAULTS, cleanBibleSettings } from '../../src/shared/bible/settings'
import { normalizeSettings } from '../../src/shared/settings'

const NOW = Date.UTC(2026, 11, 1, 12)
let n = 0
const id = () => `id${++n}`
const put = (d: BibleUserData, kind: string, item: unknown, now = NOW) => applyEdit(d, { op: 'put', kind, item }, now, id)

/** One of everything. */
function full(): BibleUserData {
  let d = emptyUserData()
  d = applyEdit(d, { op: 'highlight', refs: ['John.3.16', 'John.3.17'], accent: 2 }, NOW, id).data
  d = put(d, 'notes', { ref: 'Ps.23.1', end: 6, text: 'One\nTwo' }).data
  d = put(d, 'saved', { ref: 'Rom.8.28', translation: 'kjv', tags: ['hope', 'Hope', ' comfort '], accent: 3 }).data
  d = put(d, 'prayers', { text: 'For rain', person: 'Sam', ref: '1Kgs.18.41' }).data
  d = put(d, 'plans', { plan: 'gospels-21', name: 'Gospels', days: 21, start: '2026-12-01', done: { '0:0': '2026-12-01' } }).data
  d = put(d, 'memory', { ref: 'Phil.4.13', translation: 'web', due: '2026-12-02' }).data
  return d
}

describe('verse keys', () => {
  it.each(['John.3.16', '1Cor.13.13', 'Ps.119.176', 'Jude.1.25', 'Song.8.7'])('%s', (k) => expect(cleanVerseKey(k)).toBe(k))
  it.each(['John.22.1', 'John.0.1', 'John.3.0', 'John.3.177', 'John.03.16', 'John.3', 'john.3.16', 'Nope.1.1', '__proto__', 'constructor.1.1', 'John.3.16 ', 'John.3.16\n', '', 5, null, {}, 'x'.repeat(9999)])('not %s', (k) =>
    expect(cleanVerseKey(k)).toBeNull()
  )
})

describe('days', () => {
  it('only real calendar days', () => {
    expect(cleanDay('2028-02-29')).toBe('2028-02-29')
    for (const x of ['2026-02-29', '2026-13-01', '2026-1-1', '0000-01-01', 'x', 3]) expect(cleanDay(x)).toBeNull()
    expect(localDay(new Date(2026, 0, 5, 23, 59).getTime())).toBe('2026-01-05')
  })
})

describe('edits', () => {
  it('adds one of everything, cleaned', () => {
    const d = full()
    expect(countUserData(d)).toEqual({ highlights: 2, notes: 1, saved: 1, prayers: 1, plans: 1, memory: 1 })
    expect(d.notes[0]).toMatchObject({ ref: 'Ps.23.1', end: 6, text: 'One\nTwo', at: NOW, updated: NOW })
    expect(d.saved[0].tags).toEqual(['hope', 'comfort'])
    expect(d.prayers[0]).not.toHaveProperty('answered')
    expect(d.plans[0]).toMatchObject({ missed: 'catchUp', done: { '0:0': '2026-12-01' } })
    expect(d.memory[0]).toMatchObject({ step: 0, fill: 0, reviews: 0, due: '2026-12-02' })
  })
  it('does not change the data it is given', () => {
    const d = full()
    const before = JSON.stringify(d)
    put(d, 'notes', { ref: 'Gen.1.1', text: 'x' })
    applyEdit(d, { op: 'highlight', refs: ['John.3.16'], accent: null }, NOW, id)
    applyEdit(d, { op: 'remove', kind: 'prayers', id: d.prayers[0].id }, NOW, id)
    expect(JSON.stringify(d)).toBe(before)
  })
  it('replaces an entry, keeping when it was created', () => {
    const d = full()
    const r = put(d, 'prayers', { ...d.prayers[0], at: 5, answered: NOW + 5 }, NOW + 1000)
    expect(r.data.prayers).toHaveLength(1)
    expect(r.data.prayers[0]).toMatchObject({ id: d.prayers[0].id, at: NOW, updated: NOW + 1000, answered: NOW + 5 })
    expect(r).toMatchObject({ kind: 'prayers', id: d.prayers[0].id })
  })
  it('highlights change color and go away', () => {
    let d = full()
    d = applyEdit(d, { op: 'highlight', refs: ['John.3.16'], accent: 1 }, NOW + 1, id).data
    expect(d.highlights['John.3.16']).toEqual({ accent: 1, at: NOW + 1 })
    d = applyEdit(d, { op: 'highlight', refs: ['John.3.16', 'John.3.17'], accent: null }, NOW, id).data
    expect(d.highlights).toEqual({})
  })
  it('removing what is gone changes nothing', () => {
    const d = full()
    const r = applyEdit(d, { op: 'remove', kind: 'notes', id: 'nope' }, NOW, id)
    expect(r.data).toBe(d)
  })
  it.each([
    null,
    'x',
    {},
    { op: 'put', kind: 'highlights', item: {} },
    { op: 'put', kind: 'version', item: {} },
    { op: 'put', kind: '__proto__', item: {} },
    { op: 'put', kind: 'notes' },
    { op: 'put', kind: 'notes', item: { ref: 'John.3.16', text: '  ' } },
    { op: 'put', kind: 'notes', item: { ref: 'John.99.1', text: 'a' } },
    { op: 'put', kind: 'notes', item: { id: 'unknown', ref: 'John.3.16', text: 'a' } },
    { op: 'put', kind: 'notes', item: { id: '../x', ref: 'John.3.16', text: 'a' } },
    { op: 'put', kind: 'prayers', item: {} },
    { op: 'put', kind: 'plans', item: { plan: 'custom', name: 'Mine', days: 10, books: ['Nope'] } },
    { op: 'put', kind: 'plans', item: { plan: 'x', name: 'Mine', days: 'many' } },
    { op: 'highlight', refs: [], accent: 1 },
    { op: 'highlight', refs: ['John.3.16', 'nope'], accent: 1 },
    { op: 'highlight', refs: ['John.3.16'], accent: 4 },
    { op: 'highlight', refs: ['John.3.16'] },
    { op: 'clear', kind: 'notes' }
  ])('refuses %j', (e) => {
    expect(() => applyEdit(full(), e, NOW, id)).toThrow()
  })
  it('keeps entries within bounds', () => {
    const d = put(emptyUserData(), 'memory', { ref: 'John.3.16', end: 2, step: 99, fill: -4, reviews: -1, due: 'soon', translation: 'niv' }).data
    expect(d.memory[0]).toMatchObject({ step: 9, fill: 0, reviews: 0, due: localDay(NOW), translation: 'bsb' })
    expect(d.memory[0]).not.toHaveProperty('end')
    const note = put(emptyUserData(), 'notes', { ref: 'John.3.16', text: `a\u0000b\tc\r\nd\ud800${'x'.repeat(20_000)}` }).data.notes[0].text
    expect(note.startsWith('a b c\nd')).toBe(true)
    expect(note.length).toBeLessThanOrEqual(10_000)
    expect(note).not.toMatch(/\p{Cs}/u)
    const tags = put(emptyUserData(), 'saved', { ref: 'John.3.16', tags: Array.from({ length: 500 }, (_, i) => `t${i}`) }).data.saved[0].tags
    expect(tags).toHaveLength(13)
  })
  it('stops at the limit', () => {
    const d = { ...emptyUserData(), plans: Array.from({ length: LIMITS.plans }, (_, i) => ({ ...full().plans[0], id: `p${i}` })) }
    expect(() => put(d, 'plans', { plan: 'x', name: 'One more', days: 3 })).toThrow(/most Vertex keeps/)
    expect(() => put(d, 'plans', { ...d.plans[0], name: 'Renamed' })).not.toThrow()
  })
})

describe('reading from disk and from files', () => {
  it('round-trips', () => {
    const d = full()
    expect(cleanUserData(JSON.parse(JSON.stringify(d)))).toEqual(d)
    const x = readExport(JSON.parse(JSON.stringify(exportUserData(d, NOW))))
    expect(x).toEqual({ data: d, skipped: 0 })
  })
  it('gives valid data for anything', () => {
    for (const x of [null, undefined, 5, 'x', [], {}, { notes: 'x', highlights: [], plans: {} }, { version: 9 }]) expect(cleanUserData(x)).toEqual(emptyUserData())
  })
  it('leaves out and counts what is not valid', () => {
    const d = JSON.parse(JSON.stringify(full()))
    d.highlights['Nope.1.1'] = { accent: 1, at: 1 }
    d.highlights['John.1.1'] = { accent: 'red' }
    d.notes.push({ ...d.notes[0] }, { id: 'ok', ref: 'x', text: 'y' }, null)
    d.evil = { a: 1 }
    const r = cleanUserDataCounted(d)
    expect(r.skipped).toBe(5)
    expect(r.data).toEqual(full2(d))
    expect(r.data).not.toHaveProperty('evil')
  })
  const full2 = (d: BibleUserData) => ({ ...emptyUserData(), highlights: { 'John.3.16': d.highlights['John.3.16'], 'John.3.17': d.highlights['John.3.17'] }, notes: [d.notes[0]], saved: d.saved, prayers: d.prayers, plans: d.plans, memory: d.memory })
  it('never touches prototypes', () => {
    const raw = JSON.parse('{"highlights":{"__proto__":{"accent":1},"constructor":{"accent":1}},"plans":[{"id":"a","plan":"x","name":"x","days":3,"done":{"__proto__":"2026-12-01"}}],"__proto__":{"notes":[1]}}')
    const d = cleanUserData(raw)
    expect(Object.keys(d.highlights)).toEqual([])
    expect(d.plans[0].done).toEqual({})
    expect(({} as Record<string, unknown>).accent).toBeUndefined()
  })
  it('caps times from the future, which would win every merge', () => {
    const d = full()
    d.notes[0] = { ...d.notes[0], at: NOW * 2, updated: NOW * 3 }
    const r = cleanUserDataCounted(d, NOW).data.notes[0]
    expect(r.at).toBe(NOW)
    expect(r.updated).toBe(NOW)
  })
  it('refuses files that are something else', () => {
    for (const x of [null, [], {}, { vertexBackup: 1, settings: {} }, { vertexBible: 2, data: {} }, { vertexBible: 1 }, { vertexBible: 1, data: [] }]) expect(readExport(x)).toBeNull()
    expect(readExport({ vertexBible: 1, data: {} })).toEqual({ data: emptyUserData(), skipped: 0 })
  })
  it('stays fast on a huge hostile file', () => {
    const t = performance.now()
    const r = cleanUserDataCounted({ notes: Array.from({ length: 200_000 }, (_, i) => ({ id: `n${i}`, ref: 'John.3.16', text: 'x' })) })
    expect(r.data.notes).toHaveLength(LIMITS.notes)
    expect(performance.now() - t).toBeLessThan(3000)
  })
})

describe('merge', () => {
  it('keeps both, the newer version of an entry, and every check-off', () => {
    const a = full()
    const b: BibleUserData = JSON.parse(JSON.stringify(a))
    b.notes[0] = { ...b.notes[0], text: 'Newer', updated: NOW + 1 }
    b.prayers[0] = { ...b.prayers[0], text: 'Older', updated: NOW - 1 }
    b.plans[0] = { ...b.plans[0], done: { '1:0': '2026-12-02' } }
    b.saved.push({ ...b.saved[0], id: 'other' })
    b.highlights = { 'John.3.16': { accent: 3, at: NOW + 1 }, 'Gen.1.1': { accent: 1, at: 1 } }
    const m = mergeUserData(a, b)
    expect(m.notes[0].text).toBe('Newer')
    expect(m.prayers[0].text).toBe('For rain')
    expect(m.plans[0].done).toEqual({ '0:0': '2026-12-01', '1:0': '2026-12-02' })
    expect(m.saved).toHaveLength(2)
    expect(m.highlights).toMatchObject({ 'John.3.16': { accent: 3 }, 'John.3.17': { accent: 2 }, 'Gen.1.1': { accent: 1 } })
  })
  it('with itself or nothing changes nothing', () => {
    const d = full()
    expect(mergeUserData(d, d)).toEqual(d)
    expect(mergeUserData(d, emptyUserData())).toEqual(d)
    expect(mergeUserData(emptyUserData(), d)).toEqual(d)
  })
})

describe('kinds', () => {
  it('drops only what it is told to', () => {
    const d = dropKinds(full(), ['highlights', 'saved'])
    expect(countUserData(d)).toEqual({ highlights: 0, notes: 1, saved: 0, prayers: 1, plans: 1, memory: 1 })
    expect(countUserData(dropKinds(full(), BIBLE_KINDS))).toEqual(countUserData(emptyUserData()))
    expect(LIST_KINDS).toHaveLength(5)
  })
  it('describes', () => {
    expect(describeCounts(countUserData(full()))).toBe('2 highlights, 1 note, 1 saved verse, 1 prayer, 1 reading plan, 1 memory verse')
    expect(describeCounts(countUserData(full()), ['prayers'])).toBe('1 prayer')
    expect(describeCounts(countUserData(emptyUserData()))).toBe('')
  })
})

describe('Bible settings', () => {
  it('load from any settings file', () => {
    expect(normalizeSettings({}).bible).toEqual(BIBLE_DEFAULTS)
    expect(normalizeSettings({ bible: { translation: 'niv', font: 'comic', verseNumbers: 3, redLetter: 'yes' } }).bible).toEqual(BIBLE_DEFAULTS)
    expect(normalizeSettings({ bible: { translation: 'asv', font: 'serif', verseNumbers: 'hidden', redLetter: true, keyword: false, extra: 1 } }).bible).toEqual({ translation: 'asv', font: 'serif', verseNumbers: 'hidden', redLetter: true, keyword: false, online: { esv: false, api: null } })
    // Online translations: names and ids from a settings file are cleaned; keys are never in settings.
    const on = normalizeSettings({ bible: { translation: 'api', online: { esv: true, api: { id: 'de4e12af7f28f599-02', short: 'NLT', name: 'New Living Translation', key: 'x' } } } }).bible
    expect(on.translation).toBe('api')
    expect(on.online).toEqual({ esv: true, api: { id: 'de4e12af7f28f599-02', short: 'NLT', name: 'New Living Translation' } })
    expect(normalizeSettings({ bible: { translation: 'niv', online: { api: { id: '../x' } } } }).bible).toMatchObject({ translation: 'bsb', online: { esv: false, api: null } })
    expect(normalizeSettings({ bible: { keyword: 'no' } }).bible.keyword).toBe(true)
    expect(cleanBibleSettings({ ...BIBLE_DEFAULTS })).toEqual(BIBLE_DEFAULTS)
  })
})
