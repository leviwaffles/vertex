// Shapes: geometric shapes in your accents (filled, outlined or with a two-accent gradient), slowly
// turning if you like, or the Vertex logo.
import { h } from '../common/dom'
import { logoSvg } from '@shared/logo'
import type { WidgetContext, WidgetHandle } from './api'
import './styles/blocks.css'

type Shape = 'circle' | 'ring' | 'square' | 'triangle' | 'diamond' | 'hexagon' | 'star' | 'blob' | 'pill' | 'logo'
type S = { shape: Shape; fill: 'inherit' | 1 | 2 | 3; second: 'none' | '1' | '2' | '3'; outline: boolean; rotate: number; spin: boolean; seed: number }

const poly = (n: number, r: number, rot = -90, inner = 0) => {
  const pts: string[] = []
  const k = inner ? n * 2 : n
  for (let i = 0; i < k; i++) {
    const a = ((rot + (360 / k) * i) * Math.PI) / 180
    const rr = inner && i % 2 ? inner : r
    pts.push(`${(50 + rr * Math.cos(a)).toFixed(2)},${(50 + rr * Math.sin(a)).toFixed(2)}`)
  }
  return pts.join(' ')
}

/** A smooth closed blob through 7 points at seeded distances from the middle. */
export function blobPath(seed: number): string {
  let x = (seed * 2654435761) >>> 0 || 7
  const rnd = () => ((x = (x * 1664525 + 1013904223) >>> 0) / 4294967296)
  const n = 7
  const pts = Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2
    const r = 30 + rnd() * 16
    return [50 + r * Math.cos(a), 50 + r * Math.sin(a)]
  })
  const mid = (a: number[], b: number[]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  let d = `M${mid(pts[n - 1], pts[0]).map((v) => v.toFixed(2)).join(' ')}`
  for (let i = 0; i < n; i++) {
    const m = mid(pts[i], pts[(i + 1) % n])
    d += `Q${pts[i][0].toFixed(2)} ${pts[i][1].toFixed(2)} ${m[0].toFixed(2)} ${m[1].toFixed(2)}`
  }
  return `${d}Z`
}

export function shapeMarkup(shape: Shape, seed: number): string {
  switch (shape) {
    case 'circle':
    case 'ring':
      return '<circle cx="50" cy="50" r="44"/>'
    case 'square':
      return '<rect x="8" y="8" width="84" height="84" rx="6"/>'
    case 'triangle':
      return `<polygon points="${poly(3, 48, -90)}" transform="translate(0 7)"/>`
    case 'diamond':
      return `<polygon points="${poly(4, 46, -90)}"/>`
    case 'hexagon':
      return `<polygon points="${poly(6, 46, 0)}"/>`
    case 'star':
      return `<polygon points="${poly(5, 47, -90, 20)}" transform="translate(0 3)"/>`
    case 'blob':
      return `<path d="${blobPath(seed)}"/>`
    default:
      return ''
  }
}

let gradN = 0

export function mount(ctx: WidgetContext): WidgetHandle {
  const el = h('div.wshape', { role: 'img' })
  ctx.el.append(el)
  const gid = `wsg${++gradN}`
  const draw = () => {
    const s = ctx.settings as S
    const c1 = s.fill === 'inherit' ? 'var(--w-accent)' : `var(--accent-${s.fill})`
    const c2 = s.second === 'none' ? '' : `var(--accent-${s.second})`
    el.className = `wshape ${s.shape}${s.spin ? ' spin' : ''}`
    el.style.setProperty('--rot', `${s.rotate}deg`)
    el.setAttribute('aria-label', s.shape === 'logo' ? 'Vertex' : `${s.shape} shape`)
    if (s.shape === 'logo') {
      el.innerHTML = logoSvg(ctx.theme().accents.accents, { dot: 'var(--text)' })
      return
    }
    if (s.shape === 'pill') {
      el.replaceChildren(h('i.pill', { style: `background:${c2 ? `linear-gradient(135deg, ${c1}, ${c2})` : c1};${s.outline ? `background:none;border:3px solid ${c1}` : ''}` }))
      return
    }
    const paint = c2 ? `url(#${gid})` : c1
    const outline = s.outline || s.shape === 'ring'
    // CSS variables only work in style, not in SVG presentation attributes.
    const style = outline ? `style="fill:none;stroke:${paint};stroke-width:${s.shape === 'ring' ? 12 : 5};stroke-linejoin:round"` : `style="fill:${paint}"`
    const defs = c2 ? `<defs><linearGradient id="${gid}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" style="stop-color:${c1}"/><stop offset="1" style="stop-color:${c2}"/></linearGradient></defs>` : ''
    el.innerHTML = `<svg viewBox="0 0 100 100" aria-hidden="true">${defs}<g ${style}>${shapeMarkup(s.shape, s.seed)}</g></svg>`
  }
  draw()
  return { update: draw, theme: draw }
}
