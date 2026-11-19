// Reading list: pages saved for later from a page's right-click menu ("Save to reading list"), the
// command palette, or the + here. The list lives in Vertex (main), so every new tab shows the same one.
import { h, relTime } from '../common/dom'
import { icons } from '../common/icons'
import { vx } from '../common/vx'
import { faviconEl } from '../common/favicon'
import type { ReadingItem } from '@shared/ipc'
import type { WidgetContext, WidgetHandle } from './api'
import { ask } from './lib-form'
import { host } from './lib-ui'
import './styles/focus.css'

type S = { show: 'unread' | 'all'; markOnOpen: boolean }

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wread')
  ctx.el.append(root)
  let items: ReadingItem[] = []
  const s = () => ctx.settings as S

  const add = async () => {
    const r = await ask('Save a page for later', [{ key: 'url', label: 'Address', type: 'text', value: '', max: 2000, required: true, placeholder: 'https://example.com/article' }], { ok: 'Save' })
    let url = r?.url?.trim()
    if (!url) return
    if (!/^https?:\/\//i.test(url)) url = `https://${url}`
    try {
      new URL(url)
    } catch {
      return
    }
    await vx.invoke('reading.add', url, '')
  }

  const draw = () => {
    const list = items.filter((x) => s().show === 'all' || !x.readAt)
    const unread = items.filter((x) => !x.readAt).length
    const head = h('div.wk-head', h('span.grow.wk-sub', unread ? `${unread} to read` : 'All caught up'), h('button.wk-icon', { type: 'button', title: 'Save a page', 'aria-label': 'Save a page', html: icons.plus, onclick: () => void add() }))
    if (!list.length) {
      root.replaceChildren(head, h('div.hempty', h('div.wk-sub', items.length ? 'Nothing unread.' : 'Right-click a page and choose “Save to reading list”.')))
      return
    }
    const app = ctx.appSettings()
    const color = ctx.theme().accents.roles.siteIcons
    root.replaceChildren(
      head,
      h(
        'div.wk-list',
        ...list.map((x) =>
          h(
            `div.rrow${x.readAt ? '.read' : ''}`,
            h(
              'a.wk-row',
              {
                href: x.url,
                title: `${x.title}\n${x.url}`,
                onclick: (e: MouseEvent) => {
                  if (s().markOnOpen && !x.readAt && !ctx.preview) void vx.invoke('reading.mark', x.id, true)
                  if (ctx.preview) e.preventDefault()
                }
              },
              faviconEl(x.url, undefined, app, color, 16),
              h('span.t', x.title || host(x.url)),
              h('span.s', `${host(x.url)} · ${relTime(x.addedAt)}`)
            ),
            h(
              'span.racts',
              h('button.wk-icon', { type: 'button', title: x.readAt ? 'Mark unread' : 'Mark read', 'aria-label': x.readAt ? `Mark “${x.title}” unread` : `Mark “${x.title}” read`, html: x.readAt ? icons.undo : icons.check, onclick: () => !ctx.preview && void vx.invoke('reading.mark', x.id, !x.readAt) }),
              h('button.wk-icon', { type: 'button', title: 'Remove', 'aria-label': `Remove “${x.title}”`, html: icons.trash, onclick: () => !ctx.preview && void vx.invoke('reading.remove', x.id) })
            )
          )
        )
      )
    )
  }

  if (ctx.preview) {
    const t = Date.now()
    items = [
      { id: 'a', url: 'https://en.wikipedia.org/wiki/Tessellation', title: 'Tessellation', addedAt: t - 3600_000 },
      { id: 'b', url: 'https://www.example.com/long-read', title: 'A long read for the weekend', addedAt: t - 86400_000 * 2 }
    ]
    draw()
    return { update: draw }
  }
  if (ctx.private) {
    ctx.state.empty('Hidden in private windows')
    return {}
  }
  ctx.state.loading()
  void vx.invoke('reading.list').then((l) => {
    items = l
    ctx.state.ready()
    draw()
  }, () => ctx.state.error('Couldn’t load your reading list.'))
  const off = vx.on('reading', (l) => {
    items = l
    draw()
  })
  return { update: draw, unmount: off }
}
