// The glass as a lens: which widgets the compositor draws, the shape of each one, and how far a lens bends
// what's behind it. Pure; drawing is in pages/newtab/glass/. The shader repeats bend() in GLSL.
import type { GlassSettings } from './glass'
import { LENS, PHI } from './tokens'

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

/** May glass be drawn with WebGL at all? Battery saver is the simple (CSS) glass; Solid needs no drawing. */
export function wantsLens(g: GlassSettings): boolean {
  return g.enabled && g.performance !== 'saver'
}

/** How wide the curved edge is: the widest on big shapes, never past a sharp corner or the middle. */
export function bevelFor(w: number, h: number, radius: number): number {
  const side = Math.min(w, h)
  const b = Math.min(LENS.bevelMax, Math.max(LENS.bevelMin, side / PHI ** 4))
  return Math.min(b, Math.max(LENS.bevelMin, radius), side / 2)
}

/** How thick the glass is: thin strips get thinner glass, or their edges would bend past the other side. */
export function depthFor(w: number, h: number): number {
  return Math.min(LENS.depth, Math.min(w, h) / PHI)
}

/**
 * How far inward (px) the edge bends the view at `inside` px from the rim: Snell's law on a squircle
 * profile, flat past the bevel. Strongest at the rim, 0 in the middle.
 */
export function bend(inside: number, bevel: number, depth: number): number {
  const u = 1 - Math.min(1, Math.max(0, inside / bevel)) // 1 at the rim, 0 where it's flat
  const slope = (u ** 3 / Math.max(1e-3, 1 - u ** 4) ** 0.75) * (depth / bevel)
  const sin1 = slope / Math.hypot(1, slope)
  const a = Math.asin(sin1) - Math.asin(sin1 / LENS.index)
  const height = (1 - u ** 4) ** 0.25
  return Math.tan(a) * depth * ((1 + height) / 2)
}

/** Floats per shape: seven texels of the shapes texture. */
export const SHAPE_TEXELS = 7
/** The most shapes one shape flows together with. */
export const MAX_NEIGHBORS = 4
export const SHAPE_FLOATS = SHAPE_TEXELS * 4

export interface LensShape extends Box {
  radius: number
  alpha: number
  /** Index into the blur levels. */
  level: number
  /** 0..1 */
  refraction: number
  chromatic: boolean
  highlights: boolean
  /** 0..1 */
  veil: number
  /** RGB 0..1 */
  tint: [number, number, number]
  /** 0..1 */
  tintStrength: number
  /** 0..1: the cursor rests on it (a brighter rim). */
  hover?: number
  /** Extra refraction for a moment, as a fraction (search bar focus). */
  boost?: number
  /** 0..1: the focus ring (the search bar's, drawn with its stretched glass). */
  ring?: number
  /** 0..1: a layer of the scheme's background under the content, so its text reads; toward the dark one or the light one. */
  dim?: number
  dimDark?: boolean
  /** Shapes it flows together with (indexes into the list), and how far, px. */
  next?: number[]
  merge?: number
}

/** One shape as the shader reads it. */
export function packShape(s: LensShape, out: Float32Array, at: number): void {
  const r = Math.max(0, Math.min(s.radius, s.w / 2, s.h / 2))
  out.set([s.x + s.w / 2, s.y + s.h / 2, s.w / 2, s.h / 2], at)
  out.set([r, bevelFor(s.w, s.h, r), depthFor(s.w, s.h) * s.refraction, s.alpha], at + 4)
  out.set([s.level, s.chromatic ? 1 : 0, s.highlights ? 1 : 0, s.veil], at + 8)
  out.set([...s.tint, s.tintStrength], at + 12)
  out.set([s.refraction, s.hover ?? 0, s.boost ?? 0, s.next?.length ? (s.merge ?? 0) : 0], at + 16)
  const n = s.next ?? []
  out.set([0, 1, 2, 3].map((i) => n[i] ?? -1), at + 20)
  out.set([s.ring ?? 0, s.dim ?? 0, s.dimDark ? 1 : 0, 0], at + 24)
}

/** The gap between two boxes, px (0 when they touch or overlap). */
export function gap(a: Box, b: Box): number {
  return Math.hypot(Math.max(0, a.x - b.x - b.w, b.x - a.x - a.w), Math.max(0, a.y - b.y - b.h, b.y - a.y - a.h))
}

/**
 * Which shapes flow together like liquid: those closer than `merge` px where at least one is moving (being
 * dragged, growing, shrinking, emerging) and both allow it. Shapes at rest on the grid keep their own edges:
 * the grid's gaps are narrower than the merge distance, so otherwise every board would be one blob.
 */
export function mergeNeighbors(shapes: (Box & { moving: boolean; merging: boolean })[], merge: number): number[][] {
  return shapes.map((a, i) =>
    shapes
      .map((b, j) => ({ j, d: gap(a, b) }))
      .filter(({ j, d }) => j !== i && d < merge && a.merging && shapes[j].merging && (a.moving || shapes[j].moving))
      .sort((p, q) => p.d - q.d)
      .slice(0, MAX_NEIGHBORS)
      .map(({ j }) => j)
  )
}

/** Polynomial smooth minimum (as the shader's): the union of two distances, filleted over `k` px. */
export function smin(a: number, b: number, k: number): number {
  if (k <= 0) return Math.min(a, b)
  const h = Math.min(1, Math.max(0, 0.5 + (0.5 * (b - a)) / k))
  return b + (a - b) * h - k * h * (1 - h)
}

/** A droplet: what a widget grows from and shrinks into, a circle in the middle of its box. 0 = droplet, 1 = the box. */
export function droplet(box: Box, radius: number, p: number): Box & { radius: number } {
  const d = Math.min(box.w, box.h) / PHI ** 2
  const lerp = (a: number, b: number) => a + (b - a) * p
  const w = lerp(d, box.w), h = lerp(d, box.h)
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h, radius: lerp(d / 2, radius) }
}

/**
 * Which boxes lie on top of another one, in drawing order. Those need to blur what's under them, which the
 * canvas behind the page can't see.
 */
export function onTop(boxes: Box[]): boolean[] {
  return boxes.map((a, i) => boxes.slice(0, i).some((b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h))
}

/** Where the canvas sits in the document: around the window, inside the page. Whole device pixels. */
export function canvasWindow(scroll: number, winH: number, docH: number, dpr: number): { top: number; height: number } {
  const px = (v: number) => Math.round(v * dpr) / dpr
  const height = Math.floor(Math.min(docH, winH + 2 * LENS.overscan) * dpr) / dpr
  return { top: px(Math.max(0, Math.min(scroll - LENS.overscan, docH - height))), height }
}
