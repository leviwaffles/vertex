// Palette and theme switcher: one-click swatches for every palette and theme, and a light/dark switch.
// Changes Vertex's settings directly (the same ones Settings › Appearance and Accents change).
import { h } from '../common/dom'
import { icons } from '../common/icons'
import { vx } from '../common/vx'
import { allPalettes, allThemes } from '@shared/theme'
import type { WidgetContext, WidgetHandle } from './api'
import { CH_SETTINGS } from './channels'
import './styles/browser.css'

type S = { palettes: boolean; themes: boolean; mode: boolean }

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wtheme')
  ctx.el.append(root)
  const set = (path: string, value: unknown) => {
    if (!ctx.preview) void vx.invoke('settings.set', path, value)
  }

  const draw = () => {
    const s = ctx.settings as S
    const a = ctx.appSettings()
    const parts: HTMLElement[] = []
    if (s.mode) {
      const m = a.appearance.mode
      parts.push(
        h(
          'div.wk-seg.mode',
          { role: 'radiogroup', 'aria-label': 'Light or dark' },
          ...(
            [
              ['light', 'Light', icons.sun],
              ['dark', 'Dark', icons.moon2],
              ['auto', 'Auto', null]
            ] as const
          ).map(([v, label, ic]) => h(`button${m === v ? '.on' : ''}`, { type: 'button', role: 'radio', 'aria-checked': String(m === v), title: label, onclick: () => set('appearance.mode', v) }, ic ? h('span', { html: ic }) : null, label))
        )
      )
    }
    if (s.palettes) {
      parts.push(
        h(
          'div.swatches',
          { role: 'radiogroup', 'aria-label': 'Palette' },
          ...allPalettes(a).map((p) =>
            h(
              `button.pal${p.id === a.accents.activePaletteId ? '.on' : ''}`,
              { type: 'button', role: 'radio', 'aria-checked': String(p.id === a.accents.activePaletteId), title: p.name, 'aria-label': p.name, onclick: () => set('accents.activePaletteId', p.id) },
              ...p.accents.map((c) => h('i', { style: `background:${c}` }))
            )
          )
        )
      )
    }
    if (s.themes) {
      parts.push(
        h(
          'div.themes',
          { role: 'radiogroup', 'aria-label': 'Theme' },
          ...allThemes(a).map((t) => {
            const tok = t.light
            return h(
              `button.th${t.id === a.appearance.themeId ? '.on' : ''}`,
              { type: 'button', role: 'radio', 'aria-checked': String(t.id === a.appearance.themeId), title: t.name, onclick: () => set('appearance.themeId', t.id) },
              h('i', { style: `background:${tok.background};border-color:${tok.border}` }, h('b', { style: `background:${tok.surface}` })),
              h('span', t.name)
            )
          })
        )
      )
    }
    root.replaceChildren(...parts)
  }
  draw()
  ctx.bus.on(CH_SETTINGS, draw)
  return { update: draw }
}
