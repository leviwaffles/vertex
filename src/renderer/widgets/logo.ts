// The Vertex mark in your accent colors.
import { h } from '../common/dom'
import { logoSvg } from '@shared/logo'
import type { WidgetContext, WidgetHandle } from './api'

type S = { size: number }

export function mount(ctx: WidgetContext): WidgetHandle {
  const el = h('div.logo-w', { role: 'img', 'aria-label': 'Vertex' })
  ctx.el.append(el)
  const draw = () => {
    const size = (ctx.settings as S).size
    el.innerHTML = logoSvg(ctx.theme().accents.accents, { size, dot: 'var(--text)' })
    el.style.setProperty('--logo-size', `${size}px`)
  }
  draw()
  return { update: draw, theme: draw }
}
