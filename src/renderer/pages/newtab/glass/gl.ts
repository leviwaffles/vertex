// The WebGL2 side of the glass: programs, the wallpaper's blur levels, and drawing the shapes. Knows nothing
// about widgets; compositor.ts decides what is drawn and when. Thrown away and made anew after a lost context.
import { SHAPE_FLOATS, SHAPE_TEXELS, packShape, type LensShape } from '@shared/lens'
import { hexToRgb } from '@shared/color'
import { blurLevelSizes } from '@shared/wallpaper'
import type { WallpaperPicture } from '../wallpaper'
import { BLUR_FS, FULL_VS, SHAPE_FS, SHAPE_VS } from './shaders'

interface Level {
  w: number
  h: number
  tex: WebGLTexture
  fbo: WebGLFramebuffer
  halfTex: WebGLTexture
  halfFbo: WebGLFramebuffer
}

export interface View {
  /** Canvas, CSS px. */
  w: number
  h: number
  dpr: number
  top: number
  scroll: number
  wall: { y: number; w: number; h: number }
  cursor: { x: number; y: number } | null
  surface: string
  text: string
  /** The focus ring's color (Accent 1). */
  ring: string
  /** What dimming lays under content: the light and the dark scheme's backgrounds. */
  tones: { light: string; dark: string }
}

export const rgb01 = (hex: string): [number, number, number] => {
  const c = hexToRgb(hex)
  return [c.r / 255, c.g / 255, c.b / 255]
}

/** Texture unit of the shapes; the blur levels are on the ones before it. */
const LEVELS = blurLevelSizes(1, 1).length
const SHAPES_UNIT = LEVELS
const WORK_UNIT = LEVELS + 1

export class GlassGL {
  private shape: Program
  private blur: Program
  private shapes: WebGLTexture
  private data = new Float32Array(0)
  private count = 0
  private source: { tex: WebGLTexture; w: number; h: number; flat: boolean } | null = null
  private levels: (Level | null)[] = Array(LEVELS).fill(null)
  private made = new Set<number>()
  private size = { w: 0, h: 0 }

  constructor(readonly gl: WebGL2RenderingContext) {
    this.shape = new Program(gl, SHAPE_VS, SHAPE_FS)
    this.blur = new Program(gl, FULL_VS, BLUR_FS)
    this.shapes = this.texture(gl.NEAREST)
    gl.bindVertexArray(gl.createVertexArray())
    gl.disable(gl.DEPTH_TEST)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4)
  }

  private texture(filter: number): WebGLTexture {
    const gl = this.gl
    const tex = gl.createTexture()!
    gl.activeTexture(gl.TEXTURE0 + WORK_UNIT)
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    return tex
  }

  // ---------- wallpaper ----------
  get hasWallpaper(): boolean {
    return !!this.source
  }

  /** A new picture of the wallpaper, shown at w × h CSS px. Its blur levels are made as they're needed. */
  setWallpaper(p: WallpaperPicture, w: number, h: number): void {
    const gl = this.gl
    const { width, height } = p.canvas
    if (this.source && (this.source.w !== width || this.source.h !== height)) {
      gl.deleteTexture(this.source.tex)
      this.source = null
    }
    this.source ??= { tex: this.texture(gl.LINEAR), w: width, h: height, flat: p.flat }
    this.source.flat = p.flat
    gl.activeTexture(gl.TEXTURE0 + WORK_UNIT)
    gl.bindTexture(gl.TEXTURE_2D, this.source.tex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, p.canvas)
    // Small levels read from the mip that matches, or they'd skip pixels.
    if (!p.flat) {
      gl.generateMipmap(gl.TEXTURE_2D)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    } else gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    this.size = { w, h }
    this.made.clear()
  }

  /** The texture of a blur level, blurred now if it wasn't yet. */
  private level(i: number): WebGLTexture {
    const src = this.source!
    const s = blurLevelSizes(this.size.w, this.size.h)[i]
    if (src.flat || s.stop === 0) return src.tex
    let l = this.levels[i]
    if (this.made.has(i)) return l!.tex
    if (!l || l.w !== s.w || l.h !== s.h) {
      this.drop(i)
      const [tex, fbo] = this.target(s.w, s.h)
      const [halfTex, halfFbo] = this.target(s.w, s.h)
      l = this.levels[i] = { w: s.w, h: s.h, tex, fbo, halfTex, halfFbo }
    }
    const gl = this.gl
    const u = this.blur.use()
    gl.disable(gl.BLEND)
    gl.viewport(0, 0, s.w, s.h)
    gl.activeTexture(gl.TEXTURE0 + WORK_UNIT)
    gl.uniform1i(u('uFrom'), WORK_UNIT)
    gl.uniform1f(u('uSigma'), s.blur)
    const pass = (from: WebGLTexture, fbo: WebGLFramebuffer, x: number, y: number, lod: number) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
      gl.bindTexture(gl.TEXTURE_2D, from)
      gl.uniform2f(u('uStep'), x, y)
      gl.uniform1f(u('uLod'), lod)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    pass(src.tex, l.halfFbo, 1 / s.w, 0, Math.max(0, Math.log2(src.w / s.w)))
    pass(l.halfTex, l.fbo, 0, 1 / s.h, 0)
    this.made.add(i)
    return l.tex
  }

  private target(w: number, h: number): [WebGLTexture, WebGLFramebuffer] {
    const gl = this.gl
    const tex = this.texture(gl.LINEAR)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    const fbo = gl.createFramebuffer()!
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
    return [tex, fbo]
  }

  private drop(i: number): void {
    const l = this.levels[i]
    if (!l) return
    for (const t of [l.tex, l.halfTex]) this.gl.deleteTexture(t)
    for (const b of [l.fbo, l.halfFbo]) this.gl.deleteFramebuffer(b)
    this.levels[i] = null
    this.made.delete(i)
  }

  /** For the checks: makes every blur level now and reads each back (w, h, RGBA). */
  debugLevels(): { stop: number; w: number; h: number; px: Uint8Array }[] {
    const gl = this.gl
    return blurLevelSizes(this.size.w, this.size.h).map((s, i) => {
      const tex = this.level(i)
      const l = this.levels[i]
      const w = l && tex === l.tex ? l.w : this.source!.w
      const h = l && tex === l.tex ? l.h : this.source!.h
      let fbo = l && tex === l.tex ? l.fbo : null
      if (!fbo) {
        fbo = gl.createFramebuffer()!
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
      } else gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
      const px = new Uint8Array(w * h * 4)
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px)
      return { stop: s.stop, w, h, px }
    })
  }

  /** For the checks: a new picture and every blur level, finished on the GPU. */
  remake(p: WallpaperPicture, w: number, h: number): void {
    this.setWallpaper(p, w, h)
    for (let i = 0; i < LEVELS; i++) this.level(i)
    this.gl.readPixels(0, 0, 1, 1, this.gl.RGBA, this.gl.UNSIGNED_BYTE, new Uint8Array(4))
  }

  // ---------- shapes ----------
  setShapes(list: LensShape[]): void {
    const gl = this.gl
    const rows = Math.max(1, list.length)
    if (this.data.length < rows * SHAPE_FLOATS) this.data = new Float32Array(rows * SHAPE_FLOATS)
    list.forEach((s, i) => packShape(s, this.data, i * SHAPE_FLOATS))
    gl.activeTexture(gl.TEXTURE0 + SHAPES_UNIT)
    gl.bindTexture(gl.TEXTURE_2D, this.shapes)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, SHAPE_TEXELS, rows, 0, gl.RGBA, gl.FLOAT, this.data, 0)
    this.count = list.length
    const used = new Set(list.map((s) => s.level))
    for (let i = 0; i < LEVELS; i++) if (!used.has(i)) this.drop(i)
    this.used = used
  }
  private used = new Set<number>()

  draw(v: View): void {
    const gl = this.gl
    const tex = Array.from({ length: LEVELS }, (_, i) => (this.used.has(i) ? this.level(i) : this.source!.tex))
    tex.forEach((t, i) => {
      gl.activeTexture(gl.TEXTURE0 + i)
      gl.bindTexture(gl.TEXTURE_2D, t)
    })
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    if (!this.count) return
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    const u = this.shape.use()
    gl.uniform1i(u('uShapes'), SHAPES_UNIT) // both shaders read it
    gl.uniform1iv(u('uLevel'), tex.map((_, i) => i))
    gl.uniform2f(u('uCanvas'), v.w, v.h)
    gl.uniform1f(u('uTop'), v.top)
    gl.uniform1f(u('uScroll'), v.scroll)
    gl.uniform3f(u('uCursor'), v.cursor?.x ?? 0, v.cursor?.y ?? 0, v.cursor ? 1 : 0)
    gl.uniform3f(u('uWall'), v.wall.y, v.wall.w, v.wall.h)
    gl.uniform3fv(u('uSurface'), rgb01(v.surface))
    gl.uniform3fv(u('uText'), rgb01(v.text))
    gl.uniform3fv(u('uRing'), rgb01(v.ring))
    gl.uniform3fv(u('uDimLight'), rgb01(v.tones.light))
    gl.uniform3fv(u('uDimDark'), rgb01(v.tones.dark))
    gl.uniform1f(u('uDpr'), v.dpr)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.count)
  }
}

class Program {
  private program: WebGLProgram
  private where = new Map<string, WebGLUniformLocation | null>()

  constructor(
    private gl: WebGL2RenderingContext,
    vs: string,
    fs: string
  ) {
    const p = gl.createProgram()!
    const shaders = ([[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const).map(([type, src]) => {
      const s = gl.createShader(type)!
      gl.shaderSource(s, src)
      gl.compileShader(s)
      gl.attachShader(p, s)
      return s
    })
    gl.linkProgram(p)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`Glass shader: ${[gl.getProgramInfoLog(p), ...shaders.map((s) => gl.getShaderInfoLog(s))].join(' ')}`)
    for (const s of shaders) gl.deleteShader(s)
    this.program = p
  }

  use(): (name: string) => WebGLUniformLocation | null {
    this.gl.useProgram(this.program)
    return (name) => {
      if (!this.where.has(name)) this.where.set(name, this.gl.getUniformLocation(this.program, name))
      return this.where.get(name)!
    }
  }
}
