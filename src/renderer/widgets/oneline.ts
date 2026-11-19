// One line a day: a sentence for today, and every past day underneath, newest first. Optionally
// shows what you wrote on this day a year ago.
import { h } from '../common/dom'
import type { WidgetContext, WidgetHandle } from './api'
import { dayKey } from './lib-time'
import { trimDays } from './dailyfocus'
import './styles/focus.css'

type S = { prompt: string; yearAgo: boolean }
type Data = { days: Record<string, string> }

const label = (k: string, withYear: boolean) => {
  const [y, m, d] = k.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: withYear ? 'numeric' : undefined })
}

/** The same calendar day a year earlier (29 Feb → 28 Feb). */
export function yearAgoKey(k: string): string {
  const [y, m, d] = k.split('-').map(Number)
  const last = new Date(y - 1, m, 0).getDate()
  return `${y - 1}-${String(m).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`
}

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.woneline')
  ctx.el.append(root)
  let d: Data = { days: {} }
  let today = dayKey()
  const s = () => ctx.settings as S
  const input = h('textarea.oline', { rows: '2', maxlength: '280', 'aria-label': 'Today’s line' }) as HTMLTextAreaElement
  const count = h('span.wk-sub.cnt')
  input.addEventListener('input', () => {
    const text = input.value.replace(/\n/g, ' ')
    if (text !== input.value) input.value = text
    if (text.trim()) d.days[today] = text.trim()
    else delete d.days[today]
    count.textContent = `${280 - text.length}`
    d = { days: trimDays(d.days, 3660) }
    ctx.data.set(d)
  })
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      input.blur()
      draw()
    }
  })
  input.addEventListener('blur', () => draw())

  const draw = () => {
    const now = new Date()
    input.placeholder = s().prompt
    input.disabled = ctx.private
    if (document.activeElement !== input) input.value = d.days[today] ?? ''
    count.textContent = `${280 - input.value.length}`
    const ago = s().yearAgo ? d.days[yearAgoKey(today)] : undefined
    const past = Object.keys(d.days)
      .filter((k) => k < today)
      .sort()
      .reverse()
    root.replaceChildren(
      h('div.otoday', h('div.wk-head', h('span.grow.wk-sub', label(today, false)), count), input),
      ago ? h('div.oago', h('span.wk-sub', 'A year ago'), h('div', ago)) : '',
      h(
        'div.wk-list.opast',
        ...(past.length ? past.slice(0, 400).map((k) => h('div.oentry', h('div.wk-sub', label(k, Number(k.slice(0, 4)) !== now.getFullYear())), h('div.ot', d.days[k]))) : [h('div.wk-sub.none', 'Past days show up here.')])
      )
    )
  }

  if (ctx.preview) {
    const y = (n: number) => dayKey(new Date(Date.now() - n * 86400_000))
    d = { days: { [y(1)]: 'Long walk by the river, first frost.', [y(2)]: 'Finally fixed the bike.', [y(3)]: 'Pancakes with Ana.' } }
    draw()
    return { update: draw }
  }
  if (ctx.private) {
    ctx.state.empty('Hidden in private windows')
    return {}
  }
  ctx.state.loading()
  void ctx.data.get<Data>().then((v) => {
    if (v?.days && typeof v.days === 'object') d = v
    ctx.state.ready()
    draw()
  }, () => ctx.state.error('Couldn’t load your days.'))
  ctx.data.watch<Data>((v) => {
    if (v?.days) {
      d = v
      draw()
    }
  })
  ctx.every(60_000, () => {
    const k = dayKey()
    if (k !== today) {
      today = k
      draw()
    }
  }, { align: 'minute' })
  return { update: draw }
}
