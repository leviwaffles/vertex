// The new tab's wallpaper: shows it (a canvas for shapes, gradient and solid color, an element for
// images), moves it while the board scrolls, and can hand out a picture of it plus blurred copies for
// glass to look through. Those are only made when asked for, and kept until the wallpaper changes.
import { BackgroundRenderer, imageFilterCss } from '../../common/background'
import type { ResolvedTheme } from '@shared/theme'
import type { BackgroundSettings } from '@shared/types'
import { LUMA } from '@shared/tokens'
import { averageColor, blurLevelSizes, coverRect, wallpaperMove, type WallpaperMove } from '@shared/wallpaper'

export interface BlurLevel {
  /** px of blur, one of BLUR_STOPS. */
  stop: number
  canvas: OffscreenCanvas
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
  private version = 0
  private tintKey = ''
  private levels: { version: number; made: Promise<BlurLevel[]> } | null = null

  constructor(
    private canvas: HTMLCanvasElement,
    private image: HTMLElement
  ) {
    this.renderer = new BackgroundRenderer(canvas)
    this.renderer.onDraw = () => this.version++
  }

  update(st: WallpaperState): void {
    this.st = st
    const { bg, theme, reduce } = st
    this.renderer.reduceMotion = reduce
    this.resize()
    if (st.glass) queueMicrotask(() => void this.autoTint())
    const key = JSON.stringify([bg, theme.accents.accents, theme.accents.bgMix, theme.tokens.background, theme.dark, reduce])
    if (key === this.key) return
    this.key = key
    this.version++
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
    if (next.height !== this.move.height) this.version++
    this.move = next
    const root = document.documentElement
    root.dataset.bgmode = next.mode
    root.style.setProperty('--bg-h', `${next.height}px`)
    this.scroll()
  }

  scroll(): void {
    // On the two elements, not the root: a variable there would restyle the whole page on every frame.
    const t = this.move.mode === 'parallax' ? `translate3d(0, ${-Math.round(scrollY * this.move.factor)}px, 0)` : ''
    this.canvas.style.transform = t
    this.image.style.transform = t
  }

  /** Where the wallpaper's top edge is in the window, and its size, in CSS px. */
  geometry(): { y: number; w: number; h: number } {
    const el = this.canvas.hidden ? this.image : this.canvas
    const r = el.getBoundingClientRect()
    return { y: r.top, w: r.width, h: r.height }
  }

  /** Blurred copies, one per blur stop (0 = sharp). Made once per wallpaper. */
  blurLevels(): Promise<BlurLevel[]> {
    if (this.levels?.version !== this.version) {
      const made = this.makeLevels()
      this.levels = { version: this.version, made }
      made.catch(() => (this.levels = null))
    }
    return this.levels!.made
  }

  private async makeLevels(): Promise<BlurLevel[]> {
    const { w, h } = this.geometry()
    const paint = await this.painter()
    const t0 = performance.now()
    const sizes = blurLevelSizes(w, h)
    const source = new OffscreenCanvas(sizes[0].w, sizes[0].h)
    paint(source.getContext('2d')!, source.width, source.height)
    const out = sizes.map((s): BlurLevel => {
      if (s.stop === 0) return { stop: 0, canvas: source }
      const canvas = new OffscreenCanvas(s.w, s.h)
      const ctx = canvas.getContext('2d')!
      ctx.imageSmoothingQuality = 'high'
      // The sharp picture first: the blur fades to transparent at the edges.
      ctx.drawImage(source, 0, 0, s.w, s.h)
      ctx.filter = `blur(${s.blur}px)`
      ctx.drawImage(source, 0, 0, s.w, s.h)
      return { stop: s.stop, canvas }
    })
    performance.measure('wallpaper-blur', { start: t0, end: performance.now() })
    return out
  }

  /** The "Auto" tint: the wallpaper's average color, as --g-auto. */
  private async autoTint(): Promise<void> {
    if (this.tintKey === this.key) return
    const key = (this.tintKey = this.key)
    const { w, h } = this.geometry()
    const cw = LUMA.sampleWidth
    const c = new OffscreenCanvas(cw, Math.max(1, Math.round((cw * h) / Math.max(1, w))))
    const ctx = c.getContext('2d', { willReadFrequently: true })!
    try {
      ;(await this.painter())(ctx, c.width, c.height)
    } catch {
      return // an image that doesn't load
    }
    if (key !== this.key) return
    document.documentElement.style.setProperty('--g-auto', averageColor(ctx.getImageData(0, 0, c.width, c.height).data))
  }

  /** Draws the wallpaper as it looks on the page, opaque, into a context of any size. */
  private async painter(): Promise<(ctx: OffscreenCanvasRenderingContext2D, w: number, h: number) => void> {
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
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.src = imageUrl(bg)
    await img.decode()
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
