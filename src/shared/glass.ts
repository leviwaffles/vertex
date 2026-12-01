// Liquid Glass settings: one global set (settings.newTab.glass) plus per-widget overrides stored on the
// widget (WidgetInstance.glass). Overrides hold only the keys the widget changes, so
// effective = { ...global, ...overrides }. Pure; no drawing here.
import { BLUR_STOPS, TINT_STRENGTHS, nearest, type BlurStop, type TintStrength } from './tokens'

export const GLASS_VARIANTS = ['clear', 'regular', 'tinted', 'solid'] as const
export type GlassVariant = (typeof GLASS_VARIANTS)[number]

export const GLASS_TINTS = ['none', 'accent1', 'accent2', 'accent3', 'auto'] as const
export type GlassTint = (typeof GLASS_TINTS)[number]

export const GLASS_PERFORMANCE = ['full', 'balanced', 'saver'] as const
export type GlassPerformance = (typeof GLASS_PERFORMANCE)[number]

/** The keys one widget may override. */
export interface GlassLook {
  variant: GlassVariant
  /** Frost, px. */
  blur: BlurStop
  /** Percent. */
  refraction: number
  tint: GlassTint
  /** Percent. */
  tintStrength: TintStrength
  /** Chromatic edge. */
  chromatic: boolean
  /** Cursor highlights. */
  highlights: boolean
  /** Liquid merging. */
  merging: boolean
}

export interface GlassSettings extends GlassLook {
  /** Off: widgets keep their own surface styles exactly as before. */
  enabled: boolean
  /** The whole page's render path, so never per widget. */
  performance: GlassPerformance
}

export type GlassOverrides = Partial<GlassLook>

/** What each variant sets (§4). Solid turns the glass off and leaves the numbers for switching back. */
export const VARIANT_PRESETS: Record<GlassVariant, Pick<GlassLook, 'blur' | 'refraction' | 'tintStrength'> | null> = {
  clear: { blur: 2, refraction: 100, tintStrength: 0 },
  regular: { blur: 5, refraction: 80, tintStrength: 8 },
  tinted: { blur: 8, refraction: 60, tintStrength: 21 },
  solid: null
}

export const GLASS_DEFAULTS: GlassSettings = {
  enabled: false,
  variant: 'regular',
  ...VARIANT_PRESETS.regular!,
  tint: 'auto',
  chromatic: true,
  highlights: true,
  merging: true,
  performance: 'balanced'
}

/** The gap between two variants' refraction: "one step stronger" for hero elements. */
const REFRACTION_STEP = 20
/** Search bar, clock and greeting. */
export const HERO_TYPES: readonly string[] = ['search', 'clock', 'greeting']

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** Only the valid keys of a (possibly untrusted) override set. Undefined when none are left. */
export function cleanGlassOverrides(v: unknown): GlassOverrides | undefined {
  if (!isObj(v)) return undefined
  const o: GlassOverrides = {}
  if (GLASS_VARIANTS.includes(v.variant as GlassVariant)) o.variant = v.variant as GlassVariant
  if (finite(v.blur)) o.blur = nearest(BLUR_STOPS, v.blur)
  if (finite(v.refraction)) o.refraction = Math.round(Math.min(100, Math.max(0, v.refraction)))
  if (GLASS_TINTS.includes(v.tint as GlassTint)) o.tint = v.tint as GlassTint
  if (finite(v.tintStrength)) o.tintStrength = nearest(TINT_STRENGTHS, v.tintStrength)
  if (typeof v.chromatic === 'boolean') o.chromatic = v.chromatic
  if (typeof v.highlights === 'boolean') o.highlights = v.highlights
  if (typeof v.merging === 'boolean') o.merging = v.merging
  return Object.keys(o).length ? o : undefined
}

/** The global settings from stored JSON: every key present and valid, nothing else. */
export function cleanGlass(v: unknown): GlassSettings {
  const src = isObj(v) ? v : {}
  return {
    ...GLASS_DEFAULTS,
    ...cleanGlassOverrides(src),
    enabled: typeof src.enabled === 'boolean' ? src.enabled : GLASS_DEFAULTS.enabled,
    performance: GLASS_PERFORMANCE.includes(src.performance as GlassPerformance) ? (src.performance as GlassPerformance) : GLASS_DEFAULTS.performance
  }
}

/** A widget's settings: the page's, with its own on top. */
export function effectiveGlass(global: GlassSettings, overrides?: GlassOverrides): GlassSettings {
  return { ...global, ...overrides }
}

/**
 * What picking a variant changes, for the page or for one widget: its preset numbers too, so they land
 * in the same place as the variant. Tinted needs a color, so it takes Accent 1 unless one is chosen.
 */
export function variantPatch(variant: GlassVariant, tint: GlassTint): GlassOverrides {
  const patch: GlassOverrides = { variant, ...VARIANT_PRESETS[variant] }
  if (variant === 'tinted' && !tint.startsWith('accent')) patch.tint = 'accent1'
  return patch
}

/** The refraction to draw: none when solid, one step stronger on hero widgets that don't set their own. */
export function refractionFor(type: string, global: GlassSettings, overrides?: GlassOverrides): number {
  const g = effectiveGlass(global, overrides)
  if (g.variant === 'solid') return 0
  if (!HERO_TYPES.includes(type) || overrides?.refraction !== undefined || g.refraction === 0) return g.refraction
  return Math.min(100, g.refraction + REFRACTION_STEP)
}
