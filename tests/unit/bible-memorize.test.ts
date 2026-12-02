import { describe, expect, it } from 'vitest'
import {
  INTERVALS,
  blank,
  byDue,
  fillFor,
  fillIn,
  highlightRuns,
  prayFor,
  review
} from '../../src/shared/bible/memorize'
import type { MemoryVerse, Prayer } from '../../src/shared/bible/userdata'

const mv = (o: Partial<MemoryVerse>): MemoryVerse => ({
  id: 'm',
  at: 0,
  updated: 0,
  ref: 'John.3.16',
  translation: 'bsb',
  step: 0,
  due: '2026-12-02',
  fill: 0,
  reviews: 0,
  ...o
})

describe('memory verses', () => {
  it('uses Fibonacci intervals', () => expect([...INTERVALS]).toEqual([1, 2, 3, 5, 8, 13, 21, 34, 55, 89]))

  it('moves one step on when you get it, two back when you miss', () => {
    const a = review(mv({}), true, '2026-12-02')
    expect(a).toMatchObject({ step: 1, due: '2026-12-04', reviews: 1 })
    const b = review(mv({ step: 5 }), false, '2026-12-02')
    expect(b).toMatchObject({ step: 3, due: '2026-12-07' })
    expect(review(mv({ step: 1 }), false, '2026-12-02').step).toBe(0)
    expect(review(mv({ step: 9 }), true, '2026-12-02')).toMatchObject({ step: 9, due: '2027-03-01' })
  })

  it('hides more words as you progress', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 9].map(fillFor)).toEqual([0, 0, 1, 1, 2, 2, 3, 3])
    const t = 'For God so loved the world, that He gave'
    const hidden = (f: 0 | 1 | 2 | 3) =>
      fillIn(t, f)
        .filter((w) => w.hidden)
        .map((w) => w.text)
    expect(hidden(0)).toEqual([])
    expect(hidden(1)).toEqual(['so', 'world,', 'gave'])
    expect(hidden(2)).toEqual(['God', 'loved', 'world,', 'He'])
    expect(hidden(3)).toHaveLength(9)
    expect(
      fillIn(t, 3)
        .map((w) => w.text)
        .join('')
    ).toBe(t)
    expect(blank('world,')).toBe('_____,')
    expect(blank('Lord’s')).toBe('______')
  })

  it('lists what is due first', () => {
    const r = byDue(
      [
        mv({ id: 'a', due: '2026-12-05' }),
        mv({ id: 'b', due: '2026-11-30' }),
        mv({ id: 'c', due: '2026-12-02' })
      ],
      '2026-12-02'
    )
    expect(r.due.map((m) => m.id)).toEqual(['b', 'c'])
    expect(r.later.map((m) => m.id)).toEqual(['a'])
  })
})

describe('prayer rotation', () => {
  const p = (id: string, at: number, answered?: number): Prayer => ({
    id,
    at,
    updated: at,
    text: id,
    ...(answered ? { answered } : {})
  })
  const list = [p('a', 1), p('b', 2), p('c', 3), p('d', 4), p('e', 5), p('x', 6, 9)]

  it('picks three open prayers, the same all day, every one in turn', () => {
    const today = prayFor(list, '2026-12-02')
    expect(today).toHaveLength(3)
    expect(today.some((x) => x.id === 'x')).toBe(false)
    expect(prayFor(list, '2026-12-02')).toEqual(today)
    const seen = new Set<string>()
    for (let d = 1; d <= 5; d++) for (const x of prayFor(list, `2026-12-0${d}`)) seen.add(x.id)
    expect([...seen].sort()).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(prayFor(list.slice(0, 2), '2026-12-02').map((x) => x.id)).toEqual(['a', 'b'])
  })
})

describe('highlights as passages', () => {
  it('joins verses next to each other in the same accent', () => {
    const runs = highlightRuns({
      'John.3.17': { accent: 1, at: 5 },
      'John.3.16': { accent: 1, at: 9 },
      'John.3.18': { accent: 2, at: 1 },
      'Gen.1.1': { accent: 1, at: 2 },
      'John.3.20': { accent: 2, at: 1 }
    })
    expect(runs.map((r) => [r.ref, r.end, r.accent, r.at])).toEqual([
      ['Gen.1.1', 1, 1, 2],
      ['John.3.16', 17, 1, 9],
      ['John.3.18', 18, 2, 1],
      ['John.3.20', 20, 2, 1]
    ])
  })
})
