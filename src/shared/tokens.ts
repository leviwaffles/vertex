// Liquid Glass design tokens: the one place for the golden-ratio / Fibonacci numbers (LIQUID-GLASS.md §1)
// and the glass constants built on them. Shared by main, the pages and (later) the compositor; don't
// repeat these values elsewhere.

export const PHI = (1 + Math.sqrt(5)) / 2

export const FIB = [1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233, 377] as const

/** Corner radii, px. */
export const RADIUS = { hero: 34, widget: 21, control: 13, chip: 8 } as const

/** Spacing and padding, px. */
export const SPACE = { s: 8, m: 13 } as const
export const GRID_GUTTER = 13

/** Frost, px. Blur sliders snap to these. */
export const BLUR_STOPS = [0, 2, 3, 5, 8, 13] as const
export type BlurStop = (typeof BLUR_STOPS)[number]

/** Tint strength, percent. */
export const TINT_STRENGTHS = [0, 5, 8, 13, 21, 34] as const
export type TintStrength = (typeof TINT_STRENGTHS)[number]

/** Widget sizes in cells. The base cell is 1 : φ. */
export const WIDGET_SIZES = { small: [1, 1], wide: [2, 1], tall: [1, 2], large: [3, 2], hero: [5, 3] } as const
export const CELL_ASPECT = 1 / PHI

/** The wallpaper moves at this fraction of the scroll speed. */
export const PARALLAX = 1 / PHI
/** One drift of the animated gradient, ms. */
export const GRADIENT_MS = 34_000

/** Animation durations, ms. */
export const DURATION = { fast: 89, short: 144, medium: 233, long: 377 } as const
export const SPRING = { stiffness: 233, damping: 21 } as const
export const SCALE = { hover: 1.02, press: 0.98 } as const

/**
 * Lens shape. Shapes closer than `merge` px flow together. `depth`: how thick the glass is, px. `split`:
 * how much more blue bends than red, percent. `overscan`: how far past the window glass is drawn, px.
 */
/**
 * dome: how far the whole surface bends what's behind it, as a share of the shape's smaller half-size
 * at full refraction (a thick, slightly domed lens, as in Haze's glass); the rim bevel bends more on top.
 */
export const LENS = { bevelMin: 13, bevelMax: 21, merge: 21, index: 1.5, depth: 34, split: 8, overscan: 144, dome: 0.382 } as const

/** How far the cursor's light reaches: the glint, and the rim, px. */
export const LIGHT = { near: 89, glint: 233, far: 377 } as const
/** Colors behind the glass come through a little richer. */
export const SATURATE = PHI
/** How much theme surface is in the glass, percent: just enough to read on. */
export const VEIL = { clear: 5, regular: 13, tinted: 21 } as const

/** Text scheme switching by the wallpaper's luminance under an element (hysteresis). */
export const LUMA = { up: 0.55, down: 0.45, sampleWidth: 89, sampleMs: 377, minContrast: 4.5 } as const

export const FOCUS_RING = 2
/** The dot on widgets with their own glass, px. */
export const CUSTOM_DOT = 5
export const MAX_DPR = 2

/** The closest allowed stop (ties go to the lower one). */
export function nearest<T extends number>(stops: readonly T[], v: number): T {
  return stops.reduce((best, s) => (Math.abs(s - v) < Math.abs(best - v) ? s : best))
}

/** The tokens CSS needs, as variables. */
export function tokenVars(): Record<string, string> {
  const px = (prefix: string, o: Record<string, number>, unit = 'px') => Object.entries(o).map(([k, v]) => [`--g-${prefix}-${k}`, `${v}${unit}`] as const)
  return Object.fromEntries([
    ...px('radius', RADIUS),
    ...px('space', SPACE),
    ...px('dur', DURATION, 'ms'),
    ['--g-gutter', `${GRID_GUTTER}px`],
    ['--g-cell-aspect', String(CELL_ASPECT)],
    ['--g-light', `${LIGHT.glint}px`],
    ['--g-light-far', `${LIGHT.far}px`],
    ['--g-saturate', String(SATURATE)],
    ['--g-focus-ring', `${FOCUS_RING}px`],
    ['--g-custom-dot', `${CUSTOM_DOT}px`],
    ['--g-hover-scale', String(SCALE.hover)],
    ['--g-press-scale', String(SCALE.press)]
  ])
}

/** Scripture type, px: body → verse → hero verse, each step ≈ ×φ. Line height φ; lines cap near 55 characters. */
export const SCRIPTURE = { body: 13, verse: 21, hero: 34, leading: PHI, measure: 55 } as const
/** Highlights and the accent wash behind scripture, percent. */
export const WASH = 21
