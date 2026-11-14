import { describe, expect, it } from 'vitest'
import { alignRects, distributeRects, moveMany, overlaps, type Item } from '../../src/shared/widgets/layout'
import { History } from '../../src/shared/widgets/history'

const it_ = (id: string, x: number, y: number, w: number, h: number, locked = false): Item => ({ id, rect: { x, y, w, h }, locked })
const noOverlap = (items: Item[]) => items.every((a) => items.every((b) => a === b || !overlaps(a.rect, b.rect)))

describe('moving several widgets together', () => {
  it('moves the group and pushes what it lands on below', () => {
    const items = [it_('a', 0, 0, 2, 2), it_('b', 2, 0, 2, 2), it_('c', 0, 4, 4, 2)]
    const out = moveMany(
      items,
      new Map([
        ['a', { x: 0, y: 3, w: 2, h: 2 }],
        ['b', { x: 2, y: 3, w: 2, h: 2 }]
      ])
    )!
    expect(out.find((i) => i.id === 'a')!.rect.y).toBe(3)
    expect(out.find((i) => i.id === 'c')!.rect.y).toBe(5)
    expect(noOverlap(out)).toBe(true)
  })

  it('cascades pushes and keeps untouched widgets in place', () => {
    const items = [it_('a', 0, 0, 2, 1), it_('b', 0, 1, 2, 1), it_('c', 0, 2, 2, 1), it_('d', 6, 0, 2, 1)]
    const out = moveMany(items, new Map([['a', { x: 0, y: 1, w: 2, h: 2 }]]))!
    expect(noOverlap(out)).toBe(true)
    expect(out.find((i) => i.id === 'd')!.rect).toEqual({ x: 6, y: 0, w: 2, h: 1 })
  })

  it('refuses to cover a locked widget', () => {
    const items = [it_('a', 0, 0, 2, 2), it_('L', 4, 0, 2, 2, true)]
    expect(moveMany(items, new Map([['a', { x: 4, y: 1, w: 2, h: 2 }]]))).toBeNull()
  })

  it('pushed widgets route around locked ones', () => {
    const items = [it_('a', 0, 3, 2, 1), it_('b', 0, 1, 2, 1), it_('L', 0, 2, 2, 1, true)]
    const out = moveMany(items, new Map([['a', { x: 0, y: 0, w: 2, h: 2 }]]))!
    expect(out.find((i) => i.id === 'L')!.rect.y).toBe(2)
    expect(noOverlap(out)).toBe(true)
  })
})

describe('align and distribute', () => {
  const rects = new Map([
    ['a', { x: 0, y: 0, w: 2, h: 1 }],
    ['b', { x: 5, y: 2, w: 4, h: 1 }],
    ['c', { x: 3, y: 6, w: 2, h: 2 }]
  ])
  it('aligns to the shared edges and centers', () => {
    expect([...alignRects(rects, 'left').values()].map((r) => r.x)).toEqual([0, 0, 0])
    expect([...alignRects(rects, 'right').values()].map((r) => r.x + r.w)).toEqual([9, 9, 9])
    expect([...alignRects(rects, 'top').values()].map((r) => r.y)).toEqual([0, 0, 0])
    expect([...alignRects(rects, 'bottom').values()].map((r) => r.y + r.h)).toEqual([8, 8, 8])
    const c = [...alignRects(rects, 'center', false).values()].map((r) => r.x + r.w / 2)
    expect(new Set(c).size).toBe(1)
  })
  it('distributes with equal gaps and keeps the ends', () => {
    const d = distributeRects(
      new Map([
        ['a', { x: 0, y: 0, w: 2, h: 1 }],
        ['b', { x: 3, y: 0, w: 2, h: 1 }],
        ['c', { x: 10, y: 0, w: 2, h: 1 }]
      ]),
      'x'
    )
    expect(d.get('a')!.x).toBe(0)
    expect(d.get('c')!.x).toBe(10)
    expect(d.get('b')!.x).toBe(5)
  })
  it('leaves fewer than three alone', () => {
    const two = new Map([
      ['a', { x: 0, y: 0, w: 1, h: 1 }],
      ['b', { x: 7, y: 0, w: 1, h: 1 }]
    ])
    expect(distributeRects(two, 'x')).toEqual(two)
  })
})

describe('undo history', () => {
  it('undoes and redoes in order', () => {
    const h = new History<number>()
    h.record(1, '', 0)
    h.record(2, '', 5000)
    expect(h.undo(3)).toBe(2)
    expect(h.undo(2)).toBe(1)
    expect(h.undo(1)).toBeNull()
    expect(h.redo(1)).toBe(2)
    expect(h.redo(2)).toBe(3)
    expect(h.redo(3)).toBeNull()
  })
  it('merges a quick run of the same edit and keeps at least 50 steps', () => {
    const h = new History<number>(100)
    h.record(0, 'title:w1', 0)
    h.record(1, 'title:w1', 300)
    h.record(2, 'title:w1', 600)
    expect(h.undo(3)).toBe(0)
    const big = new History<number>(100)
    for (let i = 0; i < 150; i++) big.record(i, '', i * 10_000)
    let n = 0
    let cur: number | null = 150
    while ((cur = big.undo(cur!)) !== null) n++
    expect(n).toBe(100)
  })
  it('separate actions never merge, even when quick', () => {
    const h = new History<number>()
    h.record(0, 'add', 0)
    h.record(1, 'add', 100)
    expect(h.undo(2)).toBe(1)
    expect(h.undo(1)).toBe(0)
  })
  it('a new edit clears redo', () => {
    const h = new History<number>()
    h.record(1, '', 0)
    h.undo(2)
    h.record(1, '', 10_000)
    expect(h.canRedo).toBe(false)
  })
})
