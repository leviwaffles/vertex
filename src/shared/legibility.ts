// Adaptive legibility (LIQUID-GLASS.md §6): how bright the wallpaper is under each glass widget, which text
// scheme its content gets (light on dark, or dark on light, switched with hysteresis), and how much dimming
// keeps its text at 4.5:1 when the wallpaper under it is busy. Pure.
import { hexToRgb, luminance } from './color'
import { LUMA } from './tokens'

/** The wallpaper, small: relative luminance (0..1, linear) per cell, row by row. */
export interface LumaMap {
  w: number
  h: number
  y: Float32Array
}

const toLinear = (c: number) => {
  const v = c / 255
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}
const toSrgb = (y: number) => (y <= 0.0031308 ? 12.92 * y : 1.055 * y ** (1 / 2.4) - 0.055)

/** Relative luminance of RGBA pixels. */
export function lumaMap(px: ArrayLike<number>, w: number, h: number): LumaMap {
  const y = new Float32Array(w * h)
  for (let i = 0; i < w * h; i++) y[i] = 0.2126 * toLinear(px[i * 4]) + 0.7152 * toLinear(px[i * 4 + 1]) + 0.0722 * toLinear(px[i * 4 + 2])
  return { w, h, y }
}

/** Perceived lightness, 0..1 (CIE L* / 100): what the 0.45 / 0.55 switch points are measured in. */
export const lightness = (y: number) => (y > 216 / 24389 ? 116 * Math.cbrt(y) - 16 : (24389 / 27) * y) / 100

export interface Under {
  /** Mean, darkest tenth and brightest tenth, relative luminance. */
  mean: number
  lo: number
  hi: number
}

/** What lies under a box given as fractions of the map (0..1), clipped to it. Null when none of it is on the map. */
export function under(map: LumaMap, x0: number, y0: number, x1: number, y1: number): Under | null {
  const cx0 = Math.max(0, Math.floor(x0 * map.w)), cx1 = Math.min(map.w, Math.ceil(x1 * map.w))
  const cy0 = Math.max(0, Math.floor(y0 * map.h)), cy1 = Math.min(map.h, Math.ceil(y1 * map.h))
  if (cx1 <= cx0 || cy1 <= cy0) return null
  const list: number[] = []
  for (let y = cy0; y < cy1; y++) for (let x = cx0; x < cx1; x++) list.push(map.y[y * map.w + x])
  list.sort((a, b) => a - b)
  const at = (q: number) => list[Math.min(list.length - 1, Math.floor(q * list.length))]
  return { mean: list.reduce((s, v) => s + v, 0) / list.length, lo: at(0.1), hi: at(0.9) }
}

/** The glass over a luminance: the theme's surface veil, then the tint (as the shader does it, in sRGB). */
export function throughGlass(y: number, look: { veil: number; surface: string; tint: string | null; tintStrength: number }): number {
  let v = toSrgb(y)
  v += (toSrgb(luminance(look.surface)) - v) * look.veil
  if (look.tint && look.tintStrength) {
    const s = look.tintStrength
    v = v + (toSrgb(luminance(look.tint)) - v) * s + s * (v - 0.5)
  }
  return toLinear(Math.min(1, Math.max(0, v)) * 255)
}

export type Scheme = 'dark-text' | 'light-text'

/** Dark text above 0.55 lightness, light text below 0.45; in between it stays as it was, so it doesn't flicker. */
export function nextScheme(prev: Scheme | null, y: number): Scheme {
  const l = lightness(y)
  if (l > LUMA.up) return 'dark-text'
  if (l < LUMA.down) return 'light-text'
  return prev ?? (l >= (LUMA.up + LUMA.down) / 2 ? 'dark-text' : 'light-text')
}

/** Contrast of a color with a luminance. */
const contrastY = (hex: string, y: number) => {
  const a = luminance(hex)
  return (Math.max(a, y) + 0.05) / (Math.min(a, y) + 0.05)
}

/**
 * How much of `tone` to lay under the content so `text` reads at `min` (4.5:1) even where the wallpaper is worst
 * for it, in steps of 5%, at most 89%. 0 when it already does.
 */
export function dimFor(text: string, worst: number, tone: string, min: number = LUMA.minContrast): number {
  const t = hexToRgb(tone)
  const g = toSrgb(worst) * 255
  for (let a = 0; a < 0.9; a += 0.05) {
    const mixed = [t.r, t.g, t.b].map((c) => g + (c - g) * a)
    const y = 0.2126 * toLinear(mixed[0]) + 0.7152 * toLinear(mixed[1]) + 0.0722 * toLinear(mixed[2])
    if (contrastY(text, y) >= min) return Math.round(a * 100) / 100
  }
  return 0.89
}
