// Word of the day from the built-in list (works offline); the same word in every tab all day.
import { h } from '../common/dom'
import type { WidgetContext, WidgetHandle } from './api'
import { wordFor } from './lib-words'
import { dayKey } from './lib-time'
import './styles/info.css'

type S = { example: boolean }

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wword')
  ctx.el.append(root)
  let shown = ''
  const draw = (now = new Date()) => {
    const w = wordFor(now)
    shown = dayKey(now)
    root.replaceChildren(
      h('div.wwhead', h('span.wwrd', w.word), h('span.wk-sub.wpos', w.pos)),
      h('div.wmean', w.meaning),
      (ctx.settings as S).example ? h('div.wex.wk-sub', `“${w.example}”`) : ''
    )
  }
  draw()
  ctx.every(60_000, (now) => dayKey(now) !== shown && draw(now), { align: 'minute' })
  return { update: () => draw() }
}
