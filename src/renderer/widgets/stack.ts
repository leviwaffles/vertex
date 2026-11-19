// Stack: several widgets in one spot. Switch with tabs or dots, a swipe (drag or a sideways scroll),
// or the arrow keys; it can also move on by itself. Only the widget showing runs; the others pause.
import { h } from '../common/dom'
import type { MemberInfo, WidgetContext, WidgetHandle } from './api'
import './styles/blocks.css'

type S = { switcher: 'tabs' | 'dots'; rotate: '0' | '15' | '60' | '300'; remember: boolean }
type Data = { active?: string }

export function mount(ctx: WidgetContext): WidgetHandle {
  const nav = h('div.snav', { role: 'tablist' })
  const deck = h('div.sdeck')
  const root = h('div.wstack', nav, deck)
  ctx.el.append(root)
  let active = ''
  let list: MemberInfo[] = []
  let paused = false
  const s = () => ctx.settings as S

  const go = (id: string, save = true) => {
    if (!list.some((m) => m.id === id)) id = list[0]?.id ?? ''
    active = id
    for (const m of list) {
      const on = m.id === id
      m.el.hidden = !on
      ctx.members!.show(m.id, on)
    }
    nav.querySelectorAll<HTMLElement>('[role=tab]').forEach((t) => {
      const on = t.dataset.id === id
      t.classList.toggle('on', on)
      t.setAttribute('aria-selected', String(on))
      t.tabIndex = on ? 0 : -1
    })
    if (save && s().remember && !ctx.preview) ctx.data.set({ active: id } satisfies Data)
  }
  const step = (delta: number) => {
    if (list.length < 2) return
    const i = list.findIndex((m) => m.id === active)
    go(list[(i + delta + list.length) % list.length].id)
  }

  const draw = () => {
    list = ctx.members?.list() ?? []
    root.className = `wstack ${s().switcher}`
    if (ctx.preview) {
      nav.replaceChildren(...['Clock', 'Weather', 'Notes'].map((n, i) => h(`button.stab${i ? '' : '.on'}`, { type: 'button', role: 'tab' }, n)))
      deck.replaceChildren(h('div.gsample', h('b', '9:41'), h('span.wk-sub', 'Clock')))
      return
    }
    if (!list.length) {
      nav.replaceChildren()
      deck.replaceChildren()
      ctx.state.empty('Empty stack. Put widgets in from its settings, or select widgets while editing and choose Stack.')
      return
    }
    ctx.state.ready()
    nav.replaceChildren(
      ...list.map((m, i) =>
        h(
          `button.${s().switcher === 'dots' ? 'sdot' : 'stab'}`,
          { type: 'button', role: 'tab', title: m.name, 'aria-label': `${m.name} (${i + 1} of ${list.length})`, dataset: { id: m.id }, onclick: () => go(m.id) },
          s().switcher === 'dots' ? '' : m.name
        )
      )
    )
    deck.replaceChildren(...list.map((m) => m.el))
    go(active || list[0].id, false)
  }

  nav.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
    e.preventDefault()
    step(e.key === 'ArrowRight' ? 1 : -1)
    ;(nav.querySelector('[role=tab].on') as HTMLElement | null)?.focus()
  })
  // Swipe: a sideways drag on the switcher, or a sideways scroll anywhere on the stack.
  let sx: number | null = null
  nav.addEventListener('pointerdown', (e) => (sx = e.clientX))
  nav.addEventListener('pointerup', (e) => {
    if (sx !== null && Math.abs(e.clientX - sx) > 40) step(e.clientX < sx ? 1 : -1)
    sx = null
  })
  let wheelAt = 0
  root.addEventListener(
    'wheel',
    (e) => {
      if (Math.abs(e.deltaX) < 20 || Math.abs(e.deltaX) < Math.abs(e.deltaY) * 1.5) return
      const now = Date.now()
      if (now - wheelAt < 500) return
      wheelAt = now
      step(e.deltaX > 0 ? 1 : -1)
    },
    { passive: true }
  )
  root.addEventListener('pointerenter', () => (paused = true))
  root.addEventListener('pointerleave', () => (paused = false))

  let stop = () => {}
  const timer = () => {
    stop()
    const sec = Number(s().rotate)
    stop = sec ? ctx.every(sec * 1000, () => !paused && step(1)) : () => {}
  }

  ctx.members?.onChange(draw)
  if (ctx.preview) draw()
  else
    void ctx.data.get<Data>().then(
      (d) => {
        if (s().remember && d?.active) active = d.active
        draw()
      },
      () => draw()
    )
  timer()
  return {
    update: () => {
      draw()
      timer()
    }
  }
}
