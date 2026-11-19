// Divider: a line, dashes, dots or a fading rule, across or down (or whichever fits the widget's
// shape), with an optional label in the middle.
import { h } from '../common/dom'
import type { WidgetContext, WidgetHandle } from './api'
import './styles/blocks.css'

type S = { direction: 'auto' | 'h' | 'v'; line: 'solid' | 'dashed' | 'dotted' | 'dots' | 'fade'; thickness: number; color: 'accent' | 'border' | 'text'; label: string }

export function mount(ctx: WidgetContext): WidgetHandle {
  const el = h('div.wdiv', { role: 'separator' })
  ctx.el.append(el)
  let box = { width: 1, height: 0 }
  const draw = () => {
    const s = ctx.settings as S
    const dir = s.direction === 'auto' ? (box.height > box.width ? 'v' : 'h') : s.direction
    const color = s.color === 'accent' ? 'var(--w-accent)' : s.color === 'border' ? 'var(--border)' : 'var(--text)'
    el.className = `wdiv ${dir} ${s.line}`
    el.setAttribute('aria-orientation', dir === 'v' ? 'vertical' : 'horizontal')
    el.style.setProperty('--dc', color)
    el.style.setProperty('--dt', `${s.thickness}px`)
    el.replaceChildren(h('i.dl'), s.label && dir === 'h' ? h('span.dlab', s.label) : '', s.label && dir === 'h' ? h('i.dl') : '')
  }
  draw()
  return {
    update: draw,
    resize: (_s, b) => {
      const was = box.height > box.width
      box = b
      if (was !== b.height > b.width) draw()
    }
  }
}
