// Daily focus: one line for today's main thing. Each day starts empty; past days are kept (with
// whether they got done) and listed underneath when there's room.
import { h } from '../common/dom'
import { icons } from '../common/icons'
import type { WidgetContext, WidgetHandle } from './api'
import { dayKey } from './lib-time'
import './styles/focus.css'

type S = { question: string; history: boolean }
interface Day {
  text: string
  done?: boolean
}
type Data = { days: Record<string, Day> }

const MAX_DAYS = 400

/** Keep the newest days only. */
export function trimDays<T>(days: Record<string, T>, max = MAX_DAYS): Record<string, T> {
  const keys = Object.keys(days).sort().reverse().slice(0, max)
  return Object.fromEntries(keys.map((k) => [k, days[k]]))
}

const dayName = (k: string) => {
  const [y, m, d] = k.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
}

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wfocus')
  ctx.el.append(root)
  let d: Data = { days: {} }
  let today = dayKey()
  let editing = false
  const s = () => ctx.settings as S
  const save = () => {
    d = { days: trimDays(d.days) }
    ctx.data.set(d)
    draw()
  }

  const draw = () => {
    const t = d.days[today]
    let main: HTMLElement
    if (!t?.text || editing) {
      const input = h('input.fline', { placeholder: 'Type it and press Enter', 'aria-label': s().question, maxlength: '200', value: t?.text ?? '', disabled: ctx.private }) as HTMLInputElement
      const commit = () => {
        const text = input.value.trim()
        editing = false
        if (text) d.days[today] = { text, done: t?.done && text === t.text ? true : undefined }
        else delete d.days[today]
        save()
      }
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') commit()
        if (e.key === 'Escape') {
          editing = false
          draw()
        }
      })
      input.addEventListener('blur', () => editing && commit())
      main = h('div.fask', h('div.q', s().question), input)
      if (editing) requestAnimationFrame(() => input.focus())
    } else {
      main = h(
        `div.fset${t.done ? '.done' : ''}`,
        h('div.wk-sub', 'Today'),
        h(
          'div.frow',
          h('button.ftext', { type: 'button', title: 'Change it', onclick: () => ((editing = true), draw()) }, t.text),
          h(`button.wk-icon.fdone${t.done ? '.on' : ''}`, {
            type: 'button',
            title: t.done ? 'Not done after all' : 'Done!',
            'aria-pressed': String(!!t.done),
            html: icons.check,
            onclick: () => {
              d.days[today] = { ...t, done: !t.done || undefined }
              save()
            }
          })
        ),
        t.done ? h('div.wk-sub.nice', 'Done. Nice work.') : null
      )
    }
    const past = Object.keys(d.days)
      .filter((k) => k < today)
      .sort()
      .reverse()
      .slice(0, 60)
    const hist =
      s().history && past.length
        ? h(
            'div.fhist',
            h('div.wk-sub', 'Past days'),
            h('div.wk-list', ...past.map((k) => h(`div.wk-row.fpast${d.days[k].done ? '.done' : ''}`, h('span.s', dayName(k)), h('span.t', d.days[k].text), d.days[k].done ? h('span.ok', { html: icons.check }) : null)))
          )
        : null
    root.replaceChildren(main, hist ?? '')
  }

  if (ctx.preview) {
    const y = new Date(Date.now() - 86400_000)
    d = { days: { [today]: { text: 'Finish the chapter 4 draft' }, [dayKey(y)]: { text: 'Plan the week', done: true } } }
    draw()
    return { update: draw }
  }
  if (ctx.private) {
    ctx.state.empty('Hidden in private windows')
    return {}
  }
  ctx.state.loading()
  void ctx.data.get<Data>().then((v) => {
    if (v && v.days && typeof v.days === 'object') d = v
    ctx.state.ready()
    draw()
  }, () => ctx.state.error('Couldn’t load your focus.'))
  ctx.data.watch<Data>((v) => {
    if (v?.days && !editing) {
      d = v
      draw()
    }
  })
  // A new day starts fresh.
  ctx.every(60_000, () => {
    const k = dayKey()
    if (k !== today) {
      today = k
      editing = false
      draw()
    }
  }, { align: 'minute' })
  return { update: draw }
}
