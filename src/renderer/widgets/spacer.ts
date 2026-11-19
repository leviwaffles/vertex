// Spacer: empty space that keeps other widgets apart (with "push" layout it holds its spot). Drawn
// only in edit mode, as a hatched box, so you can find and move it.
import { h } from '../common/dom'
import type { WidgetContext, WidgetHandle } from './api'
import './styles/blocks.css'

export function mount(ctx: WidgetContext): WidgetHandle {
  ctx.el.append(h('div.wspacer', { 'aria-hidden': 'true' }, h('span', 'Spacer')))
  return {}
}
