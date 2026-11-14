// Greeting: your own text (with {name}), optionally after "Good morning / afternoon / evening".
import { h } from '../common/dom'
import type { WidgetContext, WidgetHandle } from './api'
import { CH_GLOBALS } from './channels'

type S = { text: string; byTime: boolean }

export function greetingText(s: S, name: string, hour: number): string {
  const text = s.text.replace(/\{name\}/g, name).trim()
  if (!s.byTime) return text
  const part = hour < 5 ? 'Good night' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  // "Hello" on its own adds nothing after "Good morning", so it's dropped (as the old greeting did).
  return text && text !== 'Hello' ? `${part}, ${text}` : part
}

export function mount(ctx: WidgetContext): WidgetHandle {
  const el = h('div.greeting')
  ctx.el.append(el)
  const draw = (now = new Date()) => {
    el.textContent = greetingText(ctx.settings as S, ctx.globals().name, now.getHours())
  }
  ctx.every(60_000, draw, { align: 'minute', immediate: true })
  ctx.bus.on(CH_GLOBALS, () => draw())
  return { update: () => draw() }
}
