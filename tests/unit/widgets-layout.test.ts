import { describe, expect, it } from 'vitest'
import { bottomOf, breakpointFor, clampRect, colsFor, compact, deriveLayout, firstFree, guidesFor, moveFree, moveWithPush, moveWithSwap, overlaps, type Item } from '../../src/shared/widgets/layout'

const it_ = (id: string, x: number, y: number, w: number, h: number, locked = false): Item => ({ id, rect: { x, y, w, h }, locked })
const at = (items: Item[] | null, id: string) => items!.find((i) => i.id === id)!.rect
const noOverlaps = (items: Item[]) => items.every((a, i) => items.every((b, j) => i === j || !overlaps(a.rect, b.rect)))

describe('collision', () => {
  it('detects overlap but not touching edges', () => {
    expect(overlaps({ x: 0, y: 0, w: 2, h: 2 }, { x: 1, y: 1, w: 2, h: 2 })).toBe(true)
    expect(overlaps({ x: 0, y: 0, w: 2, h: 2 }, { x: 2, y: 0, w: 2, h: 2 })).toBe(false)
    expect(overlaps({ x: 0, y: 0, w: 2, h: 2 }, { x: 0, y: 2, w: 2, h: 2 })).toBe(false)
  })
})

describe('push', () => {
  it('pushes what it lands on down, cascading', () => {
    const items = [it_('a', 0, 0, 4, 2), it_('b', 0, 2, 4, 2), it_('c', 0, 4, 4, 2), it_('m', 6, 0, 4, 2)]
    const out = moveWithPush(items, 'm', { x: 0, y: 1, w: 4, h: 2 })!
    expect(at(out, 'm')).toEqual({ x: 0, y: 1, w: 4, h: 2 })
    expect(at(out, 'a').y).toBeGreaterThanOrEqual(3)
    expect(noOverlaps(out)).toBe(true)
  })

  it('never moves locked widgets, and refuses to cover one', () => {
    const items = [it_('lock', 0, 2, 4, 2, true), it_('a', 0, 0, 4, 2), it_('m', 8, 0, 4, 2)]
    expect(moveWithPush(items, 'm', { x: 0, y: 2, w: 4, h: 2 })).toBeNull()
    const out = moveWithPush(items, 'm', { x: 0, y: 0, w: 4, h: 2 })!
    expect(at(out, 'lock')).toEqual({ x: 0, y: 2, w: 4, h: 2 })
    expect(at(out, 'a').y).toBe(4) // slid past the locked one
    expect(noOverlaps(out)).toBe(true)
  })

  it('does not mutate its input (undo snapshots stay intact)', () => {
    const items = [it_('a', 0, 0, 4, 2), it_('m', 6, 0, 4, 2)]
    const copy = JSON.parse(JSON.stringify(items))
    moveWithPush(items, 'm', { x: 0, y: 0, w: 4, h: 2 })
    expect(items).toEqual(copy)
  })

  it('resizing pushes too', () => {
    const items = [it_('a', 0, 0, 4, 2), it_('b', 0, 2, 4, 2)]
    const out = moveWithPush(items, 'a', { x: 0, y: 0, w: 4, h: 5 })!
    expect(at(out, 'b').y).toBe(5)
  })
})

describe('swap', () => {
  it('trades places with a single widget it lands on', () => {
    const items = [it_('a', 0, 0, 4, 2), it_('b', 4, 0, 4, 2)]
    const out = moveWithSwap(items, 'a', { x: 4, y: 0, w: 4, h: 2 })!
    expect(at(out, 'a')).toEqual({ x: 4, y: 0, w: 4, h: 2 })
    expect(at(out, 'b')).toEqual({ x: 0, y: 0, w: 4, h: 2 })
  })

  it('falls back to push when it lands on several', () => {
    const items = [it_('a', 0, 0, 2, 1), it_('b', 2, 0, 2, 1), it_('m', 0, 3, 4, 1)]
    const out = moveWithSwap(items, 'm', { x: 0, y: 0, w: 4, h: 1 })!
    expect(noOverlaps(out)).toBe(true)
    expect(at(out, 'm').y).toBe(0)
  })
})

describe('freeform', () => {
  it('allows overlap', () => {
    const out = moveFree([it_('a', 0, 0, 100, 100), it_('b', 300, 0, 100, 100)], 'b', { x: 50, y: 50, w: 100, h: 100 })
    expect(overlaps(at(out, 'a'), at(out, 'b'))).toBe(true)
  })
})

describe('compaction', () => {
  it('floats widgets up, keeps order, leaves locked ones', () => {
    const items = [it_('a', 0, 3, 4, 2), it_('b', 0, 8, 4, 2), it_('lock', 6, 5, 2, 2, true)]
    const out = compact(items)
    expect(at(out, 'a').y).toBe(0)
    expect(at(out, 'b').y).toBe(2)
    expect(at(out, 'lock').y).toBe(5)
  })
})

describe('placement and limits', () => {
  it('finds the first free spot', () => {
    expect(firstFree([it_('a', 0, 0, 8, 2)], 4, 2, 12)).toEqual({ x: 8, y: 0, w: 4, h: 2 })
    expect(firstFree([it_('a', 0, 0, 12, 2)], 4, 2, 12)).toEqual({ x: 0, y: 2, w: 4, h: 2 })
  })

  it('clamps to columns and size limits', () => {
    const lim = { min: { w: 2, h: 1 }, max: { w: 6, h: 4 } }
    expect(clampRect({ x: 10, y: -3, w: 9, h: 9 }, 12, lim)).toEqual({ x: 6, y: 0, w: 6, h: 4 })
    expect(clampRect({ x: 0, y: 0, w: 1, h: 0 }, 12, lim)).toEqual({ x: 0, y: 0, w: 2, h: 1 })
    expect(clampRect({ x: 0, y: 0, w: 8, h: 1 }, 4, lim).w).toBe(4) // narrower than min: fits the grid
  })

  it('measures the board height', () => {
    expect(bottomOf([it_('a', 0, 0, 2, 3), it_('b', 0, 5, 2, 4)])).toBe(9)
  })
})

describe('breakpoints', () => {
  it('maps widths to breakpoints and columns', () => {
    expect(breakpointFor(500)).toBe('narrow')
    expect(breakpointFor(1100)).toBe('normal')
    expect(breakpointFor(1920)).toBe('wide')
    expect(colsFor(12, 'narrow')).toBe(6)
    expect(colsFor(12, 'wide')).toBe(16)
  })

  it('derives a narrow layout with no overlaps and nothing off the side', () => {
    const items = [it_('clock', 3, 0, 6, 3), it_('search', 2, 3, 8, 1), it_('left', 0, 4, 6, 3), it_('right', 6, 4, 6, 3)]
    const out = deriveLayout(items, 12, 6, () => undefined)
    expect(noOverlaps(out)).toBe(true)
    expect(out.every((i) => i.rect.x >= 0 && i.rect.x + i.rect.w <= 6)).toBe(true)
    // reading order kept: clock above search above the two panels
    expect(at(out, 'clock').y).toBeLessThan(at(out, 'search').y)
    expect(at(out, 'search').y).toBeLessThan(at(out, 'right').y + 1)
  })

  it('respects a hand-placed rect for that width', () => {
    const items = [{ ...it_('a', 0, 0, 12, 2), override: { x: 0, y: 5, w: 6, h: 2 } }, it_('b', 0, 2, 12, 2)]
    const out = deriveLayout(items, 12, 6, () => undefined)
    expect(at(out, 'a')).toEqual({ x: 0, y: 5, w: 6, h: 2 })
    expect(noOverlaps(out)).toBe(true)
  })
})

describe('alignment guides', () => {
  it('snaps to a neighbour edge and marks where guides cross', () => {
    // top edge 197 is 3px from the 200 line; nothing else is closer
    const g = guidesFor({ x: 103, y: 197, w: 50, h: 60 }, [{ x: 100, y: 0, w: 80, h: 200 }, { x: 0, y: 200, w: 60, h: 40 }], 6)
    expect(g.dx).toBe(-3)
    expect(g.dy).toBe(3)
    expect(g.v).toContain(100)
    expect(g.h).toContain(200)
    expect(g.dots).toContainEqual({ x: 100, y: 200 })
  })

  it('shows nothing when nothing is close', () => {
    const g = guidesFor({ x: 500, y: 500, w: 10, h: 10 }, [{ x: 0, y: 0, w: 10, h: 10 }], 6)
    expect(g).toEqual({ v: [], h: [], dots: [], dx: 0, dy: 0 })
  })
})
