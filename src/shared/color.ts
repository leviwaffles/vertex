// Color helpers: hex parsing, WCAG contrast, and OKLCH conversion for gentle lightness adjustments.

export type RGB = { r: number; g: number; b: number } // 0..255

export function isHex(s: unknown): s is string {
  return typeof s === 'string' && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(s)
}

export function normalizeHex(hex: string): string {
  let h = hex.trim().replace('#', '').toLowerCase()
  if (h.length === 3) h = h.split('').map((c) => c + c).join('')
  if (!/^[0-9a-f]{6}$/.test(h)) return '#000000'
  return '#' + h.toUpperCase()
}

export function hexToRgb(hex: string): RGB {
  const h = normalizeHex(hex).slice(1)
  return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) }
}

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v))

export function rgbToHex({ r, g, b }: RGB): string {
  const c = (v: number) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')
  return ('#' + c(r) + c(g) + c(b)).toUpperCase()
}

export function rgba(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex)
  return `rgba(${r}, ${g}, ${b}, ${clamp(alpha)})`
}

const toLinear = (c: number) => {
  const v = c / 255
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
}
const fromLinear = (v: number) => {
  const c = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055
  return clamp(c) * 255
}

export function luminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex)
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b)
}

export function contrast(a: string, b: string): number {
  const la = luminance(a)
  const lb = luminance(b)
  const [hi, lo] = la > lb ? [la, lb] : [lb, la]
  return (hi + 0.05) / (lo + 0.05)
}

/** Text color (black or white) that reads best on the given fill. */
export function onColor(fill: string): string {
  return contrast(fill, '#000000') >= contrast(fill, '#FFFFFF') ? '#000000' : '#FFFFFF'
}

export type OKLCH = { l: number; c: number; h: number }

export function hexToOklch(hex: string): OKLCH {
  const { r, g, b } = hexToRgb(hex)
  const lr = toLinear(r), lg = toLinear(g), lb = toLinear(b)
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  const C = Math.sqrt(A * A + B * B)
  let H = (Math.atan2(B, A) * 180) / Math.PI
  if (H < 0) H += 360
  return { l: L, c: C, h: H }
}

export function oklchToHex({ l, c, h }: OKLCH): string {
  const hr = (h * Math.PI) / 180
  const A = c * Math.cos(hr), B = c * Math.sin(hr)
  const l_ = l + 0.3963377774 * A + 0.2158037573 * B
  const m_ = l - 0.1055613458 * A - 0.0638541728 * B
  const s_ = l - 0.0894841775 * A - 1.291485548 * B
  const L = l_ ** 3, M = m_ ** 3, S = s_ ** 3
  return rgbToHex({
    r: fromLinear(4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S),
    g: fromLinear(-1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S),
    b: fromLinear(-0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S)
  })
}

/**
 * Move lightness (keeping hue, easing chroma) only as far as needed to reach `ratio` against `bg`.
 * Returns the original color if it already passes.
 */
export function ensureContrast(fg: string, bg: string, ratio: number): string {
  if (contrast(fg, bg) >= ratio) return normalizeHex(fg)
  const o = hexToOklch(fg)
  const bgDark = luminance(bg) < 0.5
  let best = normalizeHex(fg)
  for (let i = 1; i <= 100; i++) {
    const l = bgDark ? o.l + ((1 - o.l) * i) / 100 : o.l - (o.l * i) / 100
    const cand = oklchToHex({ l, c: o.c * (1 - i / 250), h: o.h })
    best = cand
    if (contrast(cand, bg) >= ratio) return cand
  }
  return best
}

export function mix(a: string, b: string, t: number): string {
  const x = hexToRgb(a), y = hexToRgb(b)
  return rgbToHex({ r: x.r + (y.r - x.r) * t, g: x.g + (y.g - x.g) * t, b: x.b + (y.b - x.b) * t })
}

/** Harmonious random colors: evenly spaced hues in OKLCH with a seeded offset. */
export function harmoniousAccents(rand: () => number): [string, string, string] {
  const base = rand() * 360
  const spread = 60 + rand() * 80
  const hues = [base, base + spread, base - spread * 0.9]
  const out = hues.map((h, i) =>
    oklchToHex({ l: i === 0 ? 0.32 + rand() * 0.15 : 0.55 + rand() * 0.15, c: 0.06 + rand() * 0.08, h: (h + 360) % 360 })
  )
  return out as [string, string, string]
}
