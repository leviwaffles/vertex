// The wallpaper behind the board: its kinds, how far it moves while the board scrolls, the animated
// gradient's shapes, and the sizes of its blur levels. Pure; drawing is in common/background.ts and
// pages/newtab/wallpaper.ts.
import { isHex, mix, normalizeHex, rgbToHex } from './color'
import { mulberry32 } from './random'
import { BLUR_STOPS, GRADIENT_MS, PARALLAX, PHI } from './tokens'
import type { BackgroundSettings } from './types'

export const WALLPAPER_KINDS = ['generated', 'image', 'gradient', 'solid'] as const
export const SOLID_NAMES = ['theme', 'accent1', 'accent2', 'accent3'] as const

/** A theme color or accent by name, or a hex color. Null if it's neither. */
export function cleanSolid(v: unknown): BackgroundSettings['solidColor'] | null {
  if (typeof v !== 'string') return null
  if ((SOLID_NAMES as readonly string[]).includes(v)) return v
  return isHex(v) ? normalizeHex(v) : null
}

/** Repair the wallpaper fields of the (otherwise type-checked) background settings. */
export function cleanWallpaper(bg: BackgroundSettings, def: BackgroundSettings): BackgroundSettings {
  return {
    ...bg,
    kind: WALLPAPER_KINDS.includes(bg.kind) ? bg.kind : def.kind,
    gradientStops: bg.gradientStops === 2 ? 2 : 3,
    solidColor: cleanSolid(bg.solidColor) ?? def.solidColor
  }
}

export interface WallpaperColors {
  accents: [string, string, string]
  /** The theme's page background. */
  bg: string
  dark: boolean
}

/** The fill of a solid wallpaper. */
export function solidFill(color: BackgroundSettings['solidColor'], c: WallpaperColors): string {
  if (color.startsWith('accent')) return c.accents[Number(color.slice(-1)) - 1] ?? c.bg
  return color === 'theme' ? c.bg : color
}

// ---------------- animated gradient ----------------
/** How much accent is in a gradient color; the rest is the page background, so text stays readable. */
const ACCENT_SHARE = 1 - 1 / PHI

/** Two or three colors derived from the accents. Accents that are all alike (single-accent palettes) get shades. */
export function gradientColors(c: WallpaperColors, stops: 2 | 3): string[] {
  const list = c.accents.slice(0, stops)
  const same = list.every((a) => a === list[0])
  return list.map((a, i) => mix(c.bg, a, same ? ACCENT_SHARE / (i + 1) : ACCENT_SHARE))
}

export interface GradientBlob {
  /** Center and radius as fractions of the larger side. */
  x: number
  y: number
  r: number
  /** Index into the colors. */
  color: number
}

/** Where the colors are at a time. Whole turns per period, so the drift loops without a jump. */
export function gradientBlobs(seed: number, ms: number, colors: number): GradientBlob[] {
  const rand = mulberry32(seed * 9973 + 17)
  const turn = (ms / GRADIENT_MS) * Math.PI * 2
  // Two blobs per color, spread around the middle at the golden angle so they don't clump.
  return Array.from({ length: colors * 2 }, (_, i) => {
    const angle = i * Math.PI * 2 * (1 / PHI) + rand() * 0.6
    const dist = 0.2 + 0.3 * rand()
    const dir = rand() < 0.5 ? -1 : 1
    const phase = rand() * Math.PI * 2
    const drift = 0.13 + 0.08 * rand()
    return {
      x: 0.5 + Math.cos(angle) * dist + Math.cos(turn * dir + phase) * drift,
      y: 0.5 + Math.sin(angle) * dist + Math.sin(turn * dir + phase) * drift,
      r: 0.34 + 0.21 * rand(),
      color: i % colors
    }
  })
}

// ---------------- scrolling ----------------
/** Boards' own parallax speed (glass off). */
const BOARD_PARALLAX = 0.35

export interface WallpaperMove {
  mode: 'fixed' | 'scroll' | 'parallax'
  /** px */
  height: number
  /** Fraction of the scroll speed (parallax only). */
  factor: number
}

/**
 * How the wallpaper moves. With glass on it drifts behind the widgets at 1/φ of the scroll speed; a
 * board that asks for its background to scroll along keeps that. An image would be zoomed ever larger
 * on a long board, so its travel stops at 1/φ of a screen and it moves a little slower instead.
 */
export function wallpaperMove(o: { board: WallpaperMove['mode']; kind: BackgroundSettings['kind']; glass: boolean; reduce: boolean; docH: number; winH: number; maxH: number }): WallpaperMove {
  const fixed: WallpaperMove = { mode: 'fixed', height: o.winH, factor: 0 }
  const mode = o.glass && o.board === 'fixed' ? 'parallax' : o.board
  if (mode === 'fixed' || o.kind === 'solid' || (mode === 'parallax' && o.reduce)) return fixed
  const range = Math.max(0, o.docH - o.winH)
  let factor = 0
  let height = Math.ceil(o.docH / o.winH) * o.winH
  if (mode === 'parallax') {
    factor = o.glass ? PARALLAX : BOARD_PARALLAX
    if (o.glass && o.kind === 'image' && range > o.winH) factor = (PARALLAX * o.winH) / range
    height = Math.ceil(o.winH + range * factor)
  }
  // Taller than the biggest canvas browsers draw: stay fixed rather than show a seam.
  return height > o.maxH ? fixed : { mode, height, factor }
}

/** Where a picture goes to cover a box, centered across and from the top (like the page's CSS). */
export function coverRect(iw: number, ih: number, w: number, h: number): { x: number; y: number; w: number; h: number } {
  const k = Math.max(w / iw, h / ih)
  return { x: (w - iw * k) / 2, y: 0, w: iw * k, h: ih * k }
}

// ---------------- blur levels ----------------
/** Most pixels one level may have; a very tall wallpaper gets coarser levels. */
const MAX_LEVEL_PIXELS = 4_000_000
/** The longest side of a level, px: every WebGL2 device takes textures this big. */
const MAX_LEVEL_SIDE = 8192
/** What's blurred away needn't be stored: the resolution of each blur stop. */
const LEVEL_SCALE: Record<(typeof BLUR_STOPS)[number], number> = { 0: 1, 2: 1 / 2, 3: 1 / 2, 5: 1 / 3, 8: 1 / 5, 13: 1 / 8 }

/** The size of each level in px for a wallpaper of w × h CSS px, and the blur to draw it with at that size. */
export function blurLevelSizes(w: number, h: number): { stop: number; w: number; h: number; blur: number }[] {
  return BLUR_STOPS.map((stop) => {
    const k = Math.min(LEVEL_SCALE[stop], Math.sqrt(MAX_LEVEL_PIXELS / Math.max(1, w * h)), MAX_LEVEL_SIDE / Math.max(w, h))
    return { stop, w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)), blur: stop * k }
  })
}

/** The average of RGBA pixels, as hex. */
export function averageColor(d: ArrayLike<number>): string {
  let r = 0, g = 0, b = 0
  for (let i = 0; i < d.length; i += 4) {
    r += d[i]
    g += d[i + 1]
    b += d[i + 2]
  }
  const n = Math.max(1, d.length / 4)
  return rgbToHex({ r: r / n, g: g / n, b: b / n })
}
