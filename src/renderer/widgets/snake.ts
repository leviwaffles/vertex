// Snake: arrow keys or WASD while the widget has focus, Space to pause, swipe works too. Drawn on a
// canvas in your accents; the best score is saved. The game only runs while the widget is showing.
import { h } from '../common/dom'
import type { WidgetContext, WidgetHandle } from './api'
import { newSnake, step, turn, type Heading, type SnakeState } from './lib-snake'
import './styles/fun.css'

type S = { speed: 'slow' | 'normal' | 'fast'; walls: 'wrap' | 'solid' }
type Data = { best: number }

const KEYS: Record<string, Heading> = { arrowup: 'up', arrowdown: 'down', arrowleft: 'left', arrowright: 'right', w: 'up', s: 'down', a: 'left', d: 'right' }
const SPEED = { slow: 150, normal: 105, fast: 70 }

export function mount(ctx: WidgetContext): WidgetHandle {
  const canvas = h('canvas.sncanvas') as HTMLCanvasElement
  const g = canvas.getContext('2d')!
  const scoreEl = h('span.wk-num', '0')
  const bestEl = h('span.wk-num', '0')
  const msg = h('div.snmsg', { 'aria-live': 'polite' })
  const area = h('div.snarea', { tabindex: '0', role: 'application', 'aria-label': 'Snake. Arrow keys to steer, Space to pause.' }, canvas, msg)
  const root = h('div.wsnake', h('div.g2head', h('div.g2sc', h('span.wk-sub', 'Score'), scoreEl), h('div.g2sc', h('span.wk-sub', 'Best'), bestEl), h('span.grow'), h('button.wk-btn', { type: 'button', onclick: () => restart() }, 'New game')), area)
  ctx.el.append(root)
  const COLS = 20
  let rows = 20
  let st: SnakeState = newSnake(COLS, rows)
  let paused = true
  let started = false
  let best = 0
  let last = 0
  const s = () => ctx.settings as S

  const colors = () => {
    const cs = getComputedStyle(root)
    return { a1: cs.getPropertyValue('--accent-1').trim(), a2: cs.getPropertyValue('--accent-2').trim(), a3: cs.getPropertyValue('--accent-3').trim(), grid: cs.getPropertyValue('--hover').trim() }
  }

  const fit = () => {
    const r = area.getBoundingClientRect()
    const dpr = devicePixelRatio || 1
    canvas.width = Math.max(1, Math.round(r.width * dpr))
    canvas.height = Math.max(1, Math.round(r.height * dpr))
    const nextRows = Math.max(8, Math.round((COLS * r.height) / Math.max(1, r.width)))
    if (nextRows !== rows) {
      rows = nextRows
      if (paused && st.score === 0) st = newSnake(COLS, rows)
    }
  }

  const draw = () => {
    const c = colors()
    const cw = canvas.width / st.w
    const ch = canvas.height / st.h
    g.clearRect(0, 0, canvas.width, canvas.height)
    g.fillStyle = c.grid
    for (let y = 0; y < st.h; y++) for (let x = (y % 2); x < st.w; x += 2) g.fillRect(x * cw, y * ch, cw, ch)
    g.fillStyle = c.a3
    g.beginPath()
    g.arc((st.food[0] + 0.5) * cw, (st.food[1] + 0.5) * ch, Math.min(cw, ch) * 0.35, 0, Math.PI * 2)
    g.fill()
    st.body.forEach(([x, y], i) => {
      g.fillStyle = i === 0 ? c.a1 : c.a2
      const p = Math.min(cw, ch) * 0.1
      g.beginPath()
      g.roundRect(x * cw + p, y * ch + p, cw - 2 * p, ch - 2 * p, Math.min(cw, ch) * 0.25)
      g.fill()
    })
    scoreEl.textContent = String(st.score)
    bestEl.textContent = String(best)
    msg.textContent = st.over ? `Game over: ${st.score}. Press Space for a new game.` : paused ? (started ? 'Paused. Space to go on.' : 'Click here, then press an arrow key.') : ''
    root.classList.toggle('paused', paused || st.over)
  }

  const restart = () => {
    st = newSnake(COLS, rows)
    paused = false
    started = true
    area.focus()
    draw()
  }

  ctx.frame((t) => {
    if (paused || st.over) return
    if (t - last < SPEED[s().speed]) return
    last = t
    st = step(st, s().walls)
    if (st.score > best) {
      best = st.score
      if (!ctx.preview) ctx.data.set({ best } satisfies Data)
    }
    draw()
  })

  area.addEventListener('keydown', (e) => {
    if (e.key === ' ') {
      e.preventDefault()
      if (st.over) restart()
      else {
        paused = !paused
        draw()
      }
      return
    }
    const d = KEYS[e.key.toLowerCase()]
    if (!d) return
    e.preventDefault()
    if (st.over) return
    st = turn(st, d)
    started = true
    if (paused) paused = false
  })
  let sw: { x: number; y: number } | null = null
  area.addEventListener('pointerdown', (e) => ((sw = { x: e.clientX, y: e.clientY }), area.focus()))
  area.addEventListener('pointerup', (e) => {
    if (!sw) return
    const dx = e.clientX - sw.x
    const dy = e.clientY - sw.y
    sw = null
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 20) return
    st = turn(st, Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up')
    paused = false
  })
  area.addEventListener('blur', () => {
    if (!st.over && !paused) {
      paused = true
      draw()
    }
  })

  requestAnimationFrame(() => (fit(), draw()))
  if (!ctx.preview) void ctx.data.get<Data>().then((v) => ((best = v?.best ?? 0), draw()))
  return { resize: () => (fit(), draw()), theme: draw, hide: () => ((paused = true), draw()) }
}
