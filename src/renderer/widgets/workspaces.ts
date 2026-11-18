// Workspace switcher: your workspaces as buttons; the current one is marked.
import { h } from '../common/dom'
import { findPalette } from '@shared/theme'
import type { WidgetContext, WidgetHandle } from './api'
import { CH_SETTINGS } from './channels'
import './styles/browser.css'

type S = { look: 'row' | 'list' }

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wws')
  ctx.el.append(root)
  const draw = () => {
    const s = ctx.settings as S
    const ws = ctx.appSettings().workspaces
    const cur = ctx.workspaceId()
    root.className = `wws ${s.look}`
    root.replaceChildren(
      ...ws.map((w, i) =>
        h(
          `button.ws${w.id === cur ? '.on' : ''}`,
          {
            type: 'button',
            'aria-pressed': String(w.id === cur),
            title: `${w.name} (Ctrl+Alt+${i + 1})`,
            onclick: () => {
              if (!ctx.preview && w.id !== cur) void ctx.sys('workspace.switch', w.id)
            }
          },
          h('i.dot', { style: `background:${findPalette(ctx.appSettings(), w.paletteId).accents[0]}` }),
          h('span.n', w.name)
        )
      )
    )
  }
  draw()
  ctx.bus.on(CH_SETTINGS, draw)
  return { update: draw }
}
