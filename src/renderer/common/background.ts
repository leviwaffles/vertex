// Procedural geometric backgrounds. Deterministic: same seed + settings + size => same picture.
import { mulberry32, dailySeed } from '@shared/random'
import { gradientBlobs, gradientColors, solidFill } from '@shared/wallpaper'
import { FIB } from '@shared/tokens'
import { hexToRgb } from '@shared/color'
import type { BackgroundSettings, ShapeStyle } from '@shared/types'

export interface BgColors {
  accents: [string, string, string]
  mix: [number, number, number]
  dark: boolean
  /** The theme's page background. */
  bg: string
}

type Kind = 'circle' | 'triangle' | 'square' | 'hexagon' | 'line' | 'arc' | 'blob' | 'point'

interface Shape {
  kind: Kind
  x: number
  y: number
  size: number
  rot: number
  color: string
  alpha: number
  filled: boolean
  vx: number
  vy: number
  vr: number
  sweep: number
  phase: number
  /** Arcs only: how many concentric bands. */
  rings: number
}

interface Scene {
  w: number
  h: number
  shapes: Shape[]
  dots?: { spacing: number; colors: string[] }
  topo?: { noise: Noise; levels: { value: number; color: string; alpha: number }[] }
  style: ShapeStyle
}

// ---- seeded smooth 2D/3D value noise for topographic lines ----
class Noise {
  private perm: Uint8Array
  constructor(rand: () => number) {
    const p = Array.from({ length: 256 }, (_, i) => i)
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1))
      ;[p[i], p[j]] = [p[j], p[i]]
    }
    this.perm = new Uint8Array(512)
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255]
  }
  private grad(h: number, x: number, y: number, z: number): number {
    const u = h < 8 ? x : y
    const v = h < 4 ? y : h === 12 || h === 14 ? x : z
    return ((h & 1) === 0 ? u : -u) + ((h & 2) === 0 ? v : -v)
  }
  noise(x: number, y: number, z: number): number {
    const P = this.perm
    const X = Math.floor(x) & 255, Y = Math.floor(y) & 255, Z = Math.floor(z) & 255
    x -= Math.floor(x)
    y -= Math.floor(y)
    z -= Math.floor(z)
    const f = (t: number) => t * t * t * (t * (t * 6 - 15) + 10)
    const u = f(x), v = f(y), w = f(z)
    const A = P[X] + Y, AA = P[A] + Z, AB = P[A + 1] + Z, B = P[X + 1] + Y, BA = P[B] + Z, BB = P[B + 1] + Z
    const l = (a: number, b: number, t: number) => a + t * (b - a)
    return l(
      l(l(this.grad(P[AA] & 15, x, y, z), this.grad(P[BA] & 15, x - 1, y, z), u), l(this.grad(P[AB] & 15, x, y - 1, z), this.grad(P[BB] & 15, x - 1, y - 1, z), u), v),
      l(l(this.grad(P[AA + 1] & 15, x, y, z - 1), this.grad(P[BA + 1] & 15, x - 1, y, z - 1), u), l(this.grad(P[AB + 1] & 15, x, y - 1, z - 1), this.grad(P[BB + 1] & 15, x - 1, y - 1, z - 1), u), v),
      w
    )
  }
}

/** Bridson's Poisson-disc sampling: evenly spread, natural-looking points. */
function poisson(w: number, h: number, r: number, rand: () => number, max = 1200): [number, number][] {
  const cell = r / Math.SQRT2
  const gw = Math.ceil(w / cell), gh = Math.ceil(h / cell)
  const grid = new Int32Array(gw * gh).fill(-1)
  const pts: [number, number][] = []
  const active: number[] = []
  const add = (x: number, y: number) => {
    pts.push([x, y])
    active.push(pts.length - 1)
    grid[Math.floor(y / cell) * gw + Math.floor(x / cell)] = pts.length - 1
  }
  add(rand() * w, rand() * h)
  while (active.length && pts.length < max) {
    const ai = Math.floor(rand() * active.length)
    const [px, py] = pts[active[ai]]
    let found = false
    for (let k = 0; k < 20; k++) {
      const a = rand() * Math.PI * 2
      const d = r * (1 + rand())
      const x = px + Math.cos(a) * d, y = py + Math.sin(a) * d
      if (x < 0 || y < 0 || x >= w || y >= h) continue
      const gx = Math.floor(x / cell), gy = Math.floor(y / cell)
      let ok = true
      for (let yy = Math.max(0, gy - 2); yy <= Math.min(gh - 1, gy + 2) && ok; yy++) {
        for (let xx = Math.max(0, gx - 2); xx <= Math.min(gw - 1, gx + 2); xx++) {
          const i = grid[yy * gw + xx]
          if (i >= 0) {
            const dx = pts[i][0] - x, dy = pts[i][1] - y
            if (dx * dx + dy * dy < r * r) {
              ok = false
              break
            }
          }
        }
      }
      if (ok) {
        add(x, y)
        found = true
        break
      }
    }
    if (!found) active.splice(ai, 1)
  }
  return pts
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t

export function effectiveSeed(s: BackgroundSettings): number {
  return s.daily ? dailySeed() : s.seed
}

export function generate(s: BackgroundSettings, w: number, h: number, colors: BgColors): Scene {
  const rand = mulberry32(effectiveSeed(s) * 9973 + 17)
  const total = colors.mix[0] + colors.mix[1] + colors.mix[2] || 1
  const pickColor = () => {
    if (s.colorMode === 'white') return '#FFFFFF'
    let r = rand() * total
    for (let i = 0; i < 3; i++) {
      r -= colors.mix[i]
      if (r <= 0) return colors.accents[i]
    }
    return colors.accents[0]
  }
  const alpha = () => lerp(s.intensityMin, Math.max(s.intensityMin, s.intensityMax), rand())
  const size = () => lerp(s.sizeMin, Math.max(s.sizeMin, s.sizeMax), rand())
  const rot = () => ((rand() * 2 - 1) * s.rotation * Math.PI) / 180
  const scene: Scene = { w, h, shapes: [], style: s.style }

  if (s.style === 'dots') {
    const colorsList: string[] = []
    for (let i = 0; i < 3; i++) for (let k = 0; k < Math.round((colors.mix[i] / total) * 12); k++) colorsList.push(colors.accents[i])
    if (!colorsList.length) colorsList.push(colors.accents[0])
    scene.dots = { spacing: lerp(56, 14, s.density) * (0.6 + s.spacing * 0.8), colors: s.colorMode === 'white' ? ['#FFFFFF'] : colorsList }
    return scene
  }
  if (s.style === 'topo') {
    const levels = Math.round(lerp(6, 22, s.density))
    scene.topo = {
      noise: new Noise(rand),
      levels: Array.from({ length: levels }, (_, i) => ({ value: -0.9 + (1.8 * (i + 0.5)) / levels, color: pickColor(), alpha: alpha() }))
    }
    return scene
  }

  const spread = 0.6 + s.spacing * 0.8
  const minDist = (s.style === 'vertices' ? lerp(150, 46, s.density) : s.style === 'arcs' ? lerp(340, 130, s.density) : lerp(260, 60, s.density)) * spread
  const pts = poisson(w + 80, h + 80, Math.max(18, minDist), rand)
  const kinds: Record<Exclude<ShapeStyle, 'dots' | 'topo'>, Kind[]> = {
    vertices: ['point'],
    circles: ['circle'],
    triangles: ['triangle'],
    hexagons: ['hexagon'],
    squares: ['square'],
    lines: ['line'],
    arcs: ['arc'],
    blobs: ['blob'],
    mixed: ['circle', 'triangle', 'square', 'hexagon', 'line', 'arc']
  }
  const pool = kinds[s.style as keyof typeof kinds] ?? ['circle']
  for (const [x, y] of pts) {
    const kind = pool[Math.floor(rand() * pool.length)]
    const speed = kind === 'point' ? 0.12 : 0.05
    const a = rand() * Math.PI * 2
    // Arcs are concentric bands at tidy quarter-turn angles (a little jitter from the rotation
    // setting), so they read as a deliberate pattern rather than scattered squiggles.
    const isArc = kind === 'arc'
    scene.shapes.push({
      kind,
      x: x - 40,
      y: y - 40,
      size: kind === 'point' ? Math.max(1.2, size() / 12) : kind === 'blob' ? size() * 3 : isArc ? size() * (s.style === 'arcs' ? 2.4 : 1.4) : size(),
      rot: isArc ? Math.floor(rand() * 4) * (Math.PI / 2) + rot() * 0.15 : rot(),
      color: pickColor(),
      alpha: alpha(),
      filled: rand() < 0.45,
      vx: Math.cos(a) * speed * (0.4 + rand()),
      vy: Math.sin(a) * speed * (0.4 + rand()),
      vr: isArc ? 0 : (rand() - 0.5) * 0.002,
      sweep: rand() < 0.65 ? Math.PI : Math.PI / 2,
      phase: rand() * Math.PI * 2,
      rings: s.style === 'arcs' ? 3 + Math.floor(rand() * 3) : 1 + Math.floor(rand() * 2)
    })
  }
  return scene
}

function hexA(color: string, a: number): string {
  const n = parseInt(color.slice(1), 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${Math.max(0, Math.min(1, a))})`
}

function polygon(ctx: CanvasRenderingContext2D, sides: number, r: number): void {
  ctx.beginPath()
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2 - Math.PI / 2
    const x = Math.cos(a) * r, y = Math.sin(a) * r
    if (i) ctx.lineTo(x, y)
    else ctx.moveTo(x, y)
  }
  ctx.closePath()
}

/**
 * Topographic contours: marching squares over smooth noise, then the little segments are joined into
 * continuous lines and drawn as curves (through segment midpoints), so contours flow instead of
 * looking faceted.
 */
function drawTopo(ctx: CanvasRenderingContext2D, scene: Scene, s: BackgroundSettings, time: number, lw: number): void {
  const { w, h } = scene
  const { noise, levels } = scene.topo!
  // Finer sampling for a still image; a little coarser while animating to keep frames cheap.
  const step = time ? 11 : 8
  const sc = lerp(0.0035, 0.0012, s.spacing) * (s.sizeMax / 60)
  const z = time / 40000
  const cols = Math.ceil(w / step) + 2, rows = Math.ceil(h / step) + 2
  const field = new Float32Array(cols * rows)
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) field[j * cols + i] = noise.noise(i * step * sc, j * step * sc, z) * 1.4

  // Edge ids: 2 per grid point. Even = horizontal edge to the right, odd = vertical edge below.
  const nEdges = cols * rows * 2
  const px = new Float32Array(nEdges), py = new Float32Array(nEdges)
  const segA: number[] = [], segB: number[] = []
  const slot0 = new Int32Array(nEdges), slot1 = new Int32Array(nEdges)
  const used = new Uint8Array(cols * rows * 2) // segments per level never exceed 2 per cell

  ctx.lineWidth = lw
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  for (const lv of levels) {
    segA.length = 0
    segB.length = 0
    slot0.fill(-1)
    slot1.fill(-1)
    const link = (e: number, seg: number) => {
      if (slot0[e] < 0) slot0[e] = seg
      else slot1[e] = seg
    }
    const addSeg = (e1: number, e2: number) => {
      const k = segA.length
      segA.push(e1)
      segB.push(e2)
      link(e1, k)
      link(e2, k)
    }
    for (let j = 0; j < rows - 1; j++) {
      for (let i = 0; i < cols - 1; i++) {
        const g = j * cols + i
        const a = field[g] - lv.value, b = field[g + 1] - lv.value
        const c = field[g + cols + 1] - lv.value, d = field[g + cols] - lv.value
        const idx = (a > 0 ? 8 : 0) | (b > 0 ? 4 : 0) | (c > 0 ? 2 : 0) | (d > 0 ? 1 : 0)
        if (idx === 0 || idx === 15) continue
        const x = i * step, y = j * step
        const T = g * 2, R = (g + 1) * 2 + 1, B = (g + cols) * 2, L = g * 2 + 1
        const t = (p: number, q: number) => p / (p - q)
        px[T] = x + step * t(a, b); py[T] = y
        px[R] = x + step; py[R] = y + step * t(b, c)
        px[B] = x + step * t(d, c); py[B] = y + step
        px[L] = x; py[L] = y + step * t(a, d)
        switch (idx) {
          case 1: case 14: addSeg(L, B); break
          case 2: case 13: addSeg(B, R); break
          case 3: case 12: addSeg(L, R); break
          case 4: case 11: addSeg(T, R); break
          case 5: addSeg(L, T); addSeg(B, R); break
          case 6: case 9: addSeg(T, B); break
          case 7: case 8: addSeg(L, T); break
          case 10: addSeg(L, B); addSeg(T, R); break
        }
      }
    }
    // Walk segments into chains of edge points.
    used.fill(0, 0, segA.length)
    ctx.strokeStyle = hexA(lv.color, lv.alpha)
    ctx.beginPath()
    const next = (e: number, from: number) => (slot0[e] === from ? slot1[e] : slot0[e])
    for (let k = 0; k < segA.length; k++) {
      if (used[k]) continue
      used[k] = 1
      const chain = [segA[k], segB[k]]
      // forward
      for (let e = segB[k], cur = k; ; ) {
        const n = next(e, cur)
        if (n < 0 || used[n]) break
        used[n] = 1
        e = segA[n] === e ? segB[n] : segA[n]
        cur = n
        chain.push(e)
      }
      // backward
      for (let e = segA[k], cur = k; ; ) {
        const n = next(e, cur)
        if (n < 0 || used[n]) break
        used[n] = 1
        e = segA[n] === e ? segB[n] : segA[n]
        cur = n
        chain.unshift(e)
      }
      const closed = chain.length > 3 && chain[0] === chain[chain.length - 1]
      const n = chain.length
      const X = (m: number) => px[chain[m]], Y = (m: number) => py[chain[m]]
      if (closed) {
        ctx.moveTo((X(0) + X(1)) / 2, (Y(0) + Y(1)) / 2)
        for (let m = 1; m < n - 1; m++) ctx.quadraticCurveTo(X(m), Y(m), (X(m) + X(m + 1)) / 2, (Y(m) + Y(m + 1)) / 2)
        ctx.quadraticCurveTo(X(0), Y(0), (X(0) + X(1)) / 2, (Y(0) + Y(1)) / 2)
      } else {
        ctx.moveTo(X(0), Y(0))
        for (let m = 1; m < n - 1; m++) ctx.quadraticCurveTo(X(m), Y(m), (X(m) + X(m + 1)) / 2, (Y(m) + Y(m + 1)) / 2)
        ctx.lineTo(X(n - 1), Y(n - 1))
      }
    }
    ctx.stroke()
  }
}

export function draw(ctx: CanvasRenderingContext2D, scene: Scene, s: BackgroundSettings, time: number): void {
  const { w, h } = scene
  ctx.clearRect(0, 0, w, h)
  const lw = Math.max(0.5, s.lineWidth)

  if (scene.dots) {
    const sp = scene.dots.spacing
    const rand = mulberry32(effectiveSeed(s))
    const r = Math.max(0.8, s.sizeMin / 14)
    for (let y = sp / 2; y < h; y += sp) {
      for (let x = sp / 2; x < w; x += sp) {
        const pick = rand()
        const a = lerp(s.intensityMin, s.intensityMax, rand())
        const pulse = time ? 0.75 + 0.25 * Math.sin(time / 1400 + pick * 20) : 1
        const color = scene.dots.colors[Math.floor(pick * scene.dots.colors.length)]
        ctx.fillStyle = hexA(color, a * pulse)
        ctx.beginPath()
        ctx.arc(x, y, r * (0.6 + rand() * 0.8), 0, Math.PI * 2)
        ctx.fill()
      }
    }
    return
  }

  if (scene.topo) {
    drawTopo(ctx, scene, s, time, lw)
    return
  }

  // Vertices: connections first, then points.
  if (scene.style === 'vertices') {
    const pts = scene.shapes
    const maxD = s.connectDistance
    const maxD2 = maxD * maxD
    ctx.lineWidth = lw
    // Lines and points are drawn in batches, one path per color and strength (in 1/64 steps, too fine to
    // see): a few strokes a frame instead of hundreds.
    const batches = new Map<string, number[]>()
    const add = (color: string, a: number, ...xy: number[]) => {
      const k = `${color}|${Math.round(Math.max(0, Math.min(1, a)) * 64)}`
      const b = batches.get(k)
      if (b) b.push(...xy)
      else batches.set(k, xy)
    }
    // Spatial hash so this stays fast with many points.
    const cell = maxD
    const buckets = new Map<number, number[]>()
    pts.forEach((p, i) => {
      const k = Math.floor(p.x / cell) * 10007 + Math.floor(p.y / cell)
      const b = buckets.get(k)
      if (b) b.push(i)
      else buckets.set(k, [i])
    })
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i]
      const cx = Math.floor(p.x / cell), cy = Math.floor(p.y / cell)
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const b = buckets.get((cx + dx) * 10007 + cy + dy)
          if (!b) continue
          for (const j of b) {
            if (j <= i) continue
            const q = pts[j]
            const ddx = p.x - q.x, ddy = p.y - q.y
            const d2 = ddx * ddx + ddy * ddy
            if (d2 > maxD2) continue
            const fade = 1 - Math.sqrt(d2) / maxD
            add(p.color, ((p.alpha + q.alpha) / 2) * fade, p.x, p.y, q.x, q.y)
          }
        }
      }
    }
    for (const [k, xy] of batches) {
      const [color, a] = k.split('|')
      ctx.strokeStyle = hexA(color, Number(a) / 64)
      ctx.beginPath()
      for (let i = 0; i < xy.length; i += 4) {
        ctx.moveTo(xy[i], xy[i + 1])
        ctx.lineTo(xy[i + 2], xy[i + 3])
      }
      ctx.stroke()
    }
    batches.clear()
    for (const p of pts) add(p.color, p.alpha * 1.6, p.x, p.y, p.size)
    for (const [k, xyr] of batches) {
      const [color, a] = k.split('|')
      ctx.fillStyle = hexA(color, Number(a) / 64)
      ctx.beginPath()
      for (let i = 0; i < xyr.length; i += 3) {
        ctx.moveTo(xyr[i] + xyr[i + 2], xyr[i + 1])
        ctx.arc(xyr[i], xyr[i + 1], xyr[i + 2], 0, Math.PI * 2)
      }
      ctx.fill()
    }
    return
  }

  for (const sh of scene.shapes) {
    ctx.save()
    ctx.translate(sh.x, sh.y)
    ctx.rotate(sh.rot)
    const fill = hexA(sh.color, sh.alpha * 0.7)
    const stroke = hexA(sh.color, sh.alpha)
    ctx.lineWidth = lw * 1.4
    ctx.fillStyle = fill
    ctx.strokeStyle = stroke
    const r = sh.size / 2
    switch (sh.kind) {
      case 'circle':
        ctx.beginPath()
        ctx.arc(0, 0, r, 0, Math.PI * 2)
        if (sh.filled) ctx.fill()
        else ctx.stroke()
        break
      case 'triangle':
        polygon(ctx, 3, r)
        if (sh.filled) ctx.fill()
        else ctx.stroke()
        break
      case 'square':
        ctx.beginPath()
        ctx.roundRect(-r, -r, r * 2, r * 2, Math.min(4, r / 4))
        if (sh.filled) ctx.fill()
        else ctx.stroke()
        break
      case 'hexagon':
        polygon(ctx, 6, r)
        if (sh.filled) ctx.fill()
        else ctx.stroke()
        break
      case 'line':
        ctx.beginPath()
        ctx.moveTo(-r * 1.4, 0)
        ctx.lineTo(r * 1.4, 0)
        ctx.stroke()
        break
      case 'arc': {
        // Concentric bands, outermost first, evenly spaced and stopping short of the centre.
        const gap = Math.max(ctx.lineWidth * 3.2, r / (sh.rings + 1.5))
        ctx.lineCap = 'round'
        ctx.beginPath()
        for (let k = 0; k < sh.rings; k++) {
          const rr = r - k * gap
          if (rr < gap * 0.8) break
          ctx.moveTo(rr, 0)
          ctx.arc(0, 0, rr, 0, sh.sweep)
        }
        ctx.stroke()
        break
      }
      case 'blob': {
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r)
        g.addColorStop(0, hexA(sh.color, sh.alpha))
        g.addColorStop(1, hexA(sh.color, 0))
        ctx.fillStyle = g
        ctx.beginPath()
        ctx.ellipse(0, 0, r, r * (0.7 + 0.3 * Math.sin(sh.phase)), 0, 0, Math.PI * 2)
        ctx.fill()
        break
      }
    }
    ctx.restore()
  }
}

function step(scene: Scene, dt: number): void {
  const pad = 60
  for (const sh of scene.shapes) {
    sh.x += sh.vx * dt
    sh.y += sh.vy * dt
    sh.rot += sh.vr * dt
    sh.phase += 0.0006 * dt
    if (sh.x < -pad) sh.x += scene.w + pad * 2
    if (sh.x > scene.w + pad) sh.x -= scene.w + pad * 2
    if (sh.y < -pad) sh.y += scene.h + pad * 2
    if (sh.y > scene.h + pad) sh.y -= scene.h + pad * 2
  }
}

/** The gradient has no detail, so it's drawn this small (longer side, px) and scaled up by the page. */
const GRADIENT_SIZE = FIB[10]
/** Time between two frames of the gradient's slow drift, ms. */
const GRADIENT_FRAME = FIB[8]

/**
 * Soft accent colors that drift and loop. `w` × `h` is the context's own (small) size. The math is done
 * in floats with one rounding at the end: layering canvas gradients rounds at every layer, which shows
 * as a plaid texture once it's scaled up.
 */
function drawGradient(ctx: CanvasRenderingContext2D, w: number, h: number, s: BackgroundSettings, colors: BgColors, time: number): void {
  const list = gradientColors(colors, s.gradientStops).map(hexToRgb)
  const bg = hexToRgb(colors.bg)
  const size = Math.max(w, h)
  const blobs = gradientBlobs(effectiveSeed(s), time, list.length).map((b) => ({ x: b.x * w, y: b.y * h, r: b.r * size, c: list[b.color] }))
  const img = ctx.createImageData(w, h)
  const d = img.data
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i += 4) {
      let { r, g, b } = bg
      for (const o of blobs) {
        const dx = x + 0.5 - o.x, dy = y + 0.5 - o.y
        const t = (dx * dx + dy * dy) / (o.r * o.r)
        if (t >= 1) continue
        const a = (Math.cos(Math.sqrt(t) * Math.PI) + 1) / 2
        r += (o.c.r - r) * a
        g += (o.c.g - g) * a
        b += (o.c.b - b) * a
      }
      d[i] = r
      d[i + 1] = g
      d[i + 2] = b
      d[i + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
}

/**
 * Time between two frames of the drift, ms: up to 60 fps for shapes and lines (a few batched strokes), 30 for
 * the dots and contour styles, which cost more to draw.
 */
const SHAPE_FRAME = 1000 / 60 - 3
const HEAVY_FRAME = 33

/** Owns a canvas: sizes it, draws the scene, and runs the optional drift animation (paused when hidden). */
export class BackgroundRenderer {
  private ctx: CanvasRenderingContext2D
  private scene: Scene | null = null
  private settings!: BackgroundSettings
  private base!: BackgroundSettings // as given; `settings` may have preview tweaks
  private colors!: BgColors
  private raf = 0
  private last = 0
  private t0 = performance.now()
  /** How long the gradient has been drifting: it picks up where it was after a pause or a resize. */
  private drift = 0
  private ro: ResizeObserver
  reduceMotion = false
  /** Called after every draw; `moving` for a frame of the drift (nothing else changed). */
  onDraw: ((moving: boolean) => void) | null = null
  /** Generate for this logical size and scale down (used by small previews). */
  virtualSize: { w: number; h: number } | null = null

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!
    this.ro = new ResizeObserver(() => this.rebuild())
    this.ro.observe(canvas)
    document.addEventListener('visibilitychange', this.onVis)
  }

  private onVis = () => (document.hidden ? this.stop() : this.maybeStart())

  update(s: BackgroundSettings, colors: BgColors): void {
    this.base = s
    this.settings = s
    this.colors = colors
    this.canvas.style.filter = s.kind !== 'gradient' && s.kind !== 'solid' && s.blur > 0 ? `blur(${s.blur}px)` : ''
    this.rebuild()
  }

  private rebuild(): void {
    if (!this.settings) return
    const rect = this.canvas.getBoundingClientRect()
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const flat = this.settings.kind === 'gradient' || this.settings.kind === 'solid'
    const k0 = flat ? (this.settings.kind === 'solid' ? 0 : GRADIENT_SIZE / Math.max(1, rect.width, rect.height)) : dpr
    const cw = Math.max(1, Math.round(rect.width * k0)), ch = Math.max(1, Math.round(rect.height * k0))
    if (this.canvas.width !== cw || this.canvas.height !== ch) {
      this.canvas.width = cw
      this.canvas.height = ch
    }
    if (flat) {
      this.scene = null
      this.settings = this.base
      this.ctx.setTransform(1, 0, 0, 1, 0, 0)
      this.render(0)
      this.maybeStart()
      return
    }
    const vw = this.virtualSize?.w ?? rect.width
    const vh = this.virtualSize?.h ?? rect.height
    // Small previews draw a big virtual area scaled down; thicken lines so they don't vanish.
    const shrink = this.virtualSize ? vw / Math.max(1, rect.width) : 1
    if (shrink > 1.5) this.settings = { ...this.settings, lineWidth: this.base.lineWidth * Math.min(3, shrink * 0.55) }
    else this.settings = this.base
    this.scene = generate(this.settings, vw, vh, this.colors)
    if (this.virtualSize) {
      // Scale the full-size scene down evenly (no stretching), centered, cropping any extra.
      const k = Math.max(cw / vw, ch / vh)
      this.ctx.setTransform(k, 0, 0, k, (cw - vw * k) / 2, (ch - vh * k) / 2)
    } else this.ctx.setTransform(cw / vw, 0, 0, ch / vh, 0, 0)
    this.render(0)
    this.maybeStart()
  }

  private render(time: number, moving = false): void {
    const { width: w, height: h } = this.canvas
    if (this.settings.kind === 'gradient') drawGradient(this.ctx, w, h, this.settings, this.colors, this.drift)
    else if (this.settings.kind === 'solid') {
      this.ctx.fillStyle = solidFill(this.settings.solidColor, this.colors)
      this.ctx.fillRect(0, 0, w, h)
    } else if (this.scene) draw(this.ctx, this.scene, this.settings, time)
    this.onDraw?.(moving)
  }

  private maybeStart(): void {
    const want = this.settings?.animate && this.settings.kind !== 'solid' && !this.reduceMotion && !document.hidden
    if (want && !this.raf) {
      this.last = performance.now()
      const loop = (now: number) => {
        this.raf = requestAnimationFrame(loop)
        const dt = now - this.last
        if (dt < this.frameMs()) return
        this.last = now
        this.drift += Math.min(dt, 100)
        if (this.scene) step(this.scene, Math.min(dt, 100) / 16)
        this.render(now - this.t0, true)
      }
      this.raf = requestAnimationFrame(loop)
    } else if (!want) this.stop()
  }

  private frameMs(): number {
    if (this.settings.kind === 'gradient') return GRADIENT_FRAME
    return this.settings.style === 'dots' || this.settings.style === 'topo' ? HEAVY_FRAME : SHAPE_FRAME
  }

  stop(): void {
    if (this.raf) cancelAnimationFrame(this.raf)
    this.raf = 0
  }

  /** Nothing to show until the next update(). */
  idle(): void {
    this.stop()
    this.settings = undefined as unknown as BackgroundSettings
  }

  destroy(): void {
    this.stop()
    this.ro.disconnect()
    document.removeEventListener('visibilitychange', this.onVis)
  }
}

/** CSS filter for uploaded background images so they match the theme. */
export function imageFilterCss(mode: BackgroundSettings['imageFilter'], strength: number): { filter: string; overlay: string | null; blend: string } {
  if (mode === 'tint') return { filter: `saturate(${1 - strength * 0.6})`, overlay: 'var(--accent-1)', blend: 'color' }
  if (mode === 'duotone') return { filter: `grayscale(1) contrast(${1 + strength * 0.4})`, overlay: 'linear-gradient(135deg, var(--accent-1), var(--accent-2))', blend: 'screen' }
  return { filter: 'none', overlay: null, blend: 'normal' }
}
