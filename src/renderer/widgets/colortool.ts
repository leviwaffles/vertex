// Color tool: a picker with hex / rgb / hsl, a text-contrast checker (WCAG AA / AAA), a palette made
// from the picked color (Vertex's own palette generator), and your current accents. Click any swatch
// to copy it.
import { h } from '../common/dom'
import { contrast, hexToRgb, isHex, normalizeHex } from '@shared/color'
import { generatePalette, HARMONIES, type Harmony } from '@shared/palettegen'
import type { WidgetContext, WidgetHandle } from './api'
import { copyText } from './lib-form'
import './styles/tools.css'

type S = { format: 'hex' | 'rgb' | 'hsl' }
type Data = { color: string; against: string; harmony: Harmony }

export function hexToHsl(hex: string): { h: number; s: number; l: number } {
  const { r, g, b } = hexToRgb(hex)
  const R = r / 255
  const G = g / 255
  const B = b / 255
  const max = Math.max(R, G, B)
  const min = Math.min(R, G, B)
  const l = (max + min) / 2
  let hh = 0
  let s = 0
  if (max !== min) {
    const d = max - min
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    hh = max === R ? (G - B) / d + (G < B ? 6 : 0) : max === G ? (B - R) / d + 2 : (R - G) / d + 4
    hh *= 60
  }
  return { h: Math.round(hh), s: Math.round(s * 100), l: Math.round(l * 100) }
}

export function formatColor(hex: string, f: S['format']): string {
  if (f === 'rgb') {
    const { r, g, b } = hexToRgb(hex)
    return `rgb(${r}, ${g}, ${b})`
  }
  if (f === 'hsl') {
    const c = hexToHsl(hex)
    return `hsl(${c.h}, ${c.s}%, ${c.l}%)`
  }
  return normalizeHex(hex).toUpperCase()
}

/** WCAG verdict for normal text. */
export function wcag(ratio: number): string {
  return ratio >= 7 ? 'AAA' : ratio >= 4.5 ? 'AA' : ratio >= 3 ? 'AA large text only' : 'Fails'
}

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wcolor')
  ctx.el.append(root)
  let d: Data = { color: '#3366CC', against: '#FFFFFF', harmony: 'auto' }
  let palette: string[] = []
  let copied = ''
  const s = () => ctx.settings as S
  const save = () => !ctx.preview && ctx.data.set(d)

  const swatch = (hex: string, label?: string) =>
    h(
      `button.sw${copied === hex ? '.copied' : ''}`,
      {
        type: 'button',
        title: `Copy ${formatColor(hex, s().format)}`,
        style: `--c:${hex}`,
        onclick: async () => {
          if (!(await copyText(formatColor(hex, s().format)))) return
          copied = hex
          draw()
          setTimeout(() => ((copied = ''), draw()), 1200)
        }
      },
      h('i'),
      h('span', copied === hex ? 'Copied' : (label ?? formatColor(hex, 'hex')))
    )

  const regen = () => {
    palette = generatePalette(Math.random, d.harmony, [d.color, d.color, d.color], [true, false, false])
  }

  const draw = () => {
    const pick = h('input.cpick', { type: 'color', value: d.color.toLowerCase(), 'aria-label': 'Pick a color' }) as HTMLInputElement
    pick.addEventListener('input', () => {
      d = { ...d, color: pick.value.toUpperCase() }
      regen()
      save()
      draw()
      ;(root.querySelector('.cpick') as HTMLInputElement | null)?.focus()
    })
    const text = h('input.wk-input.chex', { value: formatColor(d.color, 'hex'), 'aria-label': 'Hex color', maxlength: '7' }) as HTMLInputElement
    text.addEventListener('change', () => {
      const v = text.value.startsWith('#') ? text.value : `#${text.value}`
      if (!isHex(v)) return
      d = { ...d, color: normalizeHex(v).toUpperCase() }
      regen()
      save()
      draw()
    })
    const against = h('input.cpick.sm', { type: 'color', value: d.against.toLowerCase(), 'aria-label': 'Background to check against' }) as HTMLInputElement
    against.addEventListener('input', () => {
      d = { ...d, against: against.value.toUpperCase() }
      save()
      draw()
    })
    const ratio = contrast(d.color, d.against)
    const harmony = h('select.wk-input', { 'aria-label': 'Palette style' }, ...HARMONIES.map((x) => h('option', { value: x.id }, x.label))) as HTMLSelectElement
    harmony.value = d.harmony
    harmony.addEventListener('change', () => {
      d = { ...d, harmony: harmony.value as Harmony }
      regen()
      save()
      draw()
    })
    const accents = ctx.theme().accents.accents
    root.replaceChildren(
      h('div.crow', pick, text, h('span.wk-sub.cfmt', formatColor(d.color, s().format === 'hex' ? 'rgb' : s().format))),
      h(
        'div.ccontrast',
        h('span.cprev', { style: `color:${d.color};background:${d.against}` }, 'Aa'),
        against,
        h('div', h('b', `${ratio.toFixed(2)} : 1`), h('div.wk-sub', `Text: ${wcag(ratio)}`))
      ),
      h('div.wk-head', h('span.grow.wk-sub', 'Palette'), harmony, h('button.wk-btn', { type: 'button', onclick: () => (regen(), draw()) }, 'Another')),
      h('div.cswatches', ...palette.map((x) => swatch(x))),
      h('div.wk-sub', 'Your accents'),
      h('div.cswatches', ...accents.map((x, i) => swatch(x, `Accent ${i + 1}`)))
    )
  }
  regen()
  draw()
  if (!ctx.preview)
    void ctx.data.get<Data>().then((v) => {
      if (v && isHex(v.color)) {
        d = { ...d, ...v }
        regen()
        draw()
      }
    })
  return { update: draw, theme: draw }
}
