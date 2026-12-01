// Background controls: reshuffle the generated background, keep one you like (the same favorites as
// Settings › Background), and switch the shape style.
import { h } from '../common/dom'
import { icons } from '../common/icons'
import { vx } from '../common/vx'
import { uid } from '@shared/random'
import { activeBackground } from '@shared/theme'
import type { BackgroundSettings, ShapeStyle } from '@shared/types'
import type { WidgetContext, WidgetHandle } from './api'
import { CH_SETTINGS } from './channels'
import './styles/browser.css'

type S = { favorites: boolean }

export const SHAPES: { value: ShapeStyle; label: string }[] = [
  { value: 'vertices', label: 'Vertices' },
  { value: 'circles', label: 'Circles' },
  { value: 'triangles', label: 'Triangles' },
  { value: 'hexagons', label: 'Hexagons' },
  { value: 'squares', label: 'Squares' },
  { value: 'lines', label: 'Lines' },
  { value: 'arcs', label: 'Arcs' },
  { value: 'blobs', label: 'Blobs' },
  { value: 'dots', label: 'Dots' },
  { value: 'topo', label: 'Topo' },
  { value: 'mixed', label: 'Mixed' }
]

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wbg')
  ctx.el.append(root)
  const set = (path: string, value: unknown) => {
    if (!ctx.preview) void vx.invoke('settings.set', path, value)
  }

  const draw = () => {
    const s = ctx.settings as S
    const a = ctx.appSettings()
    // A workspace with its own background is changed there; otherwise the global one.
    const ws = a.workspaces.find((w) => w.id === ctx.workspaceId())
    const bg = activeBackground(a, ctx.workspaceId())
    const setBg = (next: BackgroundSettings) => {
      if (ws?.background) set('workspaces', a.workspaces.map((w) => (w.id === ws.id ? { ...w, background: { ...w.background, style: next.style, seed: next.seed } } : w)))
      else set('background', next)
    }
    const generated = bg.kind === 'generated'
    const shuffles = generated || bg.kind === 'gradient'
    const shape = h('select.wk-input', { 'aria-label': 'Shape style', disabled: !generated }, ...SHAPES.map((x) => h('option', { value: x.value }, x.label))) as HTMLSelectElement
    shape.value = bg.style
    shape.addEventListener('change', () => setBg({ ...bg, style: shape.value as ShapeStyle }))
    const favs = a.backgroundFavorites
    const isFav = favs.some((f) => f.settings.seed === bg.seed && f.settings.style === bg.style)
    const row = h(
      'div.ctl',
      h('button.wk-btn.primary', { type: 'button', disabled: !shuffles, onclick: () => setBg({ ...bg, seed: Math.floor(Math.random() * 2 ** 31) }) }, h('span', { html: icons.shuffle }), 'Shuffle'),
      h(
        'button.wk-btn',
        {
          type: 'button',
          disabled: !generated || isFav,
          title: isFav ? 'Already saved' : 'Save this background',
          onclick: () => set('backgroundFavorites', [...favs, { id: uid('bg'), name: `${SHAPES.find((x) => x.value === bg.style)?.label ?? 'Background'} ${favs.length + 1}`, settings: { ...bg } }].slice(-24))
        },
        h('span', { html: isFav ? icons.starFilled : icons.star }),
        isFav ? 'Saved' : 'Keep'
      ),
      shape
    )
    const parts: HTMLElement[] = [row]
    if (!shuffles) parts.push(h('div.wk-sub', `Your background is ${bg.kind === 'image' ? 'an image' : 'a solid color'}. Shuffle works with shapes and gradients (Settings › Background).`))
    if (s.favorites && favs.length) {
      parts.push(
        h(
          'div.favs',
          ...favs.map((f) =>
            h(
              `button.fav${f.settings.seed === bg.seed && f.settings.style === bg.style ? '.on' : ''}`,
              { type: 'button', title: f.name, onclick: () => setBg({ ...(f.settings as BackgroundSettings) }) },
              f.name
            )
          )
        )
      )
    }
    root.replaceChildren(...parts)
  }
  draw()
  ctx.bus.on(CH_SETTINGS, draw)
  return { update: draw }
}
