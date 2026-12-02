// Settings › New Tab › Glass: the page-wide Liquid Glass settings.
import { h, syncRange } from '../../common/dom'
import { vx } from '../../common/vx'
import { GLASS_TINT_LABELS, GLASS_VARIANT_LABELS, variantPatch, type GlassSettings } from '@shared/glass'
import { BLUR_STOPS, SPACE, TINT_STRENGTHS } from '@shared/tokens'
import { ctx, group, row, segmented, set, setLive, slider, toggle } from './controls'

const P = 'newTab.glass'

/** Picking a variant also sets its blur, refraction and tint strength, in one write. */
function variantPicker(g: GlassSettings): HTMLElement {
  return h(
    'div.seg',
    { role: 'radiogroup' },
    ...GLASS_VARIANT_LABELS.map((o) =>
      h(`button${o.value === g.variant ? '.on' : ''}`, { role: 'radio', 'aria-checked': String(o.value === g.variant), onclick: () => void set(P, { ...ctx.settings.newTab.glass, ...variantPatch(o.value, ctx.settings.newTab.glass.tint) }) }, o.label)
    )
  )
}

/** The tint choices, with a dot of color on the accents. */
function tintPicker(): HTMLElement {
  const el = segmented(`${P}.tint`, GLASS_TINT_LABELS)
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

/** Why glass looks simpler right now: Windows' transparency effects, or the battery. Follows them live. */
function systemNote(): HTMLElement {
  const el = h('p.note.g-sys', { hidden: true, role: 'status' })
  const show = (sys: { reduceTransparency?: boolean; onBattery?: boolean }) => {
    const g = ctx.settings.newTab.glass
    const why: string[] = []
    if (g.enabled && sys.reduceTransparency && !g.ignoreTransparency) why.push('Windows’ transparency effects are off, so glass is drawn as Solid. Turn them on in Windows Settings › Personalization › Colors, or keep glass below.')
    if (g.enabled && sys.onBattery && g.performance === 'balanced') why.push('On battery: simpler glass and a resting wallpaper until you plug in. Choose Full to keep it all.')
    el.textContent = why.join(' ')
    el.hidden = !why.length
  }
  void vx.invoke('system.info').then(show)
  // Settings sections are rebuilt on every change: stop listening once this one is gone.
  let placed = false
  requestAnimationFrame(() => (placed = true))
  const off = vx.on('system', (sys) => {
    if (placed && !el.isConnected) off()
    else show(sys)
  })
  return el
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
    named('Keep glass with transparency off', toggle(`${P}.ignoreTransparency`), { key: 'glass-transparency', help: 'When Windows’ transparency effects are off, glass is Solid unless this is on.' }),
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
    h('p.note', 'Glass bends the wallpaper at its edges (WebGL). Battery saver, and computers without WebGL2, get simpler frosted glass, and so does Balanced on battery. Right-click a widget for its own glass.'),
    named('Liquid Glass', toggle(`${P}.enabled`), { help: 'Off: widgets keep their own surface styles. Ghost and Outline widgets stay as they are, except search, clock and greeting.' }),
    systemNote(),
    named('Variant', variantPicker(g), { key: 'glass-variant', help: solid ? 'Solid turns the glass off: opaque cards in the theme’s surface color.' : 'Sets blur, refraction and tint strength. Change them below.' }),
    ...details
  )
}
