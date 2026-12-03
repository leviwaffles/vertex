// The new tab's wallpaper: shows it (a canvas for shapes, gradient and solid color, an element for
// images), moves it while the board scrolls, and can hand out a picture of it for glass to look through
// (the glass compositor blurs it). That's only made when asked for.
import { BackgroundRenderer, imageFilterCss } from '../../common/background'
import type { ResolvedTheme } from '@shared/theme'
import type { BackgroundSettings } from '@shared/types'
import { LUMA } from '@shared/tokens'
import { lumaMap, type LumaMap } from '@shared/legibility'
import { averageColor, blurLevelSizes, coverRect, wallpaperMove, type WallpaperMove } from '@shared/wallpaper'

/** What glass looks through. */
export interface WallpaperPicture {
  canvas: OffscreenCanvas
  /** No detail in it (gradient, solid color): small, and looks the same at any blur. */
  flat: boolean
}

/** The tallest background canvas drawn (browsers limit canvas size; memory grows with it). */
const maxHeight = () => Math.floor(30000 / Math.max(1, devicePixelRatio))

export interface WallpaperState {
  bg: BackgroundSettings
  theme: ResolvedTheme
  board: WallpaperMove['mode']
  glass: boolean
  reduce: boolean
}

export class Wallpaper {
  private renderer: BackgroundRenderer
  private st: WallpaperState | null = null
  private key = ''
  private move: WallpaperMove = { mode: 'fixed', height: 0, factor: 0 }
  private tintKey = ''
  /** The picture of an image wallpaper, loaded only while glass is on. */
  private img: { url: string; el: HTMLImageElement; ready: boolean } | null = null
  private pic: OffscreenCanvas | null = null
  private luma: { map: LumaMap; version: number; key: string; at: number } | null = null
  /** Goes up whenever the wallpaper looks different. */
  version = 0
  /** Called after that, and when its size or movement changes. */
  readonly onChange = new Set<() => void>()
  /** Called on each frame of an animated wallpaper instead: only the picture moved. */
  readonly onFrame = new Set<() => void>()
  /** Goes up each time the luminance map is made again (see lumaMap). */
  lumaVersion = 0
  /** Its average color (glass on only). */
  average: string | null = null

  constructor(
    private canvas: HTMLCanvasElement,
    private image: HTMLElement
  ) {
    this.renderer = new BackgroundRenderer(canvas)
    this.renderer.onDraw = (moving) => (moving ? this.frame() : this.changed())
  }

  private frame(): void {
    this.version++
    for (const fn of this.onFrame) fn()
  }

  private changed(): void {
    this.version++
    for (const fn of this.onChange) fn()
  }

  update(st: WallpaperState): void {
    this.st = st
    const { bg, theme, reduce } = st
    this.renderer.reduceMotion = reduce
    this.resize()
    if (st.glass) {
      this.loadImage()
      queueMicrotask(() => this.autoTint())
    }
    const key = JSON.stringify([bg, theme.accents.accents, theme.accents.bgMix, theme.tokens.background, theme.dark, reduce])
    if (key === this.key) return
    this.key = key
    this.changed()
    const isImage = bg.kind === 'image' && !!bg.imagePath
    this.canvas.hidden = isImage
    this.image.hidden = !isImage
    if (isImage) {
      this.renderer.idle()
      const f = imageFilterCss(bg.imageFilter, bg.imageFilterStrength)
      this.image.style.backgroundImage = `url("${imageUrl(bg)}")`
      this.image.style.filter = f.filter
      const tint = this.image.firstElementChild as HTMLElement
      tint.style.background = f.overlay ?? 'transparent'
      tint.style.mixBlendMode = f.blend
      this.image.style.setProperty('--tint-strength', String(bg.imageFilter === 'none' ? 0 : bg.imageFilterStrength))
      return
    }
    this.renderer.update(bg, { accents: theme.accents.accents, mix: theme.accents.bgMix, dark: theme.dark, bg: theme.tokens.background })
  }

  /** The board's height or the window changed. */
  resize(): void {
    if (!this.st) return
    const next = wallpaperMove({ board: this.st.board, kind: this.st.bg.kind, glass: this.st.glass, reduce: this.st.reduce, docH: document.documentElement.scrollHeight, winH: innerHeight, maxH: maxHeight() })
    const same = next.height === this.move.height && next.factor === this.move.factor && next.mode === this.move.mode
    this.move = next
    const root = document.documentElement
    root.dataset.bgmode = next.mode
    root.style.setProperty('--bg-h', `${next.height}px`)
    this.scroll()
    if (!same) this.changed()
  }

  scroll(): void {
    // On the two elements, not the root: a variable there would restyle the whole page on every frame.
    // scrollY is in window pixels; the elements sit under Vertex's UI scale (a CSS zoom), so divide it out.
    const t = this.move.mode === 'parallax' ? `translate3d(0, ${-Math.round(scrollY * this.move.factor) / (document.documentElement.currentCSSZoom || 1)}px, 0)` : ''
    this.canvas.style.transform = t
    this.image.style.transform = t
  }

  /** Where the wallpaper's top edge is in the window, and its size, in CSS px. Reads no layout. */
  geometry(): { y: number; w: number; h: number } {
    const { mode, height, factor } = this.move
    const y = mode === 'scroll' ? -scrollY : mode === 'parallax' ? -Math.round(scrollY * factor) : 0
    return { y, w: document.documentElement.clientWidth, h: mode === 'fixed' ? innerHeight : height }
  }

  /** The wallpaper as it looks on the page, opaque. Null while its image isn't there. */
  picture(): WallpaperPicture | null {
    const paint = this.painter()
    if (!paint) return null
    const flat = this.st!.bg.kind === 'gradient' || this.st!.bg.kind === 'solid'
    const { w, h } = this.geometry()
    const size = flat ? { w: this.canvas.width, h: this.canvas.height } : blurLevelSizes(w, h)[0]
    if (this.pic?.width !== size.w || this.pic.height !== size.h) this.pic = new OffscreenCanvas(size.w, size.h)
    paint(this.pic.getContext('2d')!, size.w, size.h)
    return { canvas: this.pic, flat }
  }

  /**
   * The wallpaper 89 px wide, as luminance, for reading text on glass. Made again when it
   * changes; an animated one at most every 377 ms. Null while its image isn't there.
   */
  lumaMap(): LumaMap | null {
    const l = this.luma
    const now = performance.now()
    if (l && (l.version === this.version || (l.key === this.key && now - l.at < LUMA.sampleMs))) return l.map
    const paint = this.painter()
    if (!paint) return l?.map ?? null
    const { w, h } = this.geometry()
    const cw = LUMA.sampleWidth
    const ch = Math.max(1, Math.round((cw * h) / Math.max(1, w)))
    const c = new OffscreenCanvas(cw, ch)
    const ctx = c.getContext('2d', { willReadFrequently: true })!
    paint(ctx, cw, ch)
    this.luma = { map: lumaMap(ctx.getImageData(0, 0, cw, ch).data, cw, ch), version: this.version, key: this.key, at: now }
    this.lumaVersion++
    return this.luma.map
  }

  private loadImage(): void {
    const { bg } = this.st!
    const url = bg.kind === 'image' && bg.imagePath ? imageUrl(bg) : ''
    if (url === (this.img?.url ?? '')) return
    this.img = null
    if (!url) return
    const img = { url, el: new Image(), ready: false }
    this.img = img
    img.el.crossOrigin = 'anonymous'
    img.el.src = url
    img.el.decode().then(
      () => {
        if (this.img !== img) return
        img.ready = true
        this.changed()
        this.autoTint()
      },
      () => undefined // an image that doesn't load: no picture
    )
  }

  /** The "Auto" tint: the wallpaper's average color, as --g-auto. */
  private autoTint(): void {
    if (this.tintKey === this.key) return
    const paint = this.painter()
    if (!paint) return
    this.tintKey = this.key
    const { w, h } = this.geometry()
    const cw = LUMA.sampleWidth
    const c = new OffscreenCanvas(cw, Math.max(1, Math.round((cw * h) / Math.max(1, w))))
    const ctx = c.getContext('2d', { willReadFrequently: true })!
    paint(ctx, c.width, c.height)
    this.average = averageColor(ctx.getImageData(0, 0, c.width, c.height).data)
    document.documentElement.style.setProperty('--g-auto', this.average)
    for (const fn of this.onChange) fn()
  }

  /** Draws the wallpaper as it looks on the page, opaque, into a context of any size. Null while its image isn't there. */
  private painter(): ((ctx: OffscreenCanvasRenderingContext2D, w: number, h: number) => void) | null {
    const { bg, theme } = this.st!
    const base = theme.tokens.background
    const [a1, a2] = theme.accents.accents
    if (bg.kind !== 'image' || !bg.imagePath) {
      return (ctx, w, h) => {
        ctx.fillStyle = base
        ctx.fillRect(0, 0, w, h)
        if (bg.kind === 'generated' && bg.blur > 0) ctx.filter = `blur(${(bg.blur * w) / this.canvas.clientWidth}px)`
        ctx.drawImage(this.canvas, 0, 0, w, h)
        ctx.filter = 'none'
      }
    }
    if (!this.img?.ready || this.img.url !== imageUrl(bg)) return null
    const img = this.img.el
    const f = imageFilterCss(bg.imageFilter, bg.imageFilterStrength)
    return (ctx, w, h) => {
      // The page filters the picture and its overlay together.
      const pic = new OffscreenCanvas(w, h)
      const p = pic.getContext('2d')!
      const r = coverRect(img.naturalWidth, img.naturalHeight, w, h)
      p.drawImage(img, r.x, r.y, r.w, r.h)
      if (f.overlay) {
        p.globalAlpha = bg.imageFilterStrength
        p.globalCompositeOperation = f.blend as GlobalCompositeOperation
        if (bg.imageFilter === 'duotone') {
          const g = cssDiagonal(p, w, h)
          g.addColorStop(0, a1)
          g.addColorStop(1, a2)
          p.fillStyle = g
        } else p.fillStyle = a1
        p.fillRect(0, 0, w, h)
      }
      ctx.fillStyle = base
      ctx.fillRect(0, 0, w, h)
      ctx.filter = f.filter
      ctx.drawImage(pic, 0, 0)
      ctx.filter = 'none'
    }
  }
}

const imageUrl = (bg: BackgroundSettings) => `vertex://bg/${encodeURIComponent(bg.imagePath ?? '')}`

/** linear-gradient(135deg, …) as a canvas gradient. */
function cssDiagonal(ctx: OffscreenCanvasRenderingContext2D, w: number, h: number): CanvasGradient {
  const d = (w + h) / 4
  return ctx.createLinearGradient(w / 2 - d, h / 2 - d, w / 2 + d, h / 2 + d)
}
