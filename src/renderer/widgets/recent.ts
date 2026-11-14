// Recently closed tabs, newest first.
import { h } from '../common/dom'
import { faviconEl } from '../common/favicon'
import type { WidgetContext, WidgetHandle } from './api'
import { CH_APPDATA } from './channels'

type S = { count: number }

export function mount(ctx: WidgetContext): WidgetHandle {
  const list = h('div.recent', { role: 'list' })
  ctx.el.append(list)
  const draw = () => {
    const data = ctx.app()
    const items = data.recentlyClosed.slice(0, (ctx.settings as S).count)
    if (!items.length) {
      list.replaceChildren()
      ctx.state.empty('Nothing closed yet')
      return
    }
    ctx.state.ready()
    const s = ctx.appSettings()
    const color = ctx.theme().accents.roles.siteIcons
    list.replaceChildren(
      ...items.map((r) => h('a.rc', { href: r.url, title: r.url, role: 'listitem' }, faviconEl(r.url, r.favicon ?? data.favicons[r.url], s, color, 14), h('span', r.title || r.url)))
    )
  }
  draw()
  ctx.bus.on(CH_APPDATA, draw)
  return { update: draw, theme: draw }
}
