import { describe, expect, it } from 'vitest'
import path from 'node:path'
import { BOOKS } from '../../src/shared/bible/books'
import {
  BUILTIN_PLANS,
  chapterCount,
  daysBetween,
  passageText,
  planState,
  schedule,
  shiftDay
} from '../../src/shared/bible/plans'
import { VERSE_COUNTS } from '../../src/shared/bible/versecounts'
import { readIndex } from '../../src/main/bible/text'
import type { PlanProgress } from '../../src/shared/bible/userdata'

const plan = (o: Partial<PlanProgress>): PlanProgress => ({
  id: 'p',
  at: 0,
  updated: 0,
  plan: 'gospels-21',
  name: 'G',
  days: 21,
  start: '2026-12-01',
  missed: 'catchUp',
  done: {},
  ...o
})
const noon = (day: string) => new Date(`${day}T12:00:00`).getTime()

describe('reading plans', () => {
  it('has verse counts that match the bundled index', async () => {
    const index = await readIndex(path.resolve('resources/bible'))
    for (const b of BOOKS)
      expect(VERSE_COUNTS[b.osis], b.osis).toEqual(index.translations.kjv.books[b.osis].verses)
  })

  it('reads every chapter of its books exactly once, in order, with no empty days', () => {
    for (const p of BUILTIN_PLANS) {
      const s = schedule({ plan: p.id, days: p.days })
      expect(s, p.id).toHaveLength(p.days)
      expect(
        s.every((d) => d.length > 0),
        p.id
      ).toBe(true)
      const seen = new Map<string, number>()
      for (const d of s)
        for (const x of d)
          for (let c = x.from; c <= x.to; c++)
            seen.set(`${x.book}.${c}`, (seen.get(`${x.book}.${c}`) ?? 0) + 1)
      expect(
        [...seen.values()].every((n) => n === 1),
        p.id
      ).toBe(true)
      const books = new Set(p.tracks.flat().map((b) => b.split(' ')[0]))
      expect(seen.size, p.id).toBe(chapterCount([...books]))
    }
    // The two Bible-length plans cover all 1,189 chapters.
    expect(chapterCount(BOOKS.map((b) => b.osis))).toBe(1189)
  })

  it('keeps days about the same length', () => {
    const s = schedule({ plan: 'bible-377', days: 377 })
    const lens = s.map((d) =>
      d.reduce((n, x) => n + VERSE_COUNTS[x.book].slice(x.from - 1, x.to).reduce((a, b) => a + b, 0), 0)
    )
    const avg = lens.reduce((a, b) => a + b, 0) / lens.length
    expect(avg).toBeCloseTo(31102 / 377, 0)
    // Whole chapters only, so Psalm 119 (176 verses) makes the longest day.
    expect(Math.max(...lens)).toBeLessThan(260)
  })

  it('reads Psalms and Proverbs side by side', () => {
    const s = schedule({ plan: 'psalms-proverbs-34', days: 34 })
    expect(s.every((d) => d.some((x) => x.book === 'Ps'))).toBe(true)
    // 31 chapters of Proverbs over 34 days: one a day, three days without.
    expect(s.filter((d) => d.some((x) => x.book === 'Prov'))).toHaveLength(31)
    expect(passageText(s[0][1])).toBe('Prov 1')
  })

  it('makes custom plans of chosen books, no longer than their chapters', () => {
    const s = schedule({ plan: 'custom', books: ['Jas', 'Ruth'], days: 5 })
    expect(s.map((d) => d.map((x) => passageText(x)))).toEqual([
      ['Ruth 1–2'],
      ['Ruth 3–4'],
      ['Jas 1'],
      ['Jas 2–3'],
      ['Jas 4–5']
    ])
    expect(chapterCount(['Jas', 'Ruth'])).toBe(9)
    const long = schedule({ plan: 'custom', books: ['Jude'], days: 3 })
    expect(long.flat()).toHaveLength(1)
  })

  it('catches up: missed days stack', () => {
    const p = plan({ done: { '0:0': '2026-12-01' } })
    const st = planState(p, schedule(p), noon('2026-12-04'))
    expect(st.today).toBe(3)
    expect(st.due.map((d) => d.day)).toEqual([1, 2, 3])
    expect(st.streak).toBe(0)
  })

  it('shifts: one day at a time, the schedule moves', () => {
    const p = plan({ missed: 'shift', done: { '0:0': '2026-12-01' } })
    const s = schedule(p)
    expect(planState(p, s, noon('2026-12-04')).due.map((d) => d.day)).toEqual([1])
    // Ahead of the calendar: nothing due, the next day offered.
    const ahead = planState(
      plan({ missed: 'shift', done: { '0:0': '2026-12-01', '1:0': '2026-12-01' } }),
      s,
      noon('2026-12-01')
    )
    expect(ahead.due).toEqual([])
    expect(ahead.ahead?.day).toBe(2)
  })

  it('counts a streak of days with a check-off', () => {
    const p = plan({ done: { '0:0': '2026-12-01', '1:0': '2026-12-02', '2:0': '2026-12-03' } })
    const s = schedule(p)
    expect(planState(p, s, noon('2026-12-03')).streak).toBe(3)
    expect(planState(p, s, noon('2026-12-04')).streak).toBe(3)
    expect(planState(p, s, noon('2026-12-05')).streak).toBe(0)
    expect(planState(p, s, noon('2026-12-03')).read).toBe(3)
  })

  it('finishes', () => {
    const p = plan({ plan: 'custom', books: ['Jude'], days: 1, done: { '0:0': '2026-12-01' } })
    const st = planState(p, schedule(p), noon('2026-12-01'))
    expect(st.finished).toBe(true)
    expect(st.due).toEqual([])
  })

  it('counts days across months and years', () => {
    expect(daysBetween('2026-12-30', '2027-01-02')).toBe(3)
    expect(shiftDay('2027-03-01', -1)).toBe('2027-02-28')
  })
})
