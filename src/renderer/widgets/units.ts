// Unit converter: pick a kind of unit, type a number, read the answer (both ways). Remembers the last
// kind and units you used in this widget.
import { h } from '../common/dom'
import { icons } from '../common/icons'
import type { WidgetContext, WidgetHandle } from './api'
import { CATEGORIES, convertUnit } from './lib-units'
import { formatResult } from './lib-calc'
import './styles/tools.css'

type Data = { cat: string; from: string; to: string; value: number }

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wunits')
  ctx.el.append(root)
  let d: Data = { cat: 'length', from: 'km', to: 'mi', value: 10 }
  const save = () => !ctx.preview && ctx.data.set(d)

  const draw = () => {
    const cat = CATEGORIES.find((c) => c.id === d.cat) ?? CATEGORIES[0]
    if (!cat.units.some((u) => u.id === d.from)) d.from = cat.units[0].id
    if (!cat.units.some((u) => u.id === d.to)) d.to = cat.units[1].id
    const kind = h('select.wk-input', { 'aria-label': 'Kind of unit' }, ...CATEGORIES.map((c) => h('option', { value: c.id }, c.label))) as HTMLSelectElement
    kind.value = cat.id
    kind.addEventListener('change', () => {
      d = { ...d, cat: kind.value, from: '', to: '' }
      save()
      draw()
    })
    const unitSel = (v: string, label: string, set: (x: string) => void) => {
      const el = h('select.wk-input', { 'aria-label': label }, ...cat.units.map((u) => h('option', { value: u.id }, u.label))) as HTMLSelectElement
      el.value = v
      el.addEventListener('change', () => {
        set(el.value)
        save()
        calc()
      })
      return el
    }
    const a = h('input.wk-input.unum', { type: 'number', step: 'any', value: String(d.value), 'aria-label': 'Value' }) as HTMLInputElement
    const b = h('input.wk-input.unum', { type: 'number', step: 'any', 'aria-label': 'Converted value' }) as HTMLInputElement
    const calc = () => {
      const v = convertUnit(d.value, cat.id, d.from, d.to)
      b.value = v === null ? '' : formatResult(v)
    }
    a.addEventListener('input', () => {
      d.value = Number(a.value)
      save()
      calc()
    })
    // Typing in the answer works backwards.
    b.addEventListener('input', () => {
      const v = convertUnit(Number(b.value), cat.id, d.to, d.from)
      if (v === null) return
      d.value = Number(formatResult(v))
      a.value = formatResult(v)
      save()
    })
    root.replaceChildren(
      kind,
      h('div.urow', a, unitSel(d.from, 'From unit', (x) => (d.from = x))),
      h('div.uswap', h('button.wk-icon', { type: 'button', title: 'Swap', 'aria-label': 'Swap units', html: icons.shuffle, onclick: () => ((d = { ...d, from: d.to, to: d.from }), save(), draw()) })),
      h('div.urow', b, unitSel(d.to, 'To unit', (x) => (d.to = x)))
    )
    calc()
  }
  draw()
  if (!ctx.preview)
    void ctx.data.get<Data>().then((v) => {
      if (v && typeof v.cat === 'string') {
        d = { ...d, ...v }
        draw()
      }
    })
  return {}
}
