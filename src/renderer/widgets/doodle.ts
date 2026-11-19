// Doodle pad: freehand drawing with pens in the text color and your three accents, an eraser, undo
// and clear. Strokes are saved as points (not an image), so they redraw sharp at any zoom and follow
// theme and accent changes. Making the widget smaller crops the drawing; nothing is lost.
import { h } from '../common/dom'
import { icons } from '../common/icons'
import type { WidgetContext, WidgetHandle } from './api'
import { confirmAsk } from './lib-form'
import './styles/focus.css'

type S = { paper: 'plain' | 'dots' | 'grid' | 'none'; width: number }
/** c: 0 = text color, 1–3 = accents. p: x,y pairs in CSS px from the top-left corner. */
interface Stroke {
  c: 0 | 1 | 2 | 3
  w: number
  p: number[]
}
type Data = { strokes: Stroke[] }

const MAX_POINTS = 150_000

/** Drop points closer than `min` px to the last kept one (keeps files small, lines smooth). */
export function simplify(p: number[], min = 1.5): number[] {
  if (p.length <= 4) return p
  const out = [p[0], p[1]]
  for (let i = 2; i < p.length; i += 2) {
    const dx = p[i] - out[out.length - 2]
    const dy = p[i + 1] - out[out.length - 1]
    if (dx * dx + dy * dy >= min * min || i === p.length - 2) out.push(p[i], p[i + 1])
  }
  return out
}

/** Does a stroke pass within r px of (x, y)? (for the eraser) */
export function hits(s: Stroke, x: number, y: number, r: number): boolean {
  const rr = (r + s.w / 2) ** 2
  for (let i = 0; i < s.p.length; i += 2) if ((s.p[i] - x) ** 2 + (s.p[i + 1] - y) ** 2 <= rr) return true
  return false
}

export function mount(ctx: WidgetContext): WidgetHandle {
  const canvas = h('canvas.dcanvas', { 'aria-label': 'Drawing area', role: 'img' }) as HTMLCanvasElement
  const g = canvas.getContext('2d')!
  let d: Data = { strokes: [] }
  let pen: Stroke['c'] = 1
  let erasing = false
  let live: Stroke | null = null
  let undo: Stroke[][] = []
  const s = () => ctx.settings as S
  const bar = h('div.dbar')
  const root = h('div.wdoodle', canvas, bar)
  ctx.el.append(root)

  const colors = (): string[] => {
    const cs = getComputedStyle(root)
    return [cs.getPropertyValue('--text').trim() || '#222', ...[1, 2, 3].map((i) => cs.getPropertyValue(`--accent-${i}`).trim() || '#888')]
  }

  const size = () => {
    const r = canvas.getBoundingClientRect()
    const dpr = window.devicePixelRatio || 1
    const w = Math.max(1, Math.round(r.width * dpr))
    const hh = Math.max(1, Math.round(r.height * dpr))
    if (canvas.width !== w || canvas.height !== hh) {
      canvas.width = w
      canvas.height = hh
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
  }

  const stroke = (st: Stroke, col: string[]) => {
    const p = st.p
    g.strokeStyle = col[st.c] ?? col[0]
    g.fillStyle = g.strokeStyle
    g.lineWidth = st.w
    g.lineCap = 'round'
    g.lineJoin = 'round'
    if (p.length === 2) {
      g.beginPath()
      g.arc(p[0], p[1], st.w / 2, 0, Math.PI * 2)
      g.fill()
      return
    }
    g.beginPath()
    g.moveTo(p[0], p[1])
    // Smooth through the midpoints.
    for (let i = 2; i < p.length - 2; i += 2) g.quadraticCurveTo(p[i], p[i + 1], (p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2)
    g.lineTo(p[p.length - 2], p[p.length - 1])
    g.stroke()
  }

  const redraw = () => {
    size()
    const r = canvas.getBoundingClientRect()
    g.clearRect(0, 0, r.width, r.height)
    const col = colors()
    for (const st of d.strokes) stroke(st, col)
    if (live) stroke(live, col)
  }

  const save = () => {
    ctx.data.set(d)
    drawBar()
  }

  const point = (e: PointerEvent): [number, number] => {
    const r = canvas.getBoundingClientRect()
    return [Math.round((e.clientX - r.left) * 10) / 10, Math.round((e.clientY - r.top) * 10) / 10]
  }

  const eraseAt = (x: number, y: number) => {
    const keep = d.strokes.filter((st) => !hits(st, x, y, 6))
    if (keep.length !== d.strokes.length) {
      d = { strokes: keep }
      redraw()
    }
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || ctx.private) return
    e.preventDefault()
    canvas.setPointerCapture(e.pointerId)
    undo = [...undo.slice(-30), d.strokes]
    const [x, y] = point(e)
    if (erasing) return eraseAt(x, y)
    live = { c: pen, w: s().width, p: [x, y] }
    redraw()
  })
  canvas.addEventListener('pointermove', (e) => {
    if (!canvas.hasPointerCapture(e.pointerId)) return
    const evs = e.getCoalescedEvents?.() ?? [e]
    for (const ev of evs) {
      const [x, y] = point(ev)
      if (erasing) eraseAt(x, y)
      else if (live) live.p.push(x, y)
    }
    if (live) redraw()
  })
  const end = (e: PointerEvent) => {
    if (!canvas.hasPointerCapture(e.pointerId)) return
    canvas.releasePointerCapture(e.pointerId)
    if (live) {
      const total = d.strokes.reduce((n, st) => n + st.p.length, 0)
      if (total + live.p.length <= MAX_POINTS * 2) d = { strokes: [...d.strokes, { ...live, p: simplify(live.p) }] }
      live = null
      redraw()
    }
    save()
  }
  canvas.addEventListener('pointerup', end)
  canvas.addEventListener('pointercancel', end)

  const drawBar = () => {
    const swatch = (c: Stroke['c'], label: string) =>
      h(`button.dsw${!erasing && pen === c ? '.on' : ''}`, { type: 'button', title: label, 'aria-label': label, 'aria-pressed': String(!erasing && pen === c), style: `--sw:${c ? `var(--accent-${c})` : 'var(--text)'}`, onclick: () => ((pen = c), (erasing = false), drawBar()) })
    bar.replaceChildren(
      swatch(0, 'Ink'),
      swatch(1, 'Accent 1'),
      swatch(2, 'Accent 2'),
      swatch(3, 'Accent 3'),
      h(`button.wk-icon${erasing ? '.on' : ''}`, { type: 'button', title: 'Eraser (removes whole lines)', 'aria-label': 'Eraser', 'aria-pressed': String(erasing), html: icons.close, onclick: () => ((erasing = !erasing), drawBar()) }),
      h('button.wk-icon', { type: 'button', title: 'Undo', 'aria-label': 'Undo', html: icons.undo, disabled: !undo.length, onclick: () => ((d = { strokes: undo.pop() ?? [] }), redraw(), save()) }),
      h('button.wk-icon', {
        type: 'button',
        title: 'Clear',
        'aria-label': 'Clear the drawing',
        html: icons.trash,
        disabled: !d.strokes.length,
        onclick: async () => {
          if (!(await confirmAsk('Clear the drawing?', 'Clear'))) return
          undo = [...undo.slice(-30), d.strokes]
          d = { strokes: [] }
          redraw()
          save()
        }
      })
    )
    root.classList.toggle('erasing', erasing)
  }

  const paper = () => (root.className = `wdoodle paper-${s().paper}${erasing ? ' erasing' : ''}`)
  paper()
  drawBar()

  if (ctx.preview) {
    const wave = (y0: number, amp: number) => Array.from({ length: 40 }, (_, i) => [10 + i * 6, y0 + Math.sin(i / 4) * amp]).flat()
    d = { strokes: [{ c: 1, w: 4, p: wave(40, 14) }, { c: 2, w: 3, p: wave(80, 10) }, { c: 3, w: 6, p: [60, 120] }] }
    requestAnimationFrame(redraw)
    return { update: () => (paper(), redraw()), resize: redraw, theme: redraw }
  }
  if (ctx.private) {
    ctx.state.empty('Hidden in private windows')
    return {}
  }
  ctx.state.loading()
  void ctx.data.get<Data>().then((v) => {
    if (v && Array.isArray(v.strokes)) d = v
    ctx.state.ready()
    drawBar()
    requestAnimationFrame(redraw)
  }, () => ctx.state.error('Couldn’t load your drawing.'))
  ctx.data.watch<Data>((v) => {
    if (v && Array.isArray(v.strokes) && !live) {
      d = v
      redraw()
      drawBar()
    }
  })
  return { update: () => (paper(), redraw()), resize: () => redraw(), theme: () => redraw(), show: () => redraw() }
}
