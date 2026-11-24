// Ask AI: type a question (or pick a quick prompt) and press Enter to open the AI panel with it in the
// box. Nothing is sent from here: the panel uses your key and its own privacy rules, and you send.
import { h } from '../common/dom'
import { icons } from '../common/icons'
import { vx } from '../common/vx'
import type { WidgetContext, WidgetHandle } from './api'
import './styles/custom.css'

type S = { placeholder: string; prompts: { text: string }[] }

export function mount(ctx: WidgetContext): WidgetHandle {
  const input = h('input.wk-input.askin', { 'aria-label': 'Question for the AI panel', maxlength: '2000', autocomplete: 'off' }) as HTMLInputElement
  const note = h('div.wk-sub.asknote', { 'aria-live': 'polite' })
  const chips = h('div.askchips')
  const form = h('form.askrow', h('span.ic', { html: icons.sparkle }), input, h('button.wk-icon', { type: 'submit', title: 'Open in the AI panel', 'aria-label': 'Open in the AI panel', html: icons.send }))
  ctx.el.append(h('div.wask', form, chips, note))
  const s = () => ctx.settings as S

  const go = async (text: string) => {
    const q = text.trim()
    if (!q || ctx.preview) return
    const r = await vx.invoke('ai.ask', q).catch(() => ({ ok: false, reason: 'Couldn’t open the AI panel' }))
    if (r.ok) {
      input.value = ''
      note.textContent = 'Opened in the AI panel. Press Send there.'
      setTimeout(() => (note.textContent = ''), 4000)
    } else note.textContent = r.reason ?? 'Couldn’t open the AI panel'
  }
  form.addEventListener('submit', (e) => {
    e.preventDefault()
    void go(input.value)
  })

  const draw = () => {
    input.placeholder = s().placeholder || 'Ask anything…'
    chips.replaceChildren(
      ...s()
        .prompts.filter((p) => p.text.trim())
        .map((p) =>
          h(
            'button.askchip',
            {
              type: 'button',
              // A prompt ending in a space or colon wants more words: put it in the box to finish.
              onclick: () => {
                if (/[\s:]$/.test(p.text)) {
                  input.value = p.text
                  input.focus()
                  input.setSelectionRange(p.text.length, p.text.length)
                } else void go(p.text)
              }
            },
            p.text.trim()
          )
        )
    )
  }
  draw()
  return { update: draw }
}
