// Sticky note: one note on a square of paper tinted with an accent. Saved as you type.
import { h } from '../common/dom'
import type { WidgetContext, WidgetHandle } from './api'
import './styles/focus.css'

type S = { tint: 'inherit' | 1 | 2 | 3; size: 's' | 'm' | 'l'; tilt: boolean }
type D = { text: string }

export function mount(ctx: WidgetContext): WidgetHandle {
  const ta = h('textarea.stx', { spellcheck: 'true', 'aria-label': 'Sticky note', placeholder: 'Write something…', maxlength: '4000' }) as HTMLTextAreaElement
  const paper = h('div.wsticky', ta)
  ctx.el.append(paper)
  const draw = () => {
    const s = ctx.settings as S
    const accent = s.tint === 'inherit' ? 'var(--w-accent)' : `var(--accent-${s.tint})`
    paper.style.setProperty('--tint', accent)
    paper.className = `wsticky size-${s.size}${s.tilt ? ' tilt' : ''}`
  }
  draw()
  if (ctx.preview) {
    ta.value = 'Call the dentist\nbefore Friday'
    return { update: draw }
  }
  if (ctx.private) {
    ta.placeholder = 'Hidden in private windows'
    ta.disabled = true
    return { update: draw }
  }
  ctx.state.loading()
  ta.disabled = true
  void ctx.data.get<D>().then(
    (v) => {
      ta.value = typeof v?.text === 'string' ? v.text : ''
      ta.disabled = false
      ctx.state.ready()
    },
    () => ctx.state.error('Couldn’t load this note.')
  )
  ctx.data.watch<D>((v) => {
    if (document.activeElement !== ta && typeof v?.text === 'string') ta.value = v.text
  })
  ta.addEventListener('input', () => ctx.data.set({ text: ta.value } satisfies D))
  return { update: draw }
}
