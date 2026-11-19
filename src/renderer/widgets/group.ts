// Group: several widgets on one shared card, side by side, top to bottom or in a grid. Each member is
// a whole widget with its own settings and data; the group only places them.
import { h } from '../common/dom'
import type { WidgetContext, WidgetHandle } from './api'
import './styles/blocks.css'

type S = { direction: 'auto' | 'row' | 'column' | 'grid'; gap: number; lines: boolean }

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wgroup')
  ctx.el.append(root)
  let box = { width: 1, height: 1 }
  const s = () => ctx.settings as S
  const dir = () => {
    const v = s().direction
    if (v !== 'auto') return v
    const n = ctx.members?.list().length ?? 0
    if (n >= 4 && box.width > 360 && box.height > 220) return 'grid'
    return box.width >= box.height * 1.2 ? 'row' : 'column'
  }

  const draw = () => {
    const list = ctx.members?.list() ?? []
    root.className = `wgroup ${dir()}${s().lines ? ' lines' : ''}`
    root.style.setProperty('--gap', `${s().gap}px`)
    if (ctx.preview) {
      root.replaceChildren(h('div.gsample', h('b', '9:41'), h('span.wk-sub', 'Clock')), h('div.gsample', h('b', '18°'), h('span.wk-sub', 'Weather')))
      return
    }
    if (!list.length) {
      root.replaceChildren()
      ctx.state.empty('Empty group. Put widgets in from its settings, or select widgets while editing and choose Group.')
      return
    }
    ctx.state.ready()
    root.replaceChildren(...list.map((m) => m.el))
    for (const m of list) ctx.members!.show(m.id, true)
  }
  ctx.members?.onChange(draw)
  draw()
  return {
    update: draw,
    resize: (_s, b) => {
      const before = dir()
      box = b
      if (dir() !== before) draw()
    }
  }
}
