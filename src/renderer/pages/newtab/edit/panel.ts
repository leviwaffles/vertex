// The side panel for one widget (Settings + Style tabs) or several (Style only). Every change shows on
// the board immediately and is one undo step (quick runs of the same change merge into one).
import { h } from '../../../common/dom'
import { icons } from '../../../common/icons'
import { vx } from '../../../common/vx'
import { widgetDef, PERMISSION_LABELS } from '@shared/widgets/catalog'
import { cleanStyle, newId, type WidgetInstance, type WidgetStyle } from '@shared/widgets/model'
import { validateSettings } from '@shared/widgets/schema'
import type { Runtime } from '../runtime/runtime'
import { accentEl, fieldRow, form, segmented, sliderEl, switchEl } from './form'
import { toast } from './ui'
import { containerOf, isContainer, memberIds, MAX_MEMBERS } from '@shared/widgets/groups'

export interface PanelHost {
  rt: Runtime
  /** Change some instances as one undo step (`key` merges quick repeats). */
  update(ids: string[], fn: (w: WidgetInstance) => WidgetInstance, key: string): void
  onClose(): void
  /** Group / Stack members: open one's panel, take it out, reorder, or put a board widget in. */
  groups?: {
    open(id: string, tab: 'settings' | 'style'): void
    takeOut(containerId: string, id: string): void
    move(containerId: string, id: string, delta: -1 | 1): void
    put(containerId: string, id: string): void
  }
}

const STYLE_CLIP = 'vx-style-clipboard'
let panel: HTMLElement | null = null
let current: { ids: string[]; tab: 'settings' | 'style' } | null = null

export function panelOpen(): { ids: string[]; tab: 'settings' | 'style' } | null {
  return panel ? current : null
}

export function closePanel(): void {
  panel?.remove()
  panel = null
  current = null
  if (!document.querySelector('.wpanel, .gallery')) document.documentElement.classList.remove('panel-open')
}

/** Open (or switch) the panel. Several ids: style only. */
export function openPanel(host: PanelHost, ids: string[], tab: 'settings' | 'style'): void {
  const list = ids.map((id) => host.rt.instance(id)).filter((w): w is WidgetInstance => !!w)
  if (!list.length) return closePanel()
  if (list.length > 1) tab = 'style'
  const first = list[0]
  const def = widgetDef(first.type)
  const hasSettings = list.length === 1 && !!def?.settings.length
  if (tab === 'settings' && !hasSettings) tab = 'style'
  current = { ids: list.map((w) => w.id), tab }

  const title = list.length > 1 ? `${list.length} widgets` : (first.style.title?.trim() || def?.name || first.type)
  const tabs = h(
    'div.ptabs',
    { role: 'tablist' },
    ...(['settings', 'style'] as const).map((t) =>
      h(
        `button${t === tab ? '.on' : ''}`,
        {
          type: 'button',
          role: 'tab',
          'aria-selected': String(t === tab),
          disabled: t === 'settings' && !hasSettings,
          onclick: () => openPanel(host, ids, t)
        },
        t === 'settings' ? 'Settings' : 'Style'
      )
    )
  )
  const body = h('div.pbody', { role: 'tabpanel' })
  if (tab === 'settings') body.append(settingsTab(host, first))
  else body.append(styleTab(host, list))

  // A widget inside a Group or Stack links back to its container.
  const parent = list.length === 1 ? containerOf(host.rt.board.widgets, first.id) : undefined
  const back = parent && host.groups
    ? h('button.pback', { type: 'button', title: 'Back to the container', onclick: () => host.groups!.open(parent.id, 'settings') }, h('span', { html: icons.back }), `In ${parent.style.title?.trim() || widgetDef(parent.type)?.name || 'Group'}`)
    : null
  const el = h(
    'aside.wpanel',
    { role: 'dialog', 'aria-label': `${title} — ${tab}` },
    back,
    h('header', h('div.ptitle', title), h('button.icon-btn', { type: 'button', title: 'Close (Esc)', 'aria-label': 'Close', html: icons.close, onclick: () => (closePanel(), host.onClose()) })),
    tabs,
    body
  )
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      closePanel()
      host.onClose()
    }
  })
  const keepScroll = panel?.querySelector('.pbody')?.scrollTop ?? 0
  const sameTarget = panel && panel.dataset.key === `${current.ids.join(',')}:${tab}`
  panel?.remove()
  panel = el
  el.dataset.key = `${current.ids.join(',')}:${tab}`
  document.body.append(el)
  document.documentElement.classList.add('panel-open')
  if (sameTarget) body.scrollTop = keepScroll
  else (el.querySelector('.pbody input, .pbody select, .pbody button, .pbody textarea') as HTMLElement | null)?.focus({ preventScroll: true })
}

function settingsTab(host: PanelHost, w: WidgetInstance): HTMLElement {
  const def = widgetDef(w.type)!
  const about = h(
    'div.pabout',
    h('p', def.description),
    def.permissions.length ? h('ul.perms', ...def.permissions.map((p) => h('li', PERMISSION_LABELS[p]))) : null
  )
  const f = form(def.settings, w.settings, (vals, key) => {
    host.update([w.id], (x) => ({ ...x, settings: validateSettings(def.settings, vals, false) }), `settings:${w.id}:${key}`)
  }, { instanceId: w.id })
  return h('div', about, isContainer(w) && host.groups ? membersSection(host, w) : null, f)
}

/** Group / Stack: the widgets inside, each with its own settings, plus a way to put more in. */
function membersSection(host: PanelHost, c: WidgetInstance): HTMLElement {
  const g = host.groups!
  const kids = (c.children ?? []).map((id) => host.rt.instance(id)).filter((w): w is WidgetInstance => !!w)
  const name = (w: WidgetInstance) => w.style.title?.trim() || widgetDef(w.type)?.name || w.type
  const btn = (label: string, icon: string, run: () => void, disabled = false) => h('button.icon-btn', { type: 'button', title: label, 'aria-label': label, html: icon, disabled, onclick: run })
  const rows = kids.map((w, i) =>
    h(
      'div.pmember',
      h('span.ic', { html: icons[(widgetDef(w.type)?.icon ?? 'square') as keyof typeof icons] ?? icons.square }),
      h('button.pmname', { type: 'button', title: 'Settings', onclick: () => g.open(w.id, widgetDef(w.type)?.settings.length ? 'settings' : 'style') }, name(w)),
      btn('Move up', icons.chevronUp, () => g.move(c.id, w.id, -1), i === 0),
      btn('Move down', icons.chevronDown, () => g.move(c.id, w.id, 1), i === kids.length - 1),
      btn('Style', icons.palette, () => g.open(w.id, 'style')),
      btn('Take out (back onto the board)', icons.upload, () => g.takeOut(c.id, w.id))
    )
  )
  // Widgets on the board that can go in (not containers, not already in one).
  const inside = memberIds(host.rt.board.widgets)
  const free = host.rt.board.widgets.filter((w) => !isContainer(w) && !inside.has(w.id))
  const pick = h('select.input', { 'aria-label': 'Put a widget in' }, h('option', { value: '' }, kids.length >= MAX_MEMBERS ? `Full (${MAX_MEMBERS} widgets)` : 'Put a widget from the board in…'), ...free.map((w) => h('option', { value: w.id }, name(w)))) as HTMLSelectElement
  pick.disabled = kids.length >= MAX_MEMBERS || !free.length
  pick.addEventListener('change', () => pick.value && g.put(c.id, pick.value))
  return h(
    'div.pmembers',
    h('div.plabel', 'Widgets inside'),
    rows.length ? h('div.pmlist', ...rows) : h('p.wk-sub', 'Nothing inside yet. Put widgets in below, or select several on the board and choose Group or Stack.'),
    pick,
    h('p.wk-sub', 'Click a name for its settings. Remove the container with Ungroup (right-click it) to put everything back on the board.')
  )
}

// ---------------- style ----------------
const SURFACES = [
  { value: '', label: 'Default' },
  { value: 'solid', label: 'Solid' },
  { value: 'soft', label: 'Soft' },
  { value: 'glass', label: 'Glass' },
  { value: 'outline', label: 'Outline' },
  { value: 'ghost', label: 'Ghost' }
]

function styleTab(host: PanelHost, list: WidgetInstance[]): HTMLElement {
  const ids = list.map((w) => w.id)
  const s = list[0].style
  const defaults = host.rt.styleDefaults()
  /** Set (or clear, with undefined) one style field on every selected widget. */
  const put = (key: keyof WidgetStyle, value: unknown) => {
    host.update(
      ids,
      (w) => {
        const next: Record<string, unknown> = { ...w.style }
        if (value === undefined) delete next[key]
        else next[key] = value
        return { ...w, style: cleanStyle(next) }
      },
      `style:${ids.join(',')}:${key}`
    )
  }

  /** A slider that either follows the global default or overrides it. */
  const inheritable = (label: string, key: 'radius' | 'padding' | 'border' | 'elevation' | 'shadowStrength' | 'opacity' | 'textScale', min: number, max: number, step: number, fmt: (v: number) => string) => {
    const own = s[key]
    const def = defaults[key]
    const box = h('div.inh')
    const draw = (custom: boolean, v: number) => {
      const sw = switchEl(custom, (on) => {
        put(key, on ? v : undefined)
        draw(on, v)
      }, `Custom ${label.toLowerCase()}`)
      const sl = sliderEl(v, min, max, step, fmt, (n) => {
        v = n
        put(key, n)
      }, label)
      sl.classList.toggle('off', !custom)
      ;(sl.querySelector('input') as HTMLInputElement).disabled = !custom
      box.replaceChildren(h('div.inh-row', sw, h('span.inh-l', custom ? 'Custom' : `Default (${fmt(def)})`)), sl)
    }
    draw(own !== undefined, own ?? def)
    return fieldRow(label, box, { stack: true })
  }

  const titleInput = h('input.input', { value: s.title ?? '', placeholder: list.length === 1 ? (widgetDef(list[0].type)?.name ?? '') : 'Widget name', maxlength: '80', 'aria-label': 'Title text' }) as HTMLInputElement
  titleInput.addEventListener('input', () => put('title', titleInput.value.trim() ? titleInput.value : undefined))

  const out = h(
    'div.fform',
    fieldRow('Surface', segmented(s.surface ?? '', SURFACES, (v) => put('surface', v || undefined), 'Surface'), { stack: true, help: `Default is ${defaults.surface} (Settings › New Tab).` }),
    fieldRow('Accent', accentEl(s.accent ?? 'inherit', (v) => put('accent', v === 'inherit' ? undefined : v), 'Accent'), { help: 'Auto follows the widget accent roles.' }),
    inheritable('Corner radius', 'radius', 0, 40, 1, (v) => `${v}px`),
    inheritable('Padding', 'padding', 0, 48, 1, (v) => `${v}px`),
    inheritable('Border', 'border', 0, 4, 1, (v) => `${v}px`),
    inheritable('Shadow size', 'elevation', 0, 6, 1, (v) => ['None', 'Low', 'Medium', 'High', 'Very high', 'Huge', 'Floating'][v] ?? String(v)),
    inheritable('Shadow darkness', 'shadowStrength', 0, 3, 0.1, (v) => `${Math.round(v * 100)}%`),
    fieldRow('Shadow color', segmented(s.shadowColor ?? '', [{ value: '', label: 'Default' }, { value: 'black', label: 'Black' }, { value: 'accent', label: 'Accent' }], (v) => put('shadowColor', v || undefined), 'Shadow color'), { stack: true }),
    fieldRow('Shadow direction', segmented(s.shadowDir ?? '', [{ value: '', label: 'Default' }, { value: 'below', label: 'Below' }, { value: 'around', label: 'All around' }, { value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }], (v) => put('shadowDir', v || undefined), 'Shadow direction'), { stack: true }),
    inheritable('Opacity', 'opacity', 0.2, 1, 0.05, (v) => `${Math.round(v * 100)}%`),
    fieldRow('Show title', switchEl(s.showTitle === true, (v) => put('showTitle', v || undefined), 'Show title')),
    fieldRow('Title text', titleInput, { stack: true }),
    inheritable('Text size', 'textScale', 0.6, 2, 0.05, (v) => `${Math.round(v * 100)}%`),
    fieldRow(
      'Alignment',
      segmented(s.align ?? '', [{ value: '', label: 'Default' }, { value: 'start', label: 'Start' }, { value: 'center', label: 'Center' }, { value: 'end', label: 'End' }], (v) => put('align', v || undefined), 'Alignment'),
      { stack: true }
    ),
    fieldRow('Faint until hovered', switchEl(s.hoverOnly === true, (v) => put('hoverOnly', v || undefined), 'Faint until hovered')),
    fieldRow(
      'Readability',
      segmented(s.readability === undefined ? '' : s.readability ? 'on' : 'off', [{ value: '', label: 'Default' }, { value: 'on', label: 'On' }, { value: 'off', label: 'Off' }], (v) => put('readability', v === '' ? undefined : v === 'on'), 'Readability'),
      { stack: true, help: 'Keeps text readable on Ghost and Glass widgets over a busy background.' }
    )
  )

  // Copy / paste / apply to all / reset
  const actions = h(
    'div.pactions',
    h('button.btn.small', {
      type: 'button',
      onclick: () => {
        try {
          localStorage.setItem(STYLE_CLIP, JSON.stringify(s))
        } catch {
          /* storage unavailable */
        }
        toast('Style copied')
      }
    }, 'Copy style'),
    h('button.btn.small', {
      type: 'button',
      onclick: () => {
        let st: WidgetStyle | null = null
        try {
          st = cleanStyle(JSON.parse(localStorage.getItem(STYLE_CLIP) ?? 'null'))
        } catch {
          st = null
        }
        if (!st) return toast('Copy a style first')
        host.update(ids, (w) => ({ ...w, style: { ...st!, title: w.style.title, showTitle: w.style.showTitle } }), 'paste-style')
        openPanel(host, ids, 'style')
      }
    }, 'Paste style'),
    h('button.btn.small', {
      type: 'button',
      onclick: () => {
        const all = host.rt.board.widgets.map((w) => w.id)
        host.update(all, (w) => ({ ...w, style: { ...s, title: w.style.title, showTitle: w.style.showTitle } }), 'apply-all')
        toast(`Style applied to all ${all.length} widgets`)
      }
    }, 'Apply to all widgets'),
    h('button.btn.small.ghost', {
      type: 'button',
      onclick: () => {
        host.update(ids, (w) => ({ ...w, style: {} }), 'reset-style')
        openPanel(host, ids, 'style')
      }
    }, 'Reset')
  )

  // Presets
  const presets = host.rt.doc.stylePresets
  const nameInput = h('input.input', { placeholder: 'Preset name', maxlength: '40', 'aria-label': 'Preset name' }) as HTMLInputElement
  const savePreset = () => {
    const name = nameInput.value.trim() || `Style ${presets.length + 1}`
    const look: WidgetStyle = { ...s }
    delete look.title
    delete look.showTitle
    void vx.invoke('board.meta', { stylePresets: [...presets, { id: newId('st'), name, style: look }] }).then(() => openPanel(host, ids, 'style'))
  }
  nameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') savePreset()
  })
  const presetBox = h(
    'div.presets',
    presets.length
      ? h(
          'div.plist',
          ...presets.map((p) =>
            h(
              'div.preset',
              h('button.btn.small', { type: 'button', title: 'Apply this preset', onclick: () => (host.update(ids, (w) => ({ ...w, style: { ...p.style, title: w.style.title, showTitle: w.style.showTitle } }), 'preset'), openPanel(host, ids, 'style')) }, p.name),
              h('button.icon-btn', {
                type: 'button',
                title: 'Delete preset',
                'aria-label': `Delete preset ${p.name}`,
                html: icons.close,
                onclick: () => void vx.invoke('board.meta', { stylePresets: presets.filter((x) => x.id !== p.id) }).then(() => openPanel(host, ids, 'style'))
              })
            )
          )
        )
      : h('p.fhelp', 'Save this look to reuse it on other widgets.'),
    h('div.inline', nameInput, h('button.btn.small', { type: 'button', onclick: savePreset }, 'Save preset'))
  )

  return h('div', out, h('h4.psub', 'Copy and reuse'), actions, h('h4.psub', 'Presets'), presetBox)
}
