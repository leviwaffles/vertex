// The board layout engine. Pure functions over rectangles (no DOM), so it's fully unit-tested.
// Grid mode works in cells; freeform mode in pixels. Every function returns new arrays and never
// mutates its input, so callers can keep snapshots for undo.
import type { Breakpoint, Rect } from './model'
import type { Size } from './catalog'
import { snapSpan, snapX, stepCols } from './fibsize'

export interface Item {
  id: string
  rect: Rect
  locked?: boolean
}

export interface Limits {
  min: Size
  max: Size
  /** Only Fibonacci widths and heights (the board's sizes setting). */
  fib?: boolean
}

export const overlaps = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

const clone = (items: Item[]): Item[] => items.map((i) => ({ ...i, rect: { ...i.rect } }))

/** Keep a grid rect inside the columns and within the widget's size limits. */
export function clampRect(r: Rect, cols: number, lim?: Limits): Rect {
  const minW = Math.min(cols, lim?.min.w ?? 1)
  const maxW = Math.min(cols, lim?.max.w ?? cols)
  if (lim?.fib) {
    const fw = snapSpan(r.w, minW, maxW)
    return { x: snapX(r.x, fw, cols), y: Math.max(0, Math.round(r.y)), w: fw, h: snapSpan(r.h, lim.min.h, lim.max.h) }
  }
  const w = Math.max(minW, Math.min(maxW, Math.round(r.w)))
  const h = Math.max(lim?.min.h ?? 1, Math.min(lim?.max.h ?? 1000, Math.round(r.h)))
  const x = Math.max(0, Math.min(cols - w, Math.round(r.x)))
  const y = Math.max(0, Math.round(r.y))
  return { x, y, w, h }
}

/** Lowest bottom edge (board height in rows). */
export const bottomOf = (items: Item[]): number => items.reduce((m, i) => Math.max(m, i.rect.y + i.rect.h), 0)

/**
 * Move (or resize) one item to `target`, pushing anything it lands on downward, cascading, and
 * routing pushed items below locked ones. Returns null when the target covers a locked item.
 */
export function moveWithPush(items: Item[], id: string, target: Rect): Item[] | null {
  const out = clone(items)
  const moved = out.find((i) => i.id === id)
  if (!moved) return null
  moved.rect = { ...target }
  if (out.some((o) => o !== moved && o.locked && overlaps(o.rect, moved.rect))) return null
  const queue: Item[] = [moved]
  let guard = 0
  while (queue.length && guard++ < 10_000) {
    const m = queue.shift()!
    for (const o of out) {
      if (o === m || !overlaps(o.rect, m.rect)) continue
      if (o === moved) {
        // A pushed item ran into the one being moved: it goes below it instead.
        m.rect.y = moved.rect.y + moved.rect.h
        queue.push(m)
        break
      }
      if (o.locked) {
        // Locked items never move; whatever hits one slides below it.
        if (m === moved) return null
        m.rect.y = o.rect.y + o.rect.h
        queue.push(m)
        break
      }
      o.rect.y = m.rect.y + m.rect.h
      queue.push(o)
    }
  }
  return out
}

/**
 * Swap: if the target lands on exactly one unlocked item that fits where the moved item came from,
 * they trade places; otherwise behave like push.
 */
export function moveWithSwap(items: Item[], id: string, target: Rect): Item[] | null {
  const src = items.find((i) => i.id === id)
  if (!src) return null
  const hits = items.filter((o) => o.id !== id && overlaps(o.rect, target))
  if (hits.length === 1 && !hits[0].locked) {
    const other = hits[0]
    const otherAt: Rect = { x: src.rect.x, y: src.rect.y, w: other.rect.w, h: other.rect.h }
    const rest = items.filter((o) => o.id !== id && o.id !== other.id)
    if (!rest.some((o) => overlaps(o.rect, otherAt) || overlaps(o.rect, target)) && !overlaps(otherAt, target)) {
      return items.map((o) => (o.id === id ? { ...o, rect: { ...target } } : o.id === other.id ? { ...o, rect: otherAt } : { ...o, rect: { ...o.rect } }))
    }
  }
  return moveWithPush(items, id, target)
}

/** Freeform: just place it (overlap allowed). */
export function moveFree(items: Item[], id: string, target: Rect): Item[] {
  return items.map((o) => (o.id === id ? { ...o, rect: { ...target } } : { ...o, rect: { ...o.rect } }))
}

/** Float everything up as far as it goes (locked items stay), keeping reading order. */
export function compact(items: Item[]): Item[] {
  const out = clone(items)
  const placed = out.filter((i) => i.locked)
  const order = out.filter((i) => !i.locked).sort((a, b) => a.rect.y - b.rect.y || a.rect.x - b.rect.x)
  for (const it of order) {
    let y = it.rect.y
    while (y > 0 && !placed.some((p) => overlaps(p.rect, { ...it.rect, y: y - 1 }))) y--
    // It may have been pushed into something on the way; settle at the first free row from the top.
    while (placed.some((p) => overlaps(p.rect, { ...it.rect, y }))) y++
    it.rect.y = y
    placed.push(it)
  }
  return out
}

/** First free spot (top-left first) for a w×h widget. */
export function firstFree(items: Item[], w: number, h: number, cols: number): Rect {
  const ww = Math.min(w, cols)
  for (let y = 0; y < 10_000; y++) {
    for (let x = 0; x + ww <= cols; x++) {
      const r = { x, y, w: ww, h }
      if (!items.some((i) => overlaps(i.rect, r))) return r
    }
  }
  return { x: 0, y: bottomOf(items), w: ww, h }
}

// ---------------- responsive breakpoints ----------------
export const NARROW_MAX = 760
export const WIDE_MIN = 1500

export function breakpointFor(width: number): Breakpoint {
  return width < NARROW_MAX ? 'narrow' : width >= WIDE_MIN ? 'wide' : 'normal'
}

/** Columns at a breakpoint: one Fibonacci step down or up; on free-size boards narrow halves the grid and wide adds a third. */
export function colsFor(cols: number, bp: Breakpoint, fib = false): number {
  if (fib && bp !== 'normal') return stepCols(cols, bp === 'narrow' ? -1 : 1)
  if (bp === 'narrow') return Math.max(4, Math.round(cols / 2))
  if (bp === 'wide') return Math.round((cols * 4) / 3)
  return cols
}

/**
 * Layout for a breakpoint. "normal" is the main layout as placed. Other widths are derived from it:
 * hand-placed rects for that width win; everything else keeps reading order (top-to-bottom,
 * left-to-right), scales to the new column count, and settles into the first free space below its
 * scaled position, so nothing overlaps or falls off the side.
 */
export function deriveLayout(
  items: (Item & { override?: Rect })[],
  fromCols: number,
  toCols: number,
  limits: (id: string) => Limits | undefined
): Item[] {
  if (fromCols === toCols && items.every((i) => !i.override)) return clone(items)
  const placed: Item[] = []
  for (const it of items) if (it.override) placed.push({ id: it.id, locked: it.locked, rect: clampRect(it.override, toCols, limits(it.id)) })
  const k = toCols / fromCols
  const rest = items.filter((i) => !i.override).sort((a, b) => a.rect.y - b.rect.y || a.rect.x - b.rect.x)
  for (const it of rest) {
    const lim = limits(it.id)
    const want = clampRect({ x: it.rect.x * k, y: it.rect.y, w: Math.max(1, it.rect.w * k), h: it.rect.h }, toCols, lim)
    let r = want
    // Slide down until it fits (and, if it can't fit at that x, try from the left edge).
    for (let guard = 0; placed.some((p) => overlaps(p.rect, r)) && guard < 10_000; guard++) {
      const leftFit = { ...r, x: 0 }
      r = !placed.some((p) => overlaps(p.rect, leftFit)) && r.x !== 0 && toCols < fromCols ? leftFit : { ...r, y: r.y + 1 }
    }
    placed.push({ id: it.id, locked: it.locked, rect: r })
  }
  // Order as given, then remove gaps the reflow left behind. Hand-placed rects stay exactly where
  // they were put (treated as locked while compacting).
  const byId = new Map(placed.map((p) => [p.id, p]))
  const pinnedIds = new Set(items.filter((i) => i.override).map((i) => i.id))
  const settled = compact(items.map((i) => ({ ...byId.get(i.id)!, locked: byId.get(i.id)!.locked || pinnedIds.has(i.id) })))
  return settled.map((s) => ({ ...s, locked: items.find((i) => i.id === s.id)!.locked }))
}

/**
 * Safety net for any layout about to be shown: every rect inside the columns and within its limits,
 * and anything still overlapping (e.g. hand-placed narrow rects after the column count changed) moved
 * down in reading order until nothing overlaps.
 */
export function resolveOverlaps(items: Item[], cols: number, limits: (id: string) => Limits | undefined): Item[] {
  const out = items.map((i) => ({ ...i, rect: clampRect(i.rect, cols, limits(i.id)) }))
  const settled: Item[] = []
  for (const it of [...out].sort((a, b) => a.rect.y - b.rect.y || a.rect.x - b.rect.x)) {
    let hit: Item | undefined
    let guard = 0
    while ((hit = settled.find((s) => overlaps(s.rect, it.rect))) && guard++ < 10_000) it.rect.y = hit.rect.y + hit.rect.h
    settled.push(it)
  }
  return out
}

/** A widget's size limits on a board; on a grid wider than the board's own, they grow with it. */
export function limitsOn(size: { min: Size; max: Size } | undefined, fib: boolean, baseCols: number, cols: number): Limits | undefined {
  if (!size) return undefined
  if (!fib) return { min: size.min, max: size.max }
  const k = Math.max(1, cols / baseCols)
  return { min: size.min, max: k > 1 ? { w: snapSpan(size.max.w * k), h: size.max.h } : size.max, fib: true }
}

// ---------------- alignment guides (the Vertex motif: lines that meet at a point) ----------------
export interface PxRect {
  x: number
  y: number
  w: number
  h: number
}

export interface Guides {
  /** x positions of vertical guide lines */
  v: number[]
  /** y positions of horizontal guide lines */
  h: number[]
  /** where a vertical and a horizontal guide cross: draw a small dot */
  dots: { x: number; y: number }[]
  /** offset to apply so the moving rect snaps onto the guides */
  dx: number
  dy: number
}

/**
 * Guides for a rectangle being dragged: its left/center/right and top/middle/bottom against the
 * same lines of every other rectangle, within `tol` px. Returns the snap offset and the lines.
 */
export function guidesFor(moving: PxRect, others: PxRect[], tol = 6): Guides {
  const xs = (r: PxRect) => [r.x, r.x + r.w / 2, r.x + r.w]
  const ys = (r: PxRect) => [r.y, r.y + r.h / 2, r.y + r.h]
  let bestX: { d: number; at: number } | null = null
  let bestY: { d: number; at: number } | null = null
  for (const o of others) {
    for (const a of xs(moving)) for (const b of xs(o)) if (Math.abs(b - a) <= tol && (!bestX || Math.abs(b - a) < Math.abs(bestX.d))) bestX = { d: b - a, at: b }
    for (const a of ys(moving)) for (const b of ys(o)) if (Math.abs(b - a) <= tol && (!bestY || Math.abs(b - a) < Math.abs(bestY.d))) bestY = { d: b - a, at: b }
  }
  const dx = bestX?.d ?? 0
  const dy = bestY?.d ?? 0
  const snapped = { ...moving, x: moving.x + dx, y: moving.y + dy }
  // Every line the snapped rect now shares with another rect (there can be several).
  const v = new Set<number>()
  const hz = new Set<number>()
  for (const o of others) {
    for (const a of xs(snapped)) for (const b of xs(o)) if (Math.abs(a - b) < 0.5) v.add(Math.round(b))
    for (const a of ys(snapped)) for (const b of ys(o)) if (Math.abs(a - b) < 0.5) hz.add(Math.round(b))
  }
  const vl = [...v].sort((a, b) => a - b)
  const hl = [...hz].sort((a, b) => a - b)
  const dots: { x: number; y: number }[] = []
  for (const x of vl) for (const y of hl) dots.push({ x, y })
  return { v: vl, h: hl, dots, dx, dy }
}

// ---------------- z-order (freeform) ----------------
export function bringForward(items: { id: string; z: number }[], id: string): Map<string, number> {
  const max = Math.max(0, ...items.map((i) => i.z))
  return new Map(items.map((i) => [i.id, i.id === id ? max + 1 : i.z]))
}

export function sendBackward(items: { id: string; z: number }[], id: string): Map<string, number> {
  const min = Math.min(0, ...items.map((i) => i.z))
  return new Map(items.map((i) => [i.id, i.id === id ? min - 1 : i.z]))
}

// ---------------- several items at once (multi-select) ----------------
/**
 * Put several items at new rects together (a group move, align or distribute), then push anything
 * they now overlap downward, cascading in reading order. The moved items keep exactly their targets.
 * Returns null when a target covers a locked item.
 */
export function moveMany(items: Item[], targets: Map<string, Rect>): Item[] | null {
  const out = clone(items)
  for (const it of out) {
    const t = targets.get(it.id)
    if (t) it.rect = { ...t }
  }
  for (const m of out) {
    if (!targets.has(m.id)) continue
    if (out.some((o) => o !== m && o.locked && !targets.has(o.id) && overlaps(o.rect, m.rect))) return null
  }
  const settled = out.filter((i) => targets.has(i.id) || i.locked)
  const rest = out.filter((i) => !targets.has(i.id) && !i.locked).sort((a, b) => a.rect.y - b.rect.y || a.rect.x - b.rect.x)
  for (const o of rest) {
    let guard = 0
    let hit: Item | undefined
    while ((hit = settled.find((s) => overlaps(s.rect, o.rect))) && guard++ < 10_000) o.rect.y = hit.rect.y + hit.rect.h
    settled.push(o)
  }
  return out
}

export type AlignEdge = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom'

/** Line up rects along one edge (or center) of their combined bounds. Returns new rects by id. */
export function alignRects(rects: Map<string, Rect>, edge: AlignEdge, round = true): Map<string, Rect> {
  const list = [...rects.values()]
  const minX = Math.min(...list.map((r) => r.x))
  const maxX = Math.max(...list.map((r) => r.x + r.w))
  const minY = Math.min(...list.map((r) => r.y))
  const maxY = Math.max(...list.map((r) => r.y + r.h))
  const R = (n: number) => (round ? Math.round(n) : n)
  const out = new Map<string, Rect>()
  for (const [id, r] of rects) {
    const n = { ...r }
    if (edge === 'left') n.x = minX
    if (edge === 'right') n.x = maxX - r.w
    if (edge === 'center') n.x = R((minX + maxX) / 2 - r.w / 2)
    if (edge === 'top') n.y = minY
    if (edge === 'bottom') n.y = maxY - r.h
    if (edge === 'middle') n.y = R((minY + maxY) / 2 - r.h / 2)
    out.set(id, n)
  }
  return out
}

/** Even gaps between 3+ rects along one axis, keeping the first and last where they are. */
export function distributeRects(rects: Map<string, Rect>, axis: 'x' | 'y', round = true): Map<string, Rect> {
  const out = new Map([...rects].map(([id, r]) => [id, { ...r }]))
  if (rects.size < 3) return out
  const size = axis === 'x' ? 'w' : 'h'
  const sorted = [...out.entries()].sort((a, b) => a[1][axis] - b[1][axis])
  const first = sorted[0][1]
  const last = sorted[sorted.length - 1][1]
  const span = last[axis] + last[size] - first[axis]
  const total = sorted.reduce((s, [, r]) => s + r[size], 0)
  const gap = (span - total) / (sorted.length - 1)
  let at = first[axis]
  for (const [, r] of sorted) {
    r[axis] = round ? Math.round(at) : at
    at += r[size] + gap
  }
  return out
}
