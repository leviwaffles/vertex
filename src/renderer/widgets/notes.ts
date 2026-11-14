// Notes: a plain text scratchpad. Each Notes widget keeps its own text in its own data file.
import { h } from '../common/dom'
import type { WidgetContext, WidgetHandle } from './api'

type S = { placeholder: string }
type D = { text: string }

export function mount(ctx: WidgetContext): WidgetHandle {
  const ta = h('textarea.notes', { spellcheck: 'true', 'aria-label': 'Notes' }) as HTMLTextAreaElement
  ctx.el.append(ta)
  const draw = () => {
    ta.placeholder = (ctx.settings as S).placeholder || 'Quick notes…'
  }
  draw()
  if (ctx.private) {
    ta.placeholder = 'Notes are hidden in private windows'
    ta.disabled = true
    return { update: () => undefined }
  }
  ctx.state.loading()
  ta.disabled = true
  void ctx.data.get<D>().then(
    (d) => {
      ta.value = d?.text ?? ''
      ta.disabled = false
      ctx.state.ready()
    },
    () => ctx.state.error('Couldn’t load your notes.', () => location.reload())
  )
  ta.addEventListener('input', () => ctx.data.set({ text: ta.value } satisfies D))
  return { update: draw }
}
