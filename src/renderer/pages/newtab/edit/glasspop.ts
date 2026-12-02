// A widget's own glass: the same controls as Settings › New Tab › Glass (performance is for the whole
// page), changing only the keys you touch. Opens next to the widget.
import { h } from '../../../common/dom'
import { icons } from '../../../common/icons'
import { cleanGlassOverrides, effectiveGlass, GLASS_TINT_LABELS, GLASS_VARIANT_LABELS, variantPatch, type GlassOverrides } from '@shared/glass'
import { BLUR_STOPS, TINT_STRENGTHS } from '@shared/tokens'
import { widgetDef } from '@shared/widgets/catalog'
import type { WidgetInstance } from '@shared/widgets/model'
import type { Runtime } from '../runtime/runtime'
import { fieldRow, segmented, sliderEl, switchEl } from './form'

export interface GlassPopHost {
  rt: Runtime
  /** Change one widget as an undo step (`key` merges quick repeats). */
  update(id: string, fn: (w: WidgetInstance) => WidgetInstance, key: string): void
}

/** The widget without its own glass: it follows the page again. */
export function withoutGlass(w: WidgetInstance): WidgetInstance {
  const { glass: _glass, ...rest } = w
  void _glass
  return rest
}

let pop: { el: HTMLElement; host: GlassPopHost; id: string; stop: () => void; shown: string; last: string; marks: () => void } | null = null

/** What the popover shows, to tell a real change from the echo of its own. */
const state = () => JSON.stringify([pop!.host.rt.instance(pop!.id)?.glass, pop!.host.rt.settings().newTab.glass])

export function closeGlassPop(): void {
  if (!pop) return
  const { el, stop } = pop
  pop = null
  stop()
  el.remove()
}

/** Show what's stored now (undo, another page, a global change); close if the widget is gone. */
export function refreshGlassPop(): void {
  if (!pop) return
  if (!pop.host.rt.instance(pop.id) || !pop.host.rt.settings().newTab.glass.enabled) return closeGlassPop()
  if (state() !== pop.shown) fill()
}

export function openGlassPop(host: GlassPopHost, id: string): void {
  closeGlassPop()
  if (!host.rt.instance(id)) return
  const el = h('aside.gpop', { role: 'dialog', 'aria-label': 'Glass', tabindex: '-1' })
  const away = (e: Event) => {
    const t = e.target as HTMLElement
    if (!el.contains(t) && !t.closest('.vx-menu')) closeGlassPop()
  }
  const place = () => position(el, host, id)
  addEventListener('pointerdown', away, true)
  addEventListener('resize', place)
  addEventListener('scroll', place, { passive: true })
  // Esc closes it and nothing else, wherever the focus is.
  const key = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || document.querySelector('.vx-menu')) return
    e.preventDefault()
    e.stopPropagation()
    closeGlassPop()
    host.rt.root.focus()
  }
  addEventListener('keydown', key, true)
  el.addEventListener('focusin', (e) => {
    const label = (e.target as HTMLElement).closest('.gp-rows [aria-label]')?.getAttribute('aria-label')
    if (pop && label) pop.last = label
  })
  pop = {
    el,
    host,
    id,
    shown: '',
    last: '',
    marks: () => {},
    stop: () => {
      removeEventListener('pointerdown', away, true)
      removeEventListener('keydown', key, true)
      removeEventListener('resize', place)
      removeEventListener('scroll', place)
    }
  }
  document.body.append(el)
  fill()
  place()
  host.rt.emerge?.(id, el)
  ;(el.querySelector('.gp-rows button.on') as HTMLElement | null)?.focus({ preventScroll: true })
}

/** Beside the widget if there's room (right, then left), else over it; always inside the window. */
function position(el: HTMLElement, host: GlassPopHost, id: string): void {
  const w = host.rt.hosts.get(id)?.el.getBoundingClientRect()
  if (!w) return
  const r = el.getBoundingClientRect()
  const gap = 13
  const x = w.right + gap + r.width <= innerWidth - 8 ? w.right + gap : w.left - gap - r.width >= 8 ? w.left - gap - r.width : w.left + (w.width - r.width) / 2
  el.style.left = `${Math.max(8, Math.min(x, innerWidth - r.width - 8))}px`
  el.style.top = `${Math.max(8, Math.min(w.top, innerHeight - r.height - 8))}px`
}

function fill(): void {
  const { el, host, id } = pop!
  const inst = host.rt.instance(id)!
  const own = inst.glass ?? {}
  const g = effectiveGlass(host.rt.settings().newTab.glass, own)
  const name = inst.style.title?.trim() || widgetDef(inst.type)?.name || inst.type
  const set = (patch: GlassOverrides, redraw = true) => {
    host.update(id, (w) => ({ ...w, glass: cleanGlassOverrides({ ...w.glass, ...patch }) }), `glass:${id}:${Object.keys(patch).join()}`)
    // A slider keeps being dragged: only its marks change.
    if (redraw) return fill()
    pop!.shown = state()
    pop!.marks()
  }
  const rows: { r: HTMLElement; keys: (keyof GlassOverrides)[] }[] = []
  const row = (label: string, keys: (keyof GlassOverrides)[], control: HTMLElement, stack = false, dim = g.variant === 'solid') => {
    const r = fieldRow(label, control, { stack })
    r.querySelector('.fl')!.append(h('span.own', { title: 'Set for this widget' }))
    rows.push({ r, keys })
    r.classList.toggle('dim', dim)
    r.inert = dim
    return r
  }
  // A pressed button is replaced by its redraw: the keyboard stays on that control.
  const refocus = el.contains(document.activeElement) || document.activeElement === document.body ? pop!.last : ''
  const scroll = el.scrollTop
  el.replaceChildren(
    h('header', h('div.gp-title', `Glass: ${name}`), h('button.icon-btn', { type: 'button', title: 'Close (Esc)', 'aria-label': 'Close', html: icons.close, onclick: closeGlassPop })),
    h(
      'div.gp-rows',
      row('Variant', ['variant'], segmented(g.variant, GLASS_VARIANT_LABELS, (v) => set(variantPatch(v, g.tint)), 'Variant'), true, false),
      row('Blur', ['blur'], sliderEl(BLUR_STOPS.indexOf(g.blur), 0, BLUR_STOPS.length - 1, 1, (i) => `${BLUR_STOPS[i]}px`, (i) => set({ blur: BLUR_STOPS[i] }, false), 'Blur'), true),
      row('Refraction strength', ['refraction'], sliderEl(g.refraction, 0, 100, 1, (v) => `${v}%`, (v) => set({ refraction: v }, false), 'Refraction strength'), true),
      row('Tint', ['tint'], segmented(g.tint, GLASS_TINT_LABELS, (v) => set({ tint: v }), 'Tint'), true),
      row('Tint strength', ['tintStrength'], segmented(g.tintStrength as number, TINT_STRENGTHS.map((v) => ({ value: v as number, label: `${v}%` })), (v) => set({ tintStrength: v as GlassOverrides['tintStrength'] }), 'Tint strength'), true),
      row('Chromatic edge', ['chromatic'], switchEl(g.chromatic, (v) => set({ chromatic: v }), 'Chromatic edge')),
      row('Cursor highlights', ['highlights'], switchEl(g.highlights, (v) => set({ highlights: v }), 'Cursor highlights')),
      row('Liquid merging', ['merging'], switchEl(g.merging, (v) => set({ merging: v }), 'Liquid merging'))
    ),
    h(
      'footer',
      h('button.btn.small.reset', { type: 'button', onclick: () => (host.update(id, withoutGlass, 'glass-reset'), fill()) }, 'Reset to default')
    )
  )
  pop!.marks = () => {
    const now = host.rt.instance(id)?.glass
    for (const { r, keys } of rows) (r.querySelector('.own') as HTMLElement).hidden = !keys.some((k) => now?.[k] !== undefined)
    ;(el.querySelector('.reset') as HTMLButtonElement).disabled = !now
  }
  pop!.marks()
  pop!.shown = state()
  el.scrollTop = scroll
  if (refocus) {
    const c = el.querySelector(`.gp-rows [aria-label="${refocus}"]`)
    ;((c?.querySelector('button.on') ?? c) as HTMLElement | null)?.focus({ preventScroll: true })
  }
}
