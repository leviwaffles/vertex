// Liquid motion (LIQUID-GLASS.md §7): every glass transition on a spring. Hover lifts a widget, a press
// squashes it, the search bar stretches when focused (and bends a little more for a moment), widgets grow
// from a droplet and shrink back into one, and the per-widget popover emerges out of its widget's edge.
// The compositor steps this once per frame and asks it how each shape looks now. Glass off: nothing here
// runs. Reduced motion: no springs, the popover fades in over 89 ms.
import { DURATION, LENS, RADIUS, SCALE, SPACE } from '@shared/tokens'
import { droplet, type Box, type LensShape } from '@shared/lens'
import { settle, spring, stepSpring, type Spring } from '@shared/spring'
import type { WidgetHost } from '../runtime/host'
import type { Runtime } from '../runtime/runtime'

interface HostMotion {
  /** Lift and squash: the whole widget's scale. */
  scale: Spring
  /** Its rim brightens while the cursor rests on it. */
  hover: Spring
  /** Search bar: how far it has stretched (0..1) and its extra refraction. */
  stretch: Spring
  boost: Spring
  /** Growing from a droplet (0..1), when it was just added. */
  grow: Spring | null
}

/** A widget that's gone, shrinking into a droplet on the canvas. */
interface Ghost {
  shape: LensShape
  p: Spring
}

/** How far the search bar stretches when focused: sideways, and up and down, px. */
const STRETCH = { x: SPACE.m, y: 5 }
/** The kick of extra refraction when it does. */
const BOOST_KICK = 6

export class Motion {
  private m = new Map<WidgetHost, HostMotion>()
  private ghosts: Ghost[] = []
  private pop: { from: WidgetHost; el: HTMLElement; p: Spring } | null = null
  private hovered: WidgetHost | null = null
  private pressed: WidgetHost | null = null
  private focused: WidgetHost | null = null
  /** Widgets the compositor draws: their glass moves on the canvas, not in the page. */
  lens: (host: WidgetHost) => boolean = () => false

  constructor(
    private rt: Runtime,
    private still: () => boolean,
    private wake: () => void
  ) {
    const hostOf = (t: EventTarget | null): WidgetHost | null => {
      const el = (t as Element | null)?.closest?.('section.w.glass:not(.w-member)') as HTMLElement | null
      return (el && rt.hosts.get(el.dataset.id ?? '')) || null
    }
    rt.root.addEventListener('pointerover', (e) => this.set('hovered', hostOf(e.target)))
    rt.root.addEventListener('pointerleave', () => this.set('hovered', null))
    rt.root.addEventListener('pointerdown', (e) => {
      if (e.button === 0) this.set('pressed', hostOf(e.target))
    })
    for (const type of ['pointerup', 'pointercancel', 'blur'] as const) addEventListener(type, () => this.set('pressed', null))
    rt.root.addEventListener('focusin', (e) => {
      const h = hostOf(e.target)
      this.set('focused', h?.inst.type === 'search' ? h : null)
    })
    rt.root.addEventListener('focusout', (e) => {
      if (!hostOf(e.relatedTarget)) this.set('focused', null)
    })
  }

  private on(): boolean {
    return this.rt.glass().enabled
  }

  private set(which: 'hovered' | 'pressed' | 'focused', h: WidgetHost | null): void {
    if (this[which] === h) return
    if (which === 'focused' && h && !this.still()) this.of(h).boost.velocity += BOOST_KICK
    this[which] = h
    this.wake()
  }

  private of(h: WidgetHost): HostMotion {
    let m = this.m.get(h)
    if (!m) this.m.set(h, (m = { scale: spring(1), hover: spring(0), stretch: spring(0), boost: spring(0), grow: null }))
    return m
  }

  // ---------- what the compositor tells it ----------
  /** A widget that was just added: it grows from a droplet. */
  grow(h: WidgetHost): void {
    if (this.still()) return
    this.of(h).grow = spring(0, 1)
    this.wake()
  }

  /** A widget that's gone: its glass shrinks into a droplet. */
  vanish(shape: LensShape): void {
    if (this.still()) return
    this.ghosts.push({ shape, p: spring(1, 0) })
    this.wake()
  }

  /** The per-widget popover opened: it comes out of its widget. */
  emerge(from: WidgetHost, el: HTMLElement): void {
    el.style.animation = 'none'
    if (this.still()) {
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: DURATION.fast, easing: 'ease-out' })
      return
    }
    this.pop = { from, el, p: spring(0, 1) }
    this.place()
    this.wake()
  }

  // ---------- each frame ----------
  /** Advance every spring. True while anything still moves. */
  step(dt: number): boolean {
    const on = this.on()
    const quiet = this.still() || !on
    const editing = this.rt.editing
    let moving = false
    for (const [h, m] of this.m) {
      if (!this.rt.hosts.has(h.inst.id) || this.rt.hosts.get(h.inst.id) !== h) {
        this.m.delete(h)
        continue
      }
      const glass = on && !!h.glassLook && h.glassLook.settings.variant !== 'solid'
      const lifts = glass && !quiet && !editing && h.inst.type !== 'search'
      m.scale.target = lifts && this.pressed === h ? SCALE.press : lifts && this.hovered === h ? SCALE.hover : 1
      m.hover.target = glass && !editing && this.hovered === h ? 1 : 0
      m.stretch.target = glass && !quiet && this.focused === h ? 1 : 0
      for (const s of [m.scale, m.hover, m.stretch, m.boost, ...(m.grow ? [m.grow] : [])]) {
        if (quiet) settle(s)
        else if (stepSpring(s, dt)) moving = true
      }
      if (m.grow && m.grow.value === 1) m.grow = null
      this.apply(h, m)
    }
    // New hovers and focuses get their motion from here on.
    for (const h of [this.hovered, this.pressed, this.focused]) {
      if (!h || this.m.has(h) || !on || quiet) continue
      this.of(h)
      moving = true
    }
    this.ghosts = this.ghosts.filter((g) => !quiet && stepSpring(g.p, dt))
    if (this.ghosts.length) moving = true
    if (this.pop) {
      if (!this.pop.el.isConnected || quiet) this.endPop()
      else {
        const still = !stepSpring(this.pop.p, dt)
        this.place()
        if (still) this.endPop()
        else moving = true
      }
    }
    return moving
  }

  private apply(h: WidgetHost, m: HostMotion): void {
    const s = h.el.style
    const grow = m.grow?.value ?? 1
    const lens = this.lens(h)
    // The canvas grows the glass itself; the page only fades the content in. The CSS glass scales.
    const scale = m.scale.value * (lens ? 1 : 0.382 + 0.618 * grow)
    s.scale = Math.abs(scale - 1) < 1e-4 ? '' : String(scale)
    s.opacity = grow >= 1 ? '' : String(Math.max(0, (grow - 0.382) / 0.618))
    const bar = h.inst.type === 'search' ? h.el.querySelector<HTMLElement>('.search') : null
    if (bar) {
      const v = m.stretch.value
      bar.style.scale = lens || v < 1e-4 ? '' : `${1 + (2 * STRETCH.x * v) / bar.offsetWidth} ${1 + (2 * STRETCH.y * v) / bar.offsetHeight}`
    }
  }

  // ---------- how shapes look now ----------
  /** The shape of a widget's glass this frame, and whether it's on the move (flows into others). */
  shape(h: WidgetHost, s: LensShape): LensShape & { moving: boolean } {
    const m = this.m.get(h)
    const z = this.rt.zoom * (document.documentElement.currentCSSZoom || 1)
    let out: LensShape = s
    let moving = h.el.classList.contains('dragging')
    if (m) {
      const v = m.stretch.value
      if (v) out = { ...out, x: out.x - STRETCH.x * v * z, y: out.y - STRETCH.y * v * z, w: out.w + 2 * STRETCH.x * v * z, h: out.h + 2 * STRETCH.y * v * z, radius: out.radius + STRETCH.y * v * z }
      if (m.grow) {
        const d = droplet(out, out.radius, Math.max(0, m.grow.value))
        out = { ...out, ...d }
        moving = true
      }
      out = { ...out, hover: m.hover.value, boost: m.boost.value }
    }
    // The focus ring shows with or without motion.
    return { ...out, ring: this.ringShown(h) ? 1 : 0, moving }
  }

  /** The ring shows for keyboard focus as the page's would (the bar's :focus-visible input, or any focus for a text field). */
  private ringShown(h: WidgetHost): boolean {
    return !!h.el.querySelector('.search:focus-within')
  }

  /** Shapes of their own: widgets shrinking away, the popover coming out. */
  extras(): (LensShape & { moving: boolean })[] {
    const list = this.ghosts.map((g) => {
      const p = Math.max(0, g.p.value)
      return { ...g.shape, ...droplet(g.shape, g.shape.radius, p), alpha: g.shape.alpha * Math.min(1, p / 0.382), hover: 0, boost: 0, moving: true }
    })
    if (this.pop) {
      const base = this.rt.hosts.get(this.pop.from.inst.id) === this.pop.from ? this.lensShapeOf?.(this.pop.from) : null
      if (base) {
        const r = this.popBox(this.pop.p.value)
        const p = this.pop.p.value
        list.push({ ...base, ...r, y: r.y + scrollY, radius: Math.min(r.w, r.h) / 2 > RADIUS_POP ? RADIUS_POP : Math.min(r.w, r.h) / 2, alpha: 1 - smooth(0.8, 1, p), hover: 0, boost: 0, moving: true })
      }
    }
    return list
  }
  /** The compositor's shape of a widget (for the popover to take its look from). */
  lensShapeOf: ((h: WidgetHost) => LensShape | null) | null = null

  // ---------- the popover ----------
  /** Where the popover is at p (0: a droplet at its widget's edge, 1: in place), in the window. */
  private popBox(p: number): Box {
    const { from, el } = this.pop!
    const w = from.el.getBoundingClientRect()
    const end = { x: parseFloat(el.style.left) || 0, y: parseFloat(el.style.top) || 0, w: el.offsetWidth, h: el.offsetHeight }
    const cx = end.x + end.w / 2, cy = end.y + end.h / 2
    // The point on the widget's edge nearest the popover.
    const sx = Math.max(w.left, Math.min(cx, w.right)), sy = Math.max(w.top, Math.min(cy, w.bottom))
    const d = LENS.merge
    const start = { x: sx - d / 2, y: sy - d / 2, w: d, h: d }
    const q = Math.max(0, p)
    const lerp = (a: number, b: number) => a + (b - a) * q
    return { x: lerp(start.x, end.x), y: lerp(start.y, end.y), w: lerp(start.w, end.w), h: lerp(start.h, end.h) }
  }

  private place(): void {
    const { el, p } = this.pop!
    const r = this.popBox(p.value)
    const end = { x: parseFloat(el.style.left) || 0, y: parseFloat(el.style.top) || 0, w: el.offsetWidth, h: el.offsetHeight }
    const sx = r.w / Math.max(1, end.w), sy = r.h / Math.max(1, end.h)
    el.style.transformOrigin = '0 0'
    el.style.transform = `translate(${r.x - end.x}px, ${r.y - end.y}px) scale(${Math.max(0.01, sx)}, ${Math.max(0.01, sy)})`
    // Over the canvas's droplet, the real popover fades in last (on the CSS path, as it grows).
    const lens = this.lens(this.pop!.from)
    el.style.opacity = String(lens ? smooth(0.618, 1, p.value) : smooth(0, 0.618, p.value))
  }

  private endPop(): void {
    const el = this.pop!.el
    el.style.transform = ''
    el.style.transformOrigin = ''
    el.style.opacity = ''
    this.pop = null
  }
}

/** The popover's own corner radius (glass.css: --g-radius-widget). */
const RADIUS_POP = RADIUS.widget

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
