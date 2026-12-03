// Adaptive legibility (LIQUID-GLASS.md §6): each glass widget in view reads how bright the wallpaper is under
// it (with the parallax and scroll), and its content switches between light text on dark and dark text on
// light with hysteresis, fading over 233 ms. Where the wallpaper under it is busy, a layer of the scheme's
// background is laid under the content until its text reads at 4.5:1 (secondary text at 3:1). The other
// scheme's colors are the theme's own other mode. Works the same on the canvas and the CSS glass.
import { resolveTheme, type ResolvedTheme } from '@shared/theme'
import { VEIL } from '@shared/tokens'
import { dimFor, nextScheme, throughGlass, under, type Scheme } from '@shared/legibility'
import type { WidgetHost } from '../runtime/host'
import type { Runtime } from '../runtime/runtime'
import type { Wallpaper } from '../wallpaper'

/** The theme colors a widget's content takes from the other mode. */
const FLIP = /^--(text|text-2|hover|active|border|surface|surface-2|bg|ink-.+|ink-s-.+|on-accent-\d)$/

interface State {
  scheme: Scheme | null
  /** The variables set on its frame. */
  keys: string[]
  dim: number
  /** Dim toward the dark scheme's background (light text), else the light one's. */
  dark: boolean
  /** The theme its colors came from. */
  theme?: ResolvedTheme
}

export class Legibility {
  private st = new Map<WidgetHost, State>()
  private other: { for: unknown; theme: ResolvedTheme } | null = null
  private last = ''

  constructor(
    private rt: Runtime,
    private wallpaper: Wallpaper
  ) {}

  /** How much dimming the canvas draws under a widget, and toward which background. */
  dimOf(h: WidgetHost): { dim: number; dark: boolean } {
    const s = this.st.get(h)
    return s ? { dim: s.dim, dark: s.dark } : { dim: 0, dark: false }
  }

  /** The other mode of the theme (for the flipped scheme), and this one. */
  tones(): { light: string; dark: string } {
    const own = this.rt.theme()
    const o = this.otherTheme()
    return own.dark ? { light: o.tokens.background, dark: own.tokens.background } : { light: own.tokens.background, dark: o.tokens.background }
  }

  private otherTheme(): ResolvedTheme {
    const s = this.rt.settings()
    const own = this.rt.theme()
    if (this.other?.for !== own) this.other = { for: own, theme: resolveTheme({ ...s, appearance: { ...s.appearance, mode: own.dark ? 'light' : 'dark' } }, false, this.rt.workspaceId()) }
    return this.other.theme
  }

  /** Read every glass widget in view again. True when some dimming changed (the canvas redraws). */
  update(force = false): boolean {
    const map = this.wallpaper.lumaMap()
    // The map, not every frame of an animated wallpaper: it's made again at most every 377 ms.
    const key = `${scrollY} ${this.wallpaper.lumaVersion} ${innerWidth} ${innerHeight}`
    if (!force && key === this.last) return false
    this.last = key
    const g = this.rt.glass()
    const own = this.rt.theme()
    const ownScheme: Scheme = own.dark ? 'light-text' : 'dark-text'
    const wall = this.wallpaper.geometry()
    let changed = false
    const seen = new Set<WidgetHost>()
    for (const h of this.rt.hosts.values()) {
      const look = h.glassLook
      const el = look && g.enabled && look.settings.variant !== 'solid' && map ? h.glassBox() : null
      if (!el || !look || !map) continue
      const r = el.getBoundingClientRect()
      const u = under(map, r.left / wall.w, (r.top - wall.y) / wall.h, r.right / wall.w, (r.bottom - wall.y) / wall.h)
      if (!u) continue
      seen.add(h)
      const s = look.settings
      const tint = s.tint === 'none' ? null : s.tint === 'auto' ? this.wallpaper.average : own.accents.accents[Number(s.tint.slice(-1)) - 1]
      const glass = { veil: VEIL[s.variant as keyof typeof VEIL] / 100, surface: own.tokens.surface, tint, tintStrength: s.tintStrength / 100 }
      const prev = this.st.get(h)
      const scheme = nextScheme(prev?.scheme ?? null, throughGlass(u.mean, glass))
      const tokens = scheme === ownScheme ? own.tokens : this.otherTheme().tokens
      const dark = scheme === 'light-text'
      const tones = this.tones()
      const worst = throughGlass(dark ? u.hi : u.lo, glass)
      const tone = dark ? tones.dark : tones.light
      const dim = Math.max(dimFor(tokens.text, worst, tone), dimFor(tokens.textSecondary, worst, tone, 3))
      changed ||= !prev || prev.dim !== dim || prev.dark !== dark
      this.apply(h, scheme === ownScheme ? null : scheme, prev, { scheme, dim, dark, keys: [] })
    }
    for (const [h, prev] of this.st) {
      if (seen.has(h)) continue
      this.clear(h, prev)
      changed ||= prev.dim > 0
    }
    return changed
  }

  private apply(h: WidgetHost, flip: Scheme | null, prev: State | undefined, next: State): void {
    const f = h.frame.style
    if (!flip) {
      for (const k of prev?.keys ?? []) f.removeProperty(k)
      tidy(h.frame)
    }
    else if (prev?.scheme !== next.scheme || !prev.keys.length || prev.theme !== this.otherTheme()) {
      const vars = Object.entries(this.otherTheme().vars).filter(([k]) => FLIP.test(k))
      const ink = h.inst.style.accent === 1 || h.inst.style.accent === 2 || h.inst.style.accent === 3 ? String(h.inst.style.accent) : 'widgetPrimary'
      const all: [string, string][] = [...vars, ['--w-ink', this.otherTheme().vars[`--ink-${ink}`]], ['--w-ink-s', this.otherTheme().vars[`--ink-s-${ink}`]]]
      for (const [k, v] of all) f.setProperty(k, v)
      next.keys = all.map(([k]) => k)
      next.theme = this.otherTheme()
    } else {
      next.keys = prev.keys
      next.theme = prev.theme
    }
    if (flip) h.frame.dataset.ink = flip
    else delete h.frame.dataset.ink
    const dim = next.dim ? `color-mix(in srgb, ${next.dark ? this.tones().dark : this.tones().light} ${Math.round(next.dim * 100)}%, transparent)` : ''
    if (dim) h.el.style.setProperty('--gl-dim', dim)
    else h.el.style.removeProperty('--gl-dim')
    this.st.set(h, next)
  }

  private clear(h: WidgetHost, prev: State): void {
    for (const k of prev.keys) h.frame.style.removeProperty(k)
    tidy(h.frame)
    delete h.frame.dataset.ink
    h.el.style.removeProperty('--gl-dim')
    this.st.delete(h)
  }
}

/** No empty style attribute left behind: glass off leaves the page exactly as it was. */
function tidy(el: HTMLElement): void {
  if (!el.getAttribute('style')) el.removeAttribute('style')
}
