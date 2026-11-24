// Constellation: the Vertices background as something to play with. Points in your accents drift,
// link up when they're near each other (lines fade with distance) and follow, flee or link to your
// mouse. Runs on the board's frame clock, so it pauses when scrolled away or hidden, and holds still
// when Windows asks for less motion.
import { h } from '../common/dom'
import type { WidgetContext, WidgetHandle } from './api'
import './styles/fun.css'

type S = { points: number; mouse: 'attract' | 'repel' | 'connect'; link: number }
interface P {
  x: number
  y: number
  vx: number
  vy: number
  c: 0 | 1 | 2
  r: number
}

/** One step of the simulation (pure, for tests): drift, mouse force, damping, bounce off the edges. */
export function stepPoints(ps: P[], w: number, hgt: number, mouse: { x: number; y: number } | null, mode: S['mouse'], dt: number): void {
  for (const p of ps) {
    if (mouse && mode !== 'connect') {
      const dx = mouse.x - p.x
      const dy = mouse.y - p.y
      const d2 = dx * dx + dy * dy
      if (d2 < 160 * 160 && d2 > 1) {
        const f = ((mode === 'attract' ? 1 : -1.6) * 900) / (d2 + 900)
        const d = Math.sqrt(d2)
        p.vx += (dx / d) * f * dt * 0.06
        p.vy += (dy / d) * f * dt * 0.06
      }
    }
    p.vx *= 0.985
    p.vy *= 0.985
    // A minimum drift so the scene never freezes.
    const sp = Math.hypot(p.vx, p.vy)
    if (sp < 0.05) {
      p.vx += (Math.random() - 0.5) * 0.02
      p.vy += (Math.random() - 0.5) * 0.02
    }
    p.x += p.vx * dt * 0.06
    p.y += p.vy * dt * 0.06
    if (p.x < 0 || p.x > w) {
      p.vx *= -1
      p.x = Math.min(w, Math.max(0, p.x))
    }
    if (p.y < 0 || p.y > hgt) {
      p.vy *= -1
      p.y = Math.min(hgt, Math.max(0, p.y))
    }
  }
}

export function mount(ctx: WidgetContext): WidgetHandle {
  const canvas = h('canvas.cncanvas', { role: 'img', 'aria-label': 'Moving points that link up near each other and react to the mouse' }) as HTMLCanvasElement
  const g = canvas.getContext('2d')!
  ctx.el.append(h('div.wconst', canvas))
  let ps: P[] = []
  let w = 1
  let hgt = 1
  let mouse: { x: number; y: number } | null = null
  let lastT = 0
  let colors: string[] = []
  const s = () => ctx.settings as S
  const still = matchMedia('(prefers-reduced-motion: reduce)')

  const readColors = () => {
    const cs = getComputedStyle(canvas)
    colors = [1, 2, 3].map((i) => cs.getPropertyValue(`--accent-${i}`).trim() || '#888')
  }
  const seed = () => {
    const n = s().points
    ps = Array.from({ length: n }, (_, i) => ({ x: Math.random() * w, y: Math.random() * hgt, vx: (Math.random() - 0.5) * 0.8, vy: (Math.random() - 0.5) * 0.8, c: (i % 3) as 0 | 1 | 2, r: 1.6 + Math.random() * 2 }))
  }
  const fit = () => {
    const r = canvas.getBoundingClientRect()
    const dpr = devicePixelRatio || 1
    const nw = Math.max(1, r.width)
    const nh = Math.max(1, r.height)
    for (const p of ps) {
      p.x *= nw / w
      p.y *= nh / hgt
    }
    w = nw
    hgt = nh
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(hgt * dpr)
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
  }

  const render = () => {
    const link = s().link
    g.clearRect(0, 0, w, hgt)
    g.lineWidth = 1
    for (let i = 0; i < ps.length; i++) {
      const a = ps[i]
      for (let j = i + 1; j < ps.length; j++) {
        const b = ps[j]
        const d = Math.hypot(a.x - b.x, a.y - b.y)
        if (d > link) continue
        g.strokeStyle = colors[a.c]
        g.globalAlpha = (1 - d / link) * 0.55
        g.beginPath()
        g.moveTo(a.x, a.y)
        g.lineTo(b.x, b.y)
        g.stroke()
      }
      if (mouse && s().mouse === 'connect') {
        const d = Math.hypot(a.x - mouse.x, a.y - mouse.y)
        if (d < link * 1.4) {
          g.strokeStyle = colors[a.c]
          g.globalAlpha = (1 - d / (link * 1.4)) * 0.9
          g.beginPath()
          g.moveTo(a.x, a.y)
          g.lineTo(mouse.x, mouse.y)
          g.stroke()
        }
      }
    }
    g.globalAlpha = 1
    for (const p of ps) {
      g.fillStyle = colors[p.c]
      g.beginPath()
      g.arc(p.x, p.y, p.r, 0, Math.PI * 2)
      g.fill()
    }
  }

  canvas.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect()
    mouse = { x: e.clientX - r.left, y: e.clientY - r.top }
  })
  canvas.addEventListener('pointerleave', () => (mouse = null))
  // Click to scatter the points away from the click.
  canvas.addEventListener('pointerdown', (e) => {
    const r = canvas.getBoundingClientRect()
    const cx = e.clientX - r.left
    const cy = e.clientY - r.top
    for (const p of ps) {
      const d = Math.max(20, Math.hypot(p.x - cx, p.y - cy))
      p.vx += ((p.x - cx) / d) * (400 / d)
      p.vy += ((p.y - cy) / d) * (400 / d)
    }
  })

  ctx.frame((t) => {
    const dt = lastT ? Math.min(50, t - lastT) : 16
    lastT = t
    if (!still.matches) stepPoints(ps, w, hgt, mouse, s().mouse, dt)
    render()
  })
  requestAnimationFrame(() => {
    fit()
    readColors()
    seed()
    render()
  })
  return {
    update: () => {
      if (ps.length !== s().points) seed()
    },
    resize: () => fit(),
    theme: () => readColors(),
    show: () => (lastT = 0)
  }
}
