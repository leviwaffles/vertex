// 2048: arrow keys or WASD (while the widget has focus) or swipe. Tiles are tinted from your accents;
// the game and your best score are saved, so a new tab picks up where you left off.
import { h } from '../common/dom'
import type { WidgetContext, WidgetHandle } from './api'
import { addTile, canMove, emptyGrid, maxTile, move, type Dir, type Grid } from './lib-2048'
import './styles/fun.css'

type Data = { grid: Grid; score: number; best: number; won: boolean }

const KEYS: Record<string, Dir> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', a: 'left', d: 'right', w: 'up', s: 'down' }

const newGame = (best = 0): Data => ({ grid: addTile(addTile(emptyGrid())), score: 0, best, won: false })

export function mount(ctx: WidgetContext): WidgetHandle {
  const board = h('div.g2board', { tabindex: '0', role: 'application', 'aria-label': '2048 board. Use the arrow keys.' })
  const scoreEl = h('span.wk-num')
  const bestEl = h('span.wk-num')
  const msg = h('div.g2msg', { 'aria-live': 'polite' })
  const root = h('div.w2048', h('div.g2head', h('div.g2sc', h('span.wk-sub', 'Score'), scoreEl), h('div.g2sc', h('span.wk-sub', 'Best'), bestEl), h('span.grow'), h('button.wk-btn', { type: 'button', onclick: () => ((d = newGame(d.best)), save(), draw()) }, 'New game')), board, msg)
  ctx.el.append(root)
  let d: Data = newGame()
  const save = () => !ctx.preview && ctx.data.set(d)

  const tone = (v: number) => {
    // 2 → faint, 2048 → full strength, cycling the three accents by doubling.
    const step = Math.log2(v)
    const accent = ((Math.floor((step - 1) / 4) % 3) + 1) as 1 | 2 | 3
    const strength = 18 + ((step - 1) % 4) * 22
    // Strong tiles take the accent's own text color (white on dark accents); faint ones the page text.
    return `background:color-mix(in srgb, var(--accent-${accent}) ${strength}%, var(--surface));color:${strength >= 62 ? `var(--on-accent-${accent})` : 'var(--text)'}`
  }

  const draw = () => {
    scoreEl.textContent = String(d.score)
    bestEl.textContent = String(d.best)
    board.replaceChildren(...d.grid.flat().map((v) => h(`div.g2c${v ? '.on' : ''}${v >= 1024 ? '.big' : ''}`, { style: v ? tone(v) : '' }, v ? String(v) : '')))
    const over = !canMove(d.grid)
    msg.textContent = over ? `Game over: ${d.score} points.` : d.won && maxTile(d.grid) === 2048 && d.score ? 'You made 2048! Keep going?' : ''
    root.classList.toggle('over', over)
  }

  const play = (dir: Dir) => {
    const r = move(d.grid, dir)
    if (!r.moved) return
    const grid = addTile(r.grid)
    const score = d.score + r.score
    d = { grid, score, best: Math.max(d.best, score), won: d.won || maxTile(grid) >= 2048 }
    save()
    draw()
  }

  board.addEventListener('keydown', (e) => {
    const dir = KEYS[e.key] ?? KEYS[e.key.toLowerCase()]
    if (!dir) return
    e.preventDefault()
    play(dir)
  })
  // Swipe (pointer drag) on the board.
  let start: { x: number; y: number } | null = null
  board.addEventListener('pointerdown', (e) => {
    start = { x: e.clientX, y: e.clientY }
    board.focus()
  })
  board.addEventListener('pointerup', (e) => {
    if (!start) return
    const dx = e.clientX - start.x
    const dy = e.clientY - start.y
    start = null
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return
    play(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up')
  })

  draw()
  if (!ctx.preview && !ctx.private)
    void ctx.data.get<Data>().then((v) => {
      if (v && Array.isArray(v.grid) && v.grid.length === 4) {
        d = v
        draw()
      }
    })
  return {}
}
