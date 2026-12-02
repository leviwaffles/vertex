import { describe, expect, it } from 'vitest'
import { FIB_COLS, SPANS, SIZE_PRESETS, nearestOf, snapSpan, snapX, stepCols, stepSpan, stepX, toFibonacci } from '../../src/shared/widgets/fibsize'
import { clampRect, colsFor, deriveLayout, limitsOn, overlaps, resolveOverlaps, type Item } from '../../src/shared/widgets/layout'
import { cleanBoard, cleanDoc, fibBoard, migrateLegacy, newBoard, newInstance, type Board, type Rect } from '../../src/shared/widgets/model'
import { CATALOG, widgetDef } from '../../src/shared/widgets/catalog'
import { availableStarters, starterBoard } from '../../src/shared/widgets/starters'
import { exportBoards, importBoards } from '../../src/shared/widgets/collection'
import { DEFAULT_WIDGETS } from '../../src/shared/defaults'

const isFib = (n: number) => (SPANS as readonly number[]).includes(n)
const copy = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T
const old = (widgets: [string, number, number, number, number][], cols = 12): Board => {
  const b = { ...newBoard('Old', widgets.map(([t, x, y, w, h]) => ({ ...newInstance(t, { x, y }), rect: { x, y, w, h } }))), grid: { cols, row: 60, gap: 12 } } as Partial<Board>
  delete b.sizing
  return b as Board
}
const valid = (b: Board) => {
  const r = b.widgets.map((w) => w.rect)
  for (const x of r) expect(isFib(x.w) && isFib(x.h) && x.x >= 0 && x.x + x.w <= b.grid.cols && x.y >= 0, JSON.stringify(x)).toBe(true)
  r.forEach((a, i) => r.slice(i + 1).forEach((c) => expect(overlaps(a, c), JSON.stringify([a, c])).toBe(false)))
}

describe('Fibonacci numbers', () => {
  it('snaps to the nearest, ties up', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 10, 12, 40].map((n) => snapSpan(n, 1, 13))).toEqual([1, 2, 3, 5, 5, 5, 8, 8, 13, 13])
    expect(snapSpan(9, 1, 5)).toBe(5)
    expect(snapSpan(1, 3, 13)).toBe(3)
    expect(nearestOf(FIB_COLS, 12)).toBe(13)
  })
  it('steps through sizes and stops at the limits', () => {
    expect([stepSpan(5, 1), stepSpan(5, -1), stepSpan(13, 1, 1, 13), stepSpan(2, -1, 2), stepSpan(5, 0)]).toEqual([8, 3, 13, 2, 5])
    expect([stepCols(13, -1), stepCols(13, 1), stepCols(8, -1)]).toEqual([8, 21, 5])
  })
  it('allows the exact middle for even widths on odd columns', () => {
    expect(snapX(2.4, 8, 13)).toBe(2.5)
    expect(snapX(2.1, 8, 13)).toBe(2)
    expect(snapX(99, 8, 13)).toBe(5)
    expect(snapX(4.2, 5, 13)).toBe(4)
    expect([stepX(2, 1, 8, 13), stepX(2.5, 1, 8, 13), stepX(2.5, -1, 8, 13), stepX(5, 1, 8, 13)]).toEqual([2.5, 3, 2, 5])
  })
})

describe('every widget type', () => {
  it('has only Fibonacci sizes, and a default within its limits', () => {
    for (const d of CATALOG) {
      for (const s of [d.size.default, d.size.min, d.size.max]) expect(isFib(s.w) && isFib(s.h), d.type).toBe(true)
      for (const k of ['w', 'h'] as const) expect(d.size.min[k] <= d.size.default[k] && d.size.default[k] <= d.size.max[k], d.type).toBe(true)
    }
    expect(SIZE_PRESETS.map((p) => `${p.w}x${p.h}`)).toEqual(['1x1', '2x1', '1x2', '3x2', '5x3'])
  })
})

describe('converting a freely sized board', () => {
  it('keeps rows together: 4+4+4 of 12 becomes a full row of 13', () => {
    const b = fibBoard(old([['notes', 0, 0, 4, 4], ['todo', 4, 0, 4, 4], ['weather', 8, 0, 4, 3], ['clock', 0, 4, 12, 2]]))
    valid(b)
    expect(b.widgets.slice(0, 3).map((w) => w.rect.w).sort()).toEqual([3, 5, 5])
    expect(b.widgets.slice(0, 3).map((w) => w.rect.y)).toEqual([0, 0, 0])
    expect(b.widgets[3].rect).toEqual({ x: 0, y: 5, w: 13, h: 2 })
    expect(b.grid).toEqual({ cols: 13, row: 55, gap: 13 })
  })
  it('keeps centered widgets centered and edges at the edges', () => {
    const b = fibBoard(old([['logo', 5, 0, 2, 1], ['clock', 3, 1, 6, 3], ['search', 2, 4, 8, 1], ['notes', 0, 5, 2, 3], ['recent', 10, 5, 2, 3]]))
    valid(b)
    for (const w of b.widgets.slice(0, 3)) expect(w.rect.x * 2 + w.rect.w).toBe(13)
    expect(b.widgets[3].rect.x).toBe(0)
    expect(b.widgets[4].rect.x + b.widgets[4].rect.w).toBe(13)
  })
  it('never overlaps and never falls off, whatever the board', () => {
    let seed = 7
    const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n
    for (let k = 0; k < 200; k++) {
      const cols = [6, 8, 10, 12, 16][rnd(5)]
      const items: Item[] = Array.from({ length: 3 + rnd(12) }, (_, i) => ({ id: `w${i}`, rect: { x: rnd(cols), y: rnd(12), w: 1 + rnd(7), h: 1 + rnd(6) } }))
      const laid = resolveOverlaps(items, cols, () => undefined)
      const z = nearestOf(FIB_COLS, cols)
      const out = toFibonacci(laid.map((i) => ({ id: i.id, rect: i.rect, min: { w: 1, h: 1 }, max: { w: 13, h: 13 } })), cols, z)
      const r = [...out.values()]
      for (const x of r) expect(isFib(x.w) && isFib(x.h) && x.x >= 0 && x.x + x.w <= z).toBe(true)
      r.forEach((a, i) => r.slice(i + 1).forEach((c) => expect(overlaps(a, c), JSON.stringify([a, c])).toBe(false)))
    }
  })
  it('converts saved boards and imports once, and leaves free and freeform boards alone', () => {
    const b = old([['clock', 3, 0, 6, 3]])
    const doc = cleanDoc({ boards: [copy(b)] })!
    expect(doc.boards[0]).toMatchObject({ sizing: 'fib', grid: { cols: 13 } })
    expect(cleanDoc(copy(doc))).toEqual(doc)
    expect(importBoards(copy(exportBoards([b]))).boards[0].sizing).toBe('fib')
    const free = cleanBoard({ ...copy(b), sizing: 'free' })!
    expect(free).toMatchObject({ sizing: 'free', grid: { cols: 12, row: 60, gap: 12 } })
    expect(free.widgets[0].rect).toEqual({ x: 3, y: 0, w: 6, h: 3 })
    const ff = cleanBoard({ ...copy(b), mode: 'freeform', widgets: [{ ...copy(b.widgets[0]), rect: { x: 31, y: 7, w: 333, h: 201 } }] })!
    expect(ff.widgets[0].rect).toEqual({ x: 31, y: 7, w: 333, h: 201 })
  })
  it('snaps odd sizes a file claims are Fibonacci', () => {
    const b = cleanBoard({ ...copy(old([['notes', 0, 0, 4, 7]])), sizing: 'fib', grid: { cols: 12, row: 61, gap: 12 } })!
    expect(b.widgets[0].rect).toMatchObject({ w: 5, h: 8 })
    expect(b.grid).toEqual({ cols: 13, row: 55, gap: 13 })
  })
  it('makes valid starters and a valid first board', () => {
    for (const s of availableStarters()) valid(starterBoard(s.id)!)
    valid(migrateLegacy({ widgets: DEFAULT_WIDGETS.map((w) => ({ ...w })), clockStyle: 'minimal', hour24: false, greeting: 'Hi', greetingByTime: true, notes: '' }).boards[0])
  })
})

describe('at other widths', () => {
  it('steps columns by Fibonacci and stays valid', () => {
    const b = starterBoard(availableStarters()[0].id)!
    for (const bp of ['narrow', 'wide'] as const) {
      const cols = colsFor(b.grid.cols, bp, true)
      expect(cols).toBe(bp === 'narrow' ? 8 : 21)
      const lim = (id: string) => limitsOn(widgetDef(b.widgets.find((w) => w.id === id)!.type)?.size, true, 13, cols)
      const laid = resolveOverlaps(deriveLayout(b.widgets.map((w) => ({ id: w.id, rect: w.rect })), 13, cols, lim), cols, lim)
      for (const i of laid) expect(isFib(i.rect.w) && isFib(i.rect.h) && i.rect.x + i.rect.w <= cols).toBe(true)
    }
    expect(colsFor(12, 'narrow')).toBe(6)
  })
  it('clamps to Fibonacci only where asked', () => {
    const r: Rect = { x: 1, y: 0, w: 4, h: 4 }
    expect(clampRect(r, 13, { min: { w: 1, h: 1 }, max: { w: 13, h: 13 }, fib: true })).toMatchObject({ w: 5, h: 5 })
    expect(clampRect(r, 13, { min: { w: 1, h: 1 }, max: { w: 13, h: 13 } })).toMatchObject({ w: 4, h: 4 })
  })
})
