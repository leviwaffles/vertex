// Draws the glass of the whole board on one WebGL2 canvas behind the widgets: it finds the glass widgets,
// follows their boxes, and redraws only when something changed. Whatever it can't draw keeps the CSS glass
// (glass.css): everything without WebGL2, after a lost context and in Battery saver; and single widgets that
// need to blur other widgets under them (pinned, overlapping) or fade by themselves (shown on hover).
//
// The canvas scrolls with the page, a little taller than the window, so the glass can never lag behind the
// text on it; only what's seen through the glass is redrawn while scrolling. The wallpaper stays in its own
// elements: nothing outside the glass is drawn here.
import { BLUR_STOPS, DURATION, LENS, LIGHT, MAX_DPR, VEIL } from '@shared/tokens'
import { refractionFor } from '@shared/glass'
import { canvasWindow, mergeNeighbors, onTop, wantsLens, type LensShape } from '@shared/lens'
import type { WidgetHost } from '../runtime/host'
import type { Runtime } from '../runtime/runtime'
import type { Wallpaper } from '../wallpaper'
import { GlassGL, rgb01 } from './gl'
import { Motion } from './motion'
import { Legibility } from './legibility'

/** More widgets than this added or removed at once (another board, clean mode) just appear. */
const MAX_DROPLETS = 3
/** An animated wallpaper is copied under the glass at most this often, ms (30 fps). */
const WALL_FRAME = 33

/** A context that keeps getting lost isn't worth fighting for. */
const MAX_LOSSES = 3

export class GlassCompositor {
  /** For the debug overlay and the checks. */
  readonly stats = { draws: 0, shapes: 0, path: 'css' as 'css' | 'webgl', why: '' }
  private canvas: HTMLCanvasElement | null = null
  gl: GlassGL | null = null
  private losses = 0
  private dead = ''
  private frame = 0
  private needSync = false
  /** Something is moving by itself: follow the boxes on every frame until then. */
  private moving = 0
  private shapes: LensShape[] = []
  private lensed = new Set<WidgetHost>()
  private watched = new Set<HTMLElement>()
  private wallKey = ''
  /** When the wallpaper was last copied under the glass, and the wait for the next frame of an animated one. */
  private wallAt = 0
  private wallTimer = 0
  private cursor: { x: number; y: number } | null = null
  private lit = false
  private ro = new ResizeObserver(() => this.changed())
  readonly motion: Motion
  readonly legibility: Legibility
  private lastFrame = 0
  /** Widgets seen, and each lens widget's last shape: to tell what's new and what's gone. */
  private known = new WeakSet<WidgetHost>()
  private byHost = new Map<WidgetHost, LensShape>()
  private boardId = ''
  private readyAt = performance.now() + DURATION.long * 4

  constructor(
    private rt: Runtime,
    private wallpaper: Wallpaper,
    private still: () => boolean
  ) {
    this.motion = new Motion(rt, still, () => this.changed())
    this.legibility = new Legibility(rt, wallpaper)
    this.motion.lens = (h) => this.lensed.has(h)
    this.motion.lensShapeOf = (h) => this.byHost.get(h) ?? null
    rt.emerge = (id, el) => {
      const h = rt.hosts.get(id)
      if (h) this.motion.emerge(h, el)
    }
    rt.onGlass = () => this.changed()
    rt.onLayout.add(() => {
      // Never let the canvas be what keeps the page tall.
      this.fit()
      this.changed()
    })
    wallpaper.onChange.add(() => this.changed())
    // A frame of an animated wallpaper: nothing to measure again, only the picture under the glass.
    // It's copied under the glass at most every WALL_FRAME ms: blurred there, the difference doesn't show,
    // and each copy is uploaded to the graphics card and blurred again.
    wallpaper.onFrame.add(() => {
      const wait = WALL_FRAME - (performance.now() - this.wallAt)
      if (wait <= 0) this.request()
      else this.wallTimer ||= window.setTimeout(() => {
        this.wallTimer = 0
        this.request()
      }, wait)
    })
    this.ro.observe(document.body)
    addEventListener('resize', () => this.changed())
    addEventListener('scroll', () => this.request(), { passive: true })
    addEventListener('pointermove', (e) => this.point({ x: e.clientX, y: e.clientY }), { passive: true })
    document.documentElement.addEventListener('pointerleave', () => this.point(null))
    document.addEventListener('visibilitychange', () => this.changed())
    for (const type of ['transitionrun', 'animationstart'] as const) rt.root.addEventListener(type, (e) => this.follow(e.target as Element))
    // Dragging, and the side panel moving the board.
    new MutationObserver(() => this.changed()).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
  }

  // ---------- when ----------
  /** Places, looks or the wallpaper may be different. */
  changed(): void {
    this.needSync = true
    this.request()
  }

  private request(): void {
    if (this.frame || document.hidden) return
    this.frame = requestAnimationFrame((t) => {
      this.frame = 0
      this.tick(t)
    })
  }

  /** A widget (or the board) started to move or fade. */
  private follow(el: Element): void {
    if (!el.matches('#board, section.w, .w-frame')) return
    const ends = el.getAnimations().map((a) => Number(a.effect?.getComputedTiming().endTime ?? 0) - Number(a.currentTime ?? 0))
    const ms = Math.max(0, ...ends.filter(Number.isFinite))
    this.moving = Math.max(this.moving, performance.now() + ms)
    this.changed()
  }

  private point(p: { x: number; y: number } | null): void {
    this.cursor = p
    // Only when the light on some glass is or was the cursor's.
    const lit = !!p && !this.still() && this.shapes.some((s) => s.highlights && Math.hypot(Math.max(s.x - p.x, 0, p.x - s.x - s.w), Math.max(s.y - scrollY - p.y, 0, p.y - s.y + scrollY - s.h)) < LIGHT.far)
    if (lit || this.lit) this.request()
    this.lit = lit
  }

  private tick(now = performance.now()): void {
    const dt = this.lastFrame ? (now - this.lastFrame) / 1000 : 1 / 60
    this.lastFrame = now
    const springs = this.motion.step(dt)
    const dragging = document.documentElement.classList.contains('board-dragging')
    if (dragging || springs || performance.now() < this.moving) this.needSync = true
    const again = this.needSync && (dragging || springs || performance.now() < this.moving)
    if (!again) this.lastFrame = 0
    try {
      if (this.legibility.update(this.needSync)) this.needSync = true
      if (this.needSync) this.sync()
      this.paint()
    } catch (err) {
      console.error('[glass]', err)
      this.dead = 'error'
      this.off()
    }
    if (again && !this.dead) this.changed()
  }

  // ---------- what ----------
  private hosts(): WidgetHost[] {
    return [...this.rt.hosts.values()]
  }

  private sync(): void {
    this.needSync = false
    const g = this.rt.glass()
    const list = wantsLens(g) && !this.dead ? this.candidates() : []
    const els = new Set(list.map((c) => c.el))
    for (const el of this.watched) if (!els.has(el)) this.ro.unobserve(el)
    for (const el of els) if (!this.watched.has(el)) this.ro.observe(el)
    this.watched = els
    // Boxes come in window pixels: the board's fit zoom and Vertex's UI scale both apply.
    const z = this.rt.zoom * (document.documentElement.currentCSSZoom || 1)
    const accents = this.rt.theme().accents.accents
    const before = JSON.stringify(this.shapes)
    this.droplets()
    const shaped = list.map(({ host, el, frame }) => {
      const { settings: s, radius } = host.glassLook!
      const r = el.getBoundingClientRect()
      const tint = s.tint === 'none' ? null : s.tint === 'auto' ? this.wallpaper.average : accents[Number(s.tint.slice(-1)) - 1]
      return {
        x: r.left,
        y: r.top + scrollY,
        w: r.width,
        h: r.height,
        radius: radius * z,
        alpha: Number(getComputedStyle(frame).opacity),
        level: BLUR_STOPS.indexOf(s.blur),
        refraction: refractionFor(host.inst, g, host.inst.glass) / 100,
        chromatic: s.chromatic,
        highlights: s.highlights,
        veil: s.variant === 'solid' ? 1 : VEIL[s.variant] / 100,
        tint: tint ? rgb01(tint) : [0, 0, 0],
        tintStrength: tint ? s.tintStrength / 100 : 0
      } satisfies LensShape
    })
    this.byHost = new Map(list.map((c, i) => [c.host, shaped[i]]))
    const all = [...list.map((c, i) => {
      const { dim, dark } = this.legibility.dimOf(c.host)
      return { ...this.motion.shape(c.host, shaped[i]), dim, dimDark: dark, merging: c.host.glassLook!.settings.merging }
    }), ...(list.length ? this.motion.extras().map((e) => ({ ...e, merging: true })) : [])]
    const next = mergeNeighbors(all, LENS.merge * z)
    this.shapes = all.map((s, i) => {
      const { moving, merging, ...shape } = s
      void moving
      void merging
      return { ...shape, next: next[i], merge: LENS.merge * z }
    })
    this.next = new Set(list.map((c) => c.host))
    if (JSON.stringify(this.shapes) !== before) this.fresh = true
  }
  /** Widgets just added grow from a droplet; lens widgets just removed shrink into one. Not on another board or for many at once. */
  private droplets(): void {
    const now = performance.now()
    const same = this.rt.board?.id === this.boardId
    this.boardId = this.rt.board?.id ?? ''
    const born = [...this.rt.hosts.values()].filter((h) => !this.known.has(h))
    for (const h of born) this.known.add(h)
    const gone = [...this.byHost].filter(([h]) => this.rt.hosts.get(h.inst.id) !== h)
    if (!same || now < this.readyAt) return
    if (born.length <= MAX_DROPLETS) for (const h of born) if (h.glassLook) this.motion.grow(h)
    if (gone.length <= MAX_DROPLETS) for (const [, s] of gone) this.motion.vanish(s)
  }
  private next = new Set<WidgetHost>()
  private fresh = true

  /** The widgets the canvas draws. */
  private candidates(): { host: WidgetHost; el: HTMLElement; frame: HTMLElement }[] {
    const all = this.hosts()
    // On a grid nothing overlaps. Freeform: what lies on another widget keeps the CSS glass.
    const covered = this.rt.freeform ? onTop(all.map((h) => this.rt.px.get(h.inst.id) ?? { x: 0, y: 0, w: 0, h: 0 })) : []
    return all.flatMap((host, i) => {
      const box = covered[i] ? null : host.lensBox()
      return box ? [{ host, ...box }] : []
    })
  }

  // ---------- drawing ----------
  private paint(): void {
    if (!this.shapes.length) {
      // Nothing to draw: battery saver, glass off, only Solid, or no glass in view.
      if (this.lensed.size || this.stats.path === 'webgl') this.off(wantsLens(this.rt.glass()))
      return
    }
    if (!this.start()) return this.off()
    const gl = this.gl!
    const wall = this.wallpaper.geometry()
    const key = `${this.wallpaper.version} ${wall.w} ${wall.h}`
    if (key !== this.wallKey) {
      this.wallAt = performance.now()
      const pic = this.wallpaper.picture()
      // No picture yet: the last one until then, or the CSS glass.
      if (pic) {
        gl.setWallpaper(pic, wall.w, wall.h)
        this.wallKey = key
      }
      if (!gl.hasWallpaper) return this.off()
    }
    if (this.fresh) {
      gl.setShapes(this.shapes)
      this.fresh = false
    }
    const view = this.fit()!
    const tokens = this.rt.theme().tokens
    gl.draw({ ...view, scroll: scrollY, wall, cursor: this.still() ? null : this.cursor, surface: tokens.surface, text: tokens.text, ring: this.rt.theme().accents.accents[0], tones: this.legibility.tones() })
    this.stats.draws++
    this.stats.shapes = this.shapes.filter((s) => s.y + s.h > scrollY && s.y < scrollY + innerHeight).length
    this.stats.path = 'webgl'
    this.canvas!.hidden = false
    for (const h of this.lensed) if (!this.next.has(h)) h.setLens(false)
    for (const h of this.next) h.setLens(true)
    this.lensed = this.next
  }

  /** For the checks: how long a new wallpaper's blur levels take, ms (picture, upload, blur, finished). */
  timeBlur(): number | null {
    const gl = this.gl
    if (!gl) return null
    const t = performance.now()
    const pic = this.wallpaper.picture()
    if (!pic) return null
    const { w, h } = this.wallpaper.geometry()
    gl.remake(pic, w, h)
    this.wallKey = ''
    this.request()
    return performance.now() - t
  }

  /** Size and place of the canvas: around the window, never past the end of the page. */
  private fit(): { w: number; h: number; dpr: number; top: number } | null {
    const c = this.canvas
    if (!c) return null
    const dpr = Math.min(MAX_DPR, devicePixelRatio)
    const { top, height } = canvasWindow(scrollY, innerHeight, Math.max(document.documentElement.scrollHeight, innerHeight), dpr)
    const w = Math.floor(document.documentElement.clientWidth * dpr) / dpr
    const cw = Math.round(w * dpr), ch = Math.round(height * dpr)
    if (c.width !== cw || c.height !== ch) {
      c.width = cw
      c.height = ch
      c.style.width = `${w}px`
      c.style.height = `${height}px`
    }
    const move = `translateY(${top}px)`
    if (c.style.transform !== move) c.style.transform = move
    return { w, h: height, dpr, top }
  }

  // ---------- starting, losing, falling back ----------
  private start(): boolean {
    if (this.dead) return false
    if (this.gl) return !this.gl.gl.isContextLost()
    if (!this.canvas) {
      const c = document.createElement('canvas')
      c.id = 'glass'
      c.hidden = true
      c.setAttribute('aria-hidden', 'true')
      this.canvas = c
      this.rt.root.before(c)
      c.addEventListener('webglcontextlost', (e) => {
        // Allows it to come back.
        e.preventDefault()
        this.gl = null
        this.wallKey = ''
        this.fresh = true
        if (++this.losses >= MAX_LOSSES) this.dead = 'context lost'
        this.stats.why = 'context lost'
        this.off()
      })
      c.addEventListener('webglcontextrestored', () => this.changed())
    }
    const ctx = this.canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false, stencil: false, failIfMajorPerformanceCaveat: true })
    if (!ctx) {
      this.dead = 'no WebGL2'
      this.stats.why = this.dead
      return false
    }
    if (ctx.isContextLost()) return false
    this.gl = new GlassGL(ctx)
    this.wallKey = ''
    this.fresh = true
    this.stats.why = ''
    return true
  }

  /** Back to the CSS glass. */
  private off(keepPath = false): void {
    for (const h of this.lensed) h.setLens(false)
    this.lensed = new Set()
    this.stats.shapes = 0
    if (!keepPath) this.stats.path = 'css'
    if (this.dead) this.stats.why = this.dead
    if (this.canvas) this.canvas.hidden = true
  }
}

