// Liquid Glass settings: one global set (settings.newTab.glass) plus per-widget overrides stored on the
// widget (WidgetInstance.glass). Overrides hold only the keys the widget changes, so
// effective = { ...global, ...overrides }. Pure; no drawing here.
import { BLUR_STOPS, RADIUS, SPACE, TINT_STRENGTHS, VEIL, nearest, type BlurStop, type TintStrength } from './tokens'

export const GLASS_VARIANTS = ['clear', 'regular', 'tinted', 'solid'] as const
export type GlassVariant = (typeof GLASS_VARIANTS)[number]

export const GLASS_TINTS = ['none', 'accent1', 'accent2', 'accent3', 'auto'] as const
export type GlassTint = (typeof GLASS_TINTS)[number]

export const GLASS_VARIANT_LABELS: { value: GlassVariant; label: string }[] = [
  { value: 'clear', label: 'Clear' },
  { value: 'regular', label: 'Regular' },
  { value: 'tinted', label: 'Tinted' },
  { value: 'solid', label: 'Solid' }
]
export const GLASS_TINT_LABELS: { value: GlassTint; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'accent1', label: 'Accent 1' },
  { value: 'accent2', label: 'Accent 2' },
  { value: 'accent3', label: 'Accent 3' },
  { value: 'auto', label: 'Auto' }
]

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
  /** Glass even when Windows' "Transparency effects" are off. */
  ignoreTransparency: boolean
  /** Not stored: why the system made it simpler right now (systemGlass). */
  forced?: 'transparency'
}

export type GlassOverrides = Partial<GlassLook>

/** What each variant sets (§4). Solid turns the glass off and leaves the numbers for switching back. */
export const VARIANT_PRESETS: Record<GlassVariant, Pick<GlassLook, 'blur' | 'refraction' | 'tintStrength'> | null> = {
  clear: { blur: 2, refraction: 100, tintStrength: 0 },
  regular: { blur: 3, refraction: 89, tintStrength: 8 },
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
  performance: 'balanced',
  ignoreTransparency: false
}

/** The gap between two variants' refraction: "one step stronger" for hero elements. */
const REFRACTION_STEP = 20
/** Search bar, clock and greeting. */
export const HERO_TYPES: readonly string[] = ['search', 'clock', 'greeting']
/** Widgets that are hero elements only at their hero size, in grid cells: Verse of the Day at 5×3 (BIBLE-WIDGETS.md). */
export const HERO_AT: Readonly<Record<string, { w: number; h: number }>> = { votd: { w: 5, h: 3 } }

/** A hero element: by type, or by type and size. (A freeform board's rect is in px, far above any grid size, so it counts as large.) */
export function isHero(w: string | { type: string; rect?: { w: number; h: number } }): boolean {
  const type = typeof w === 'string' ? w : w.type
  if (HERO_TYPES.includes(type)) return true
  const at = HERO_AT[type]
  return !!at && typeof w !== 'string' && !!w.rect && w.rect.w >= at.w && w.rect.h >= at.h
}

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
/** Regular used to be frostier (5 px, 80%); settings still on exactly that preset move to the new one. */
function updatePreset(o: GlassOverrides | undefined): GlassOverrides | undefined {
  if (o?.variant === 'regular' && o.blur === 5 && o.refraction === 80) return { ...o, ...VARIANT_PRESETS.regular! }
  return o
}

export function cleanGlass(v: unknown): GlassSettings {
  const src = isObj(v) ? v : {}
  return {
    ...GLASS_DEFAULTS,
    ...updatePreset(cleanGlassOverrides(src)),
    enabled: typeof src.enabled === 'boolean' ? src.enabled : GLASS_DEFAULTS.enabled,
    ignoreTransparency: typeof src.ignoreTransparency === 'boolean' ? src.ignoreTransparency : GLASS_DEFAULTS.ignoreTransparency,
    performance: GLASS_PERFORMANCE.includes(src.performance as GlassPerformance) ? (src.performance as GlassPerformance) : GLASS_DEFAULTS.performance
  }
}

/** A widget's settings: the page's, with its own on top. What the system forces wins over both. */
export function effectiveGlass(global: GlassSettings, overrides?: GlassOverrides): GlassSettings {
  return global.forced ? { ...global, ...overrides, variant: 'solid' } : { ...global, ...overrides }
}

export interface GlassSystem {
  reduceTransparency?: boolean
  onBattery?: boolean
}

/**
 * The glass the page draws now (§8): Windows' transparency effects off makes it Solid (unless you said to
 * keep it), and Balanced on battery takes the simple CSS path. Your settings stay as they are.
 */
export function systemGlass(g: GlassSettings, sys: GlassSystem): GlassSettings {
  if (!g.enabled) return g
  let out = g
  if (sys.reduceTransparency && !g.ignoreTransparency) out = { ...out, variant: 'solid', forced: 'transparency' }
  if (sys.onBattery && g.performance === 'balanced') out = { ...out, performance: 'saver' }
  return out
}

/** Balanced or Battery saver on battery: the animated wallpaper rests too. */
export function pauseWallpaper(g: GlassSettings, sys: GlassSystem): boolean {
  return g.enabled && !!sys.onBattery && g.performance !== 'full'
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
export function refractionFor(type: string | { type: string; rect?: { w: number; h: number } }, global: GlassSettings, overrides?: GlassOverrides): number {
  const g = effectiveGlass(global, overrides)
  if (g.variant === 'solid') return 0
  if (!isHero(type) || overrides?.refraction !== undefined || g.refraction === 0) return g.refraction
  return Math.min(100, g.refraction + REFRACTION_STEP)
}

// ---------------- how one widget looks ----------------
/** What of a widget decides its glass (a WidgetInstance fits). */
export interface GlassSubject {
  type: string
  glass?: GlassOverrides
  style: { surface?: string; radius?: number; padding?: number }
  rect?: { w: number; h: number }
}

/**
 * Is this widget glass? Cards are. Widgets drawn straight on the wallpaper (Ghost, Outline) stay that way,
 * except the hero widgets and those given their own glass.
 */
export function isGlass(w: GlassSubject, defaultSurface: string): boolean {
  const surface = w.style.surface ?? defaultSurface
  return isHero(w) || !!w.glass || (surface !== 'ghost' && surface !== 'outline')
}

export interface GlassLookStyle {
  settings: GlassSettings
  /** px */
  radius: number
  cls: string[]
  vars: Record<string, string>
}

/** Classes and CSS variables of a glass widget; null when it isn't glass. */
export function glassStyle(w: GlassSubject, global: GlassSettings, defaultSurface: string): GlassLookStyle | null {
  if (!global.enabled || !isGlass(w, defaultSurface)) return null
  const g = effectiveGlass(global, w.glass)
  const surface = w.style.surface ?? defaultSurface
  const bare = surface === 'ghost' || surface === 'outline'
  const cls = ['glass', `glass-${g.variant}`]
  if (w.glass) cls.push('glass-custom')
  const tint = g.tint === 'none' ? 'transparent' : g.tint === 'auto' ? 'var(--g-auto, transparent)' : `var(--accent-${g.tint.slice(-1)})`
  const radius = w.style.radius ?? (isHero(w) ? RADIUS.hero : RADIUS.widget)
  return {
    settings: g,
    radius,
    cls,
    vars: {
      '--w-radius': `${radius}px`,
      // A bare widget's padding was chosen for having no edges.
      '--w-pad': `${bare ? Math.max(SPACE.m, w.style.padding ?? 0) : (w.style.padding ?? SPACE.m)}px`,
      '--gl-blur': `${g.blur}px`,
      '--gl-tint': `color-mix(in srgb, ${tint} ${g.tintStrength}%, transparent)`,
      '--gl-veil': g.variant === 'solid' ? '100%' : `${VEIL[g.variant]}%`,
      '--gl-lens': String(refractionFor(w.type, global, w.glass) / 100)
    }
  }
}
