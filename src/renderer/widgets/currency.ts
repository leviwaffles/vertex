// Currency converter with the European Central Bank's reference rates through Frankfurter (free, no
// key; api.frankfurter.dev). Rates are published once each working day, so they're cached for hours.
import { h } from '../common/dom'
import { icons } from '../common/icons'
import { CURRENCY_OPTIONS } from '@shared/widgets/catalog-info'
import type { WidgetContext, WidgetHandle } from './api'
import './styles/info.css'

type S = { from: string; to: string; extra: string }
interface Rates {
  base: string
  date: string
  rates: Record<string, number>
}

/** Convert with EUR-based rates (rates[EUR] is 1). */
export function convert(amount: number, from: string, to: string, rates: Record<string, number>): number | null {
  const a = from === 'EUR' ? 1 : rates[from]
  const b = to === 'EUR' ? 1 : rates[to]
  if (!a || !b || !Number.isFinite(amount)) return null
  return (amount / a) * b
}

export function fmtMoney(v: number, code: string): string {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency: code, maximumFractionDigits: v >= 100 ? 2 : 4 }).format(v)
  } catch {
    return `${v.toFixed(2)} ${code}`
  }
}

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wcur')
  ctx.el.append(root)
  let rates: Rates | null = null
  let amount = 100
  let from = ''
  let to = ''
  const s = () => ctx.settings as S
  const codes = CURRENCY_OPTIONS.map((o) => o.value)

  const sel = (value: string, label: string, set: (v: string) => void) => {
    const el = h('select.wk-input.csel', { 'aria-label': label }, ...codes.map((c) => h('option', { value: c }, c))) as HTMLSelectElement
    el.value = value
    el.addEventListener('change', () => (set(el.value), draw()))
    return el
  }

  const draw = () => {
    if (!rates) return
    from ||= s().from
    to ||= s().to
    const r = rates.rates
    const out = convert(amount, from, to, r)
    const input = h('input.wk-input.camt', { type: 'number', min: '0', step: 'any', value: String(amount), 'aria-label': 'Amount' }) as HTMLInputElement
    input.addEventListener('input', () => {
      amount = Number(input.value) || 0
      const v = convert(amount, from, to, r)
      result.textContent = v === null ? '—' : fmtMoney(v, to)
      others.replaceChildren(...extras())
    })
    const result = h('div.cres', out === null ? '—' : fmtMoney(out, to))
    const extras = () =>
      s()
        .extra.toUpperCase()
        .split(/[\s,]+/)
        .filter((c) => codes.includes(c) && c !== from && c !== to)
        .slice(0, 6)
        .map((c) => {
          const v = convert(amount, from, c, r)
          return h('span.cx', v === null ? c : fmtMoney(v, c))
        })
    const others = h('div.cextra.wk-sub', ...extras())
    root.replaceChildren(
      h('div.crow', input, sel(from, 'From currency', (v) => (from = v)), h('button.wk-icon', { type: 'button', title: 'Swap', 'aria-label': 'Swap currencies', html: icons.shuffle, onclick: () => (([from, to] = [to, from]), draw()) }), sel(to, 'To currency', (v) => (to = v))),
      result,
      others,
      h('div.wk-sub.cdate', `ECB rates of ${rates.date}`)
    )
  }

  const load = async () => {
    if (ctx.preview) {
      rates = { base: 'EUR', date: new Date().toISOString().slice(0, 10), rates: { USD: 1.08, GBP: 0.84, JPY: 162.1, CHF: 0.93 } }
      ctx.state.ready()
      return draw()
    }
    const r = await ctx.fetch('https://api.frankfurter.dev/v1/latest?base=EUR', { ttl: 6 * 3600_000 })
    rates = r.json<Rates>()
    ctx.state.ready()
    draw()
    if (r.stale) ctx.state.offline(r.fetchedAt)
  }
  ctx.refresh(load)
  return {
    update: () => {
      from = ''
      to = ''
      draw()
    }
  }
}
