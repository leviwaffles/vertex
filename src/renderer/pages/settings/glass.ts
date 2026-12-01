// Settings › New Tab › Glass: the page-wide Liquid Glass settings.
import { h, syncRange } from '../../common/dom'
import { variantPatch, type GlassSettings, type GlassTint, type GlassVariant } from '@shared/glass'
import { BLUR_STOPS, SPACE, TINT_STRENGTHS } from '@shared/tokens'
import { ctx, group, row, segmented, set, setLive, slider, toggle } from './controls'

const P = 'newTab.glass'

const VARIANTS: { value: GlassVariant; label: string }[] = [
  { value: 'clear', label: 'Clear' },
  { value: 'regular', label: 'Regular' },
  { value: 'tinted', label: 'Tinted' },
  { value: 'solid', label: 'Solid' }
]

const TINTS: { value: GlassTint; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'accent1', label: 'Accent 1' },
  { value: 'accent2', label: 'Accent 2' },
  { value: 'accent3', label: 'Accent 3' },
  { value: 'auto', label: 'Auto' }
]

/** Picking a variant also sets its blur, refraction and tint strength, in one write. */
function variantPicker(g: GlassSettings): HTMLElement {
  return h(
    'div.seg',
    { role: 'radiogroup' },
    ...VARIANTS.map((o) =>
      h(`button${o.value === g.variant ? '.on' : ''}`, { role: 'radio', 'aria-checked': String(o.value === g.variant), onclick: () => void set(P, { ...ctx.settings.newTab.glass, ...variantPatch(o.value, ctx.settings.newTab.glass.tint) }) }, o.label)
    )
  )
}

/** The tint choices, with a dot of color on the accents. */
function tintPicker(): HTMLElement {
  const el = segmented(`${P}.tint`, TINTS)
  for (const n of [1, 2, 3]) el.children[n].prepend(h('i', { style: `display:inline-block;width:${SPACE.s}px;height:${SPACE.s}px;margin-right:${SPACE.s}px;border-radius:50%;background:var(--accent-${n})` }))
  return el
}

/** A slider that only lands on the given stops. */
function stopSlider(path: string, stops: readonly number[], value: number, fmt: (v: number) => string): HTMLElement {
  const input = h('input', { type: 'range', min: '0', max: String(stops.length - 1), step: '1' }) as HTMLInputElement
  input.value = String(Math.max(0, stops.indexOf(value)))
  const out = h('span.val')
  const show = () => {
    const v = stops[Number(input.value)]
    out.textContent = fmt(v)
    input.setAttribute('aria-valuetext', fmt(v))
    syncRange(input)
    return v
  }
  show()
  input.addEventListener('input', () => setLive(path, show()))
  return h('div.slider', input, out)
}

/** A row whose control carries the row's name for screen readers. */
function named(label: string, control: HTMLElement, opts: { key?: string; help?: string } = {}): HTMLElement {
  ;(control.querySelector('input') ?? control).setAttribute('aria-label', label)
  return row(label, control, opts)
}

export function glassGroup(): HTMLElement {
  const g = ctx.settings.newTab.glass
  const details = [
    named('Blur', stopSlider(`${P}.blur`, BLUR_STOPS, g.blur, (v) => `${v}px`), { key: 'glass-blur' }),
    named('Refraction strength', slider(`${P}.refraction`, 0, 100, 1, (v) => `${v}%`), { key: 'glass-refraction', help: 'How strongly the edges bend the wallpaper, like a thick lens.' }),
    named('Tint', tintPicker(), { key: 'glass-tint', help: 'Auto takes its color from the wallpaper.' }),
    named('Tint strength', segmented(`${P}.tintStrength`, TINT_STRENGTHS.map((v) => ({ value: v, label: `${v}%` })))),
    named('Chromatic edge', toggle(`${P}.chromatic`), { key: 'glass-effects', help: 'A faint split of colors along the rim.' }),
    named('Cursor highlights', toggle(`${P}.highlights`), { help: 'The rim light follows the mouse.' }),
    named('Liquid merging', toggle(`${P}.merging`), { help: 'Widgets close to each other flow together.' }),
    named('Performance', segmented(`${P}.performance`, [{ value: 'full', label: 'Full' }, { value: 'balanced', label: 'Balanced' }, { value: 'saver', label: 'Battery saver' }]), {
      key: 'glass-performance',
      help: 'Balanced uses simpler glass on battery. Battery saver always does.'
    })
  ]
  const solid = g.variant === 'solid'
  for (const r of details) {
    r.inert = solid
    r.classList.toggle('dim', solid)
  }
  return group(
    'Glass',
    'glass',
    h('p.note', 'Liquid Glass can be set up here, but Vertex doesn’t draw it yet. For now, turning it on only makes the wallpaper drift behind the widgets on boards that scroll.'),
    named('Liquid Glass', toggle(`${P}.enabled`), { help: 'Off: widgets keep their own surface styles.' }),
    named('Variant', variantPicker(g), { key: 'glass-variant', help: solid ? 'Solid turns the glass off: opaque cards in the theme’s surface color.' : 'Sets blur, refraction and tint strength. Change them below.' }),
    ...details
  )
}
