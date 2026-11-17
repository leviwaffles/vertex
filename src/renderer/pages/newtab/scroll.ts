// What sits around a scrolling board: the board switcher dots (fixed at the bottom), Alt+1–9, a
// back-to-top button, soft fades at the top and bottom edges, a thin accent scrollbar that hides when
// idle, and remembering the scroll position per board (when the board asks for it).
import { h } from '../../common/dom'
import { icons } from '../../common/icons'
import type { Board } from '@shared/widgets/model'
import type { Runtime } from './runtime/runtime'

const SCROLL_KEY = 'vx-board-scroll'

const reduceMotion = () => getComputedStyle(document.documentElement).getPropertyValue('--dur').trim() === '0ms'

function savedScroll(): Record<string, number> {
  try {
    const v = JSON.parse(localStorage.getItem(SCROLL_KEY) ?? '{}')
    return v && typeof v === 'object' ? v : {}
  } catch {
    return {}
  }
}

export class BoardChrome {
  private dots = h('nav.board-dots', { 'aria-label': 'Boards' })
  private toTop = h('button.to-top', { type: 'button', title: 'Back to top', 'aria-label': 'Back to top', html: icons.chevronUp, hidden: true })
  private fadeTop = h('div.edge-fade.top', { 'aria-hidden': 'true' })
  private fadeBottom = h('div.edge-fade.bottom', { 'aria-hidden': 'true' })
  private idle: ReturnType<typeof setTimeout> | undefined
  private saveTimer: ReturnType<typeof setTimeout> | undefined
  /** Parallax and scroll-with-content backgrounds follow the scroll position. */
  readonly onScroll = new Set<() => void>()

  constructor(private rt: Runtime) {
    document.body.append(this.fadeTop, this.fadeBottom, this.toTop, this.dots)
    this.toTop.addEventListener('click', () => window.scrollTo({ top: 0, behavior: reduceMotion() ? 'auto' : 'smooth' }))
    addEventListener('scroll', () => this.scrolled(), { passive: true })
    addEventListener('resize', () => this.update())
    // The scrollbar shows while scrolling, or when the pointer is near the right edge.
    addEventListener(
      'pointermove',
      (e) => {
        if (e.clientX > innerWidth - 18) this.wake()
      },
      { passive: true }
    )
    document.addEventListener('keydown', (e) => this.key(e))
    rt.onLayout.add(() => this.update())
    rt.onBoard.add((b) => this.boardShown(b))
  }

  private key(e: KeyboardEvent): void {
    // Alt+1–9 switches boards (Ctrl+Alt+1–9 stays with workspaces).
    if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
    const m = /^Digit([1-9])$/.exec(e.code)
    if (!m) return
    const b = this.rt.boards()[Number(m[1]) - 1]
    if (!b) return
    e.preventDefault()
    this.rt.switchTo(b.id)
  }

  private wake(): void {
    document.documentElement.classList.add('scrolling')
    clearTimeout(this.idle)
    this.idle = setTimeout(() => document.documentElement.classList.remove('scrolling'), 1100)
  }

  private scrolled(): void {
    this.wake()
    this.update()
    for (const fn of this.onScroll) fn()
    const b = this.rt.board
    if (b?.rememberScroll && !this.rt.isPrivate) {
      clearTimeout(this.saveTimer)
      this.saveTimer = setTimeout(() => {
        try {
          localStorage.setItem(SCROLL_KEY, JSON.stringify({ ...savedScroll(), [b.id]: Math.round(scrollY) }))
        } catch {
          /* storage unavailable */
        }
      }, 300)
    }
  }

  /** A board was shown: open at the top, or where you left it if the board remembers. */
  private boardShown(b: Board): void {
    this.drawDots()
    // Only a different board resets the scroll (not a change to this board's options).
    if (b.id === this.shownId) return
    this.shownId = b.id
    const y = b.rememberScroll ? (savedScroll()[b.id] ?? 0) : 0
    requestAnimationFrame(() => window.scrollTo({ top: y, behavior: 'auto' }))
  }

  drawDots(): void {
    const list = this.rt.boards()
    this.dotsKey = `${this.rt.board.id}|${list.map((b) => `${b.id}:${b.name}`).join(',')}`
    this.dots.hidden = list.length < 2
    this.dots.replaceChildren(
      ...list.map((b, i) =>
        h(`button.dot${b.id === this.rt.board.id ? '.on' : ''}`, {
          type: 'button',
          title: `${b.name}${i < 9 ? ` (Alt+${i + 1})` : ''}`,
          'aria-label': `${b.name}${i < 9 ? `, Alt+${i + 1}` : ''}`,
          'aria-current': b.id === this.rt.board.id ? 'true' : undefined,
          onclick: () => this.rt.switchTo(b.id)
        })
      )
    )
  }

  update(): void {
    if (!this.rt.board) return
    const max = document.documentElement.scrollHeight - innerHeight
    const scrollable = max > 2
    document.documentElement.classList.toggle('board-scrollable', scrollable)
    document.documentElement.classList.toggle('board-scrolled', scrollY > 4)
    this.fadeTop.classList.toggle('on', scrollable && scrollY > 4)
    this.fadeBottom.classList.toggle('on', scrollable && scrollY < max - 4)
    this.toTop.hidden = !(scrollY > innerHeight * 0.6)
    const key = `${this.rt.board.id}|${this.rt.boards().map((b) => `${b.id}:${b.name}`).join(',')}`
    if (key !== this.dotsKey) this.drawDots()
  }

  private dotsKey = ''
  private shownId = ''
}
