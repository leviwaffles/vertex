// Fibonacci widget sizes: on a board that uses them (the default) every width and height is a Fibonacci
// number of cells, the grid has a Fibonacci number of columns, and row height and gap are Fibonacci
// pixels. Pure functions; converting older, freely sized boards is here too.
import type { Rect } from './model'

/** Widths and heights in cells (21 only appears as a width on very wide windows). */
export const SPANS = [1, 2, 3, 5, 8, 13, 21] as const
export const FIB_COLS = [5, 8, 13, 21] as const
export const FIB_ROWS = [21, 34, 55, 89, 144, 233] as const
export const FIB_GAPS = [0, 1, 2, 3, 5, 8, 13, 21, 34] as const
/** The named sizes, offered first. */
export const SIZE_PRESETS: { w: number; h: number; name: string }[] = [
  { w: 1, h: 1, name: 'Small' },
  { w: 2, h: 1, name: 'Wide' },
  { w: 1, h: 2, name: 'Tall' },
  { w: 3, h: 2, name: 'Large' },
  { w: 5, h: 3, name: 'Hero' }
]

/** The closest number in a list (ties go up). */
export function nearestOf(list: readonly number[], v: number): number {
  return list.reduce((best, s) => (Math.abs(s - v) <= Math.abs(best - v) && (Math.abs(s - v) < Math.abs(best - v) || s > best) ? s : best))
}

/** The closest allowed span between min and max (ties go up). */
export function snapSpan(v: number, min = 1, max = 21): number {
  const ok = SPANS.filter((s) => s >= min && s <= max)
  return ok.length ? nearestOf(ok, v) : Math.max(1, Math.min(max, Math.max(min, Math.round(v))))
}

/** The next span up or down within the limits. */
export function stepSpan(v: number, dir: number, min = 1, max = 21): number {
  if (!dir) return v
  const ok = SPANS.filter((s) => s >= min && s <= max)
  const next = dir > 0 ? ok.find((s) => s > v) : [...ok].reverse().find((s) => s < v)
  return next ?? v
}

/**
 * Where a widget may sit across: any column, or exactly in the middle. (13 columns have no middle for an
 * even width, so the middle is allowed as a half step; otherwise a search bar could never be centered.)
 */
export function snapX(x: number, w: number, cols: number): number {
  const mid = (cols - w) / 2
  if (mid >= 0 && !Number.isInteger(mid) && Math.abs(x - mid) <= 0.25) return mid
  return Math.max(0, Math.min(Math.max(0, cols - w), Math.round(x)))
}

/** The next place to the left or right. */
export function stepX(x: number, dir: number, w: number, cols: number): number {
  const mid = (cols - w) / 2
  const spots = Array.from({ length: Math.max(1, cols - w + 1) }, (_, i) => i)
  if (mid > 0 && !Number.isInteger(mid)) spots.push(mid)
  spots.sort((a, b) => a - b)
  const next = dir > 0 ? spots.find((s) => s > x + 1e-6) : [...spots].reverse().find((s) => s < x - 1e-6)
  return next ?? x
}

/** Columns one Fibonacci step up or down (narrow and wide windows). */
export function stepCols(cols: number, dir: -1 | 1): number {
  const all = [3, 5, 8, 13, 21, 34]
  const i = all.indexOf(nearestOf(all, cols))
  return all[Math.max(0, Math.min(all.length - 1, i + dir))]
}

export interface ConvertItem {
  id: string
  rect: Rect
  min: { w: number; h: number }
  max: { w: number; h: number }
}

const EPS = 1e-6
const xHit = (a: Rect, b: Rect) => a.x < b.x + b.w - EPS && b.x < a.x + a.w - EPS
const yHit = (a: Rect, b: Rect) => a.y < b.y + b.h - EPS && b.y < a.y + a.h - EPS

/**
 * A freely sized layout as a Fibonacci one, keeping what's beside and above what: widths and heights go to
 * the nearest Fibonacci number, then a row that no longer fits gives some widgets the next size down
 * (4+4+4 on 12 columns becomes 5+5+3 on 13). Centered widgets stay centered, edges stay at the edges,
 * and the empty space between rows is kept.
 */
export function toFibonacci(items: ConvertItem[], fromCols: number, cols: number): Map<string, Rect> {
  const k = cols / fromCols
  const list = items.map((i) => {
    const maxW = Math.min(cols, i.max.w)
    const minW = Math.min(cols, i.min.w)
    return { ...i, minW, maxW, w: snapSpan(i.rect.w, minW, maxW), h: snapSpan(i.rect.h, i.min.h, i.max.h) }
  })
  type L = (typeof list)[number]
  // Full-width stays full-width.
  for (const i of list) if (i.rect.w >= fromCols) i.w = snapSpan(cols, i.minW, i.maxW)
  const leftOf = new Map<L, L[]>()
  const rightOf = new Map<L, L[]>()
  for (const a of list) {
    leftOf.set(a, list.filter((b) => b !== a && yHit(a.rect, b.rect) && b.rect.x + b.rect.w <= a.rect.x + EPS))
    rightOf.set(a, list.filter((b) => b !== a && yHit(a.rect, b.rect) && a.rect.x + a.rect.w <= b.rect.x + EPS))
  }
  const byX = [...list].sort((a, b) => a.rect.x - b.rect.x)
  const before = new Map<L, number>()
  const after = new Map<L, number>()
  const measure = () => {
    for (const a of byX) before.set(a, Math.max(0, ...leftOf.get(a)!.map((b) => before.get(b)! + b.w)))
    for (const a of [...byX].reverse()) after.set(a, Math.max(0, ...rightOf.get(a)!.map((b) => after.get(b)! + b.w)))
  }
  for (let guard = 0; guard < 1000; guard++) {
    measure()
    const tight = list.filter((a) => before.get(a)! + a.w + after.get(a)! > cols && stepSpan(a.w, -1, a.minW, a.maxW) < a.w)
    if (!tight.length) break
    // The one that grew most (then the widest, then the rightmost) gives way.
    tight.sort((a, b) => b.w - b.rect.w * k - (a.w - a.rect.w * k) || b.w - a.w || b.rect.x - a.rect.x)
    tight[0].w = stepSpan(tight[0].w, -1, tight[0].minW, tight[0].maxW)
  }
  measure()
  const out = new Map<string, Rect>()
  for (const a of byX) {
    const centered = Math.abs(a.rect.x * 2 + a.rect.w - fromCols) < EPS
    const want = centered ? (cols - a.w) / 2 : a.rect.x <= EPS ? 0 : a.rect.x + a.rect.w >= fromCols - EPS ? cols - a.w : (a.rect.x + a.rect.w / 2) * k - a.w / 2
    const lo = Math.max(0, ...leftOf.get(a)!.map((b) => out.get(b.id)!.x + b.w))
    const hi = cols - a.w - after.get(a)!
    const x = snapX(Math.max(Math.min(want, Math.max(hi, 0)), lo), a.w, cols)
    out.set(a.id, { x: x < lo - EPS ? Math.ceil(lo) : x, y: a.rect.y, w: a.w, h: a.h })
  }
  // Down: under whatever was right above (or now is), with the same gap.
  const done: L[] = []
  for (const a of [...list].sort((p, q) => p.rect.y - q.rect.y || p.rect.x - q.rect.x)) {
    const r = out.get(a.id)!
    const above = done.filter((b) => b.rect.y + b.rect.h <= a.rect.y + EPS && xHit(a.rect, b.rect))
    const gap = above.length ? Math.min(...above.map((b) => a.rect.y - (b.rect.y + b.rect.h))) : 0
    const near = above.filter((b) => a.rect.y - (b.rect.y + b.rect.h) <= gap + EPS)
    r.y = near.length ? Math.max(...near.map((b) => out.get(b.id)!.y + b.h)) + gap : a.rect.y
    for (let hit: L | undefined, guard = 0; guard < 1000 && (hit = done.find((b) => xHit(out.get(b.id)!, r) && yHit(out.get(b.id)!, r))); guard++) r.y = out.get(hit.id)!.y + hit.h
    done.push(a)
  }
  return out
}
