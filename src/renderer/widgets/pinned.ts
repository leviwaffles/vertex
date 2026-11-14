// Pinned sites: the current workspace's pinned list (the same list Settings › New Tab edits), as
// favicon tiles, with add / edit (right-click) / remove.
import { h } from '../common/dom'
import { icons } from '../common/icons'
import { vx } from '../common/vx'
import { faviconEl } from '../common/favicon'
import { uid } from '@shared/random'
import type { PinnedSite } from '@shared/types'
import type { WidgetContext, WidgetHandle } from './api'
import { CH_APPDATA, CH_SETTINGS } from './channels'

type S = { labels: boolean }

/** Small stable hash, so each site keeps the same monogram color. */
const hashOf = (t: string) => [...t].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7)

export function mount(ctx: WidgetContext): WidgetHandle {
  const grid = h('div.pinned')
  ctx.el.append(grid)

  const workspace = () => {
    const s = ctx.appSettings()
    return s.workspaces.find((w) => w.id === ctx.workspaceId()) ?? s.workspaces[0]
  }

  const save = (list: PinnedSite[]) => {
    const s = ctx.appSettings()
    const id = workspace().id
    void vx.invoke(
      'settings.set',
      'workspaces',
      s.workspaces.map((w) => (w.id === id ? { ...w, pinned: list } : w))
    )
  }

  const edit = (p: PinnedSite | null) => {
    const dlg = h('dialog.card.w-dialog') as HTMLDialogElement
    const url = h('input.input', { value: p?.url ?? '', placeholder: 'https://example.com', 'aria-label': 'Address' }) as HTMLInputElement
    const title = h('input.input', { value: p?.title ?? '', placeholder: 'Name', 'aria-label': 'Name' }) as HTMLInputElement
    const form = h(
      'form.add-form',
      h('h3', p ? 'Edit site' : 'Add a pinned site'),
      url,
      title,
      h('div.row', h('button.btn', { type: 'button', onclick: () => dlg.close() }, 'Cancel'), h('button.btn.primary', { type: 'submit' }, 'Save'))
    )
    form.addEventListener('submit', (e) => {
      e.preventDefault()
      let u = url.value.trim()
      if (!u) return
      if (!/^[a-z]+:\/\//i.test(u)) u = 'https://' + u
      let parsed: URL
      try {
        parsed = new URL(u)
        if (!/^https?:$/.test(parsed.protocol)) throw new Error('scheme')
      } catch {
        url.setCustomValidity('Enter a web address (https://…)')
        url.reportValidity()
        return
      }
      const name = title.value.trim() || parsed.hostname.replace(/^www\./, '')
      const list = workspace().pinned
      save(p ? list.map((x) => (x.id === p.id ? { ...x, url: parsed.href, title: name } : x)) : [...list, { id: uid('p'), url: parsed.href, title: name }])
      dlg.close()
    })
    url.addEventListener('input', () => url.setCustomValidity(''))
    dlg.append(form)
    dlg.addEventListener('close', () => dlg.remove())
    document.body.append(dlg)
    dlg.showModal()
    url.focus()
  }

  const draw = () => {
    const s = ctx.appSettings()
    const data = ctx.app()
    const ws = workspace()
    grid.classList.toggle('no-labels', !(ctx.settings as S).labels)
    const tiles: HTMLElement[] = []
    for (const p of ws.pinned) {
      // A site you haven't visited yet has no icon: show a monogram tinted with one of your accents.
      const icon = data.favicons[p.url]
      const ic = icon
        ? h('span.ic', faviconEl(p.url, icon, s, ctx.theme().accents.roles.siteIcons, 24))
        : h(`span.ic.mono.tone${(hashOf(p.url) % 3) + 1}`, (p.title || p.url.replace(/^https?:\/\/(www\.)?/, '')).trim().charAt(0).toUpperCase() || '•')
      const tile = h(
        'a.tile',
        {
          href: p.url,
          title: `${p.title}\n${p.url}`,
          oncontextmenu: (e: MouseEvent) => {
            e.preventDefault()
            edit(p)
          }
        },
        ic,
        h('span.name', p.title)
      )
      tile.append(
        h('button.x', {
          type: 'button',
          title: 'Remove',
          'aria-label': `Remove ${p.title}`,
          html: icons.close,
          onclick: (e: MouseEvent) => {
            e.preventDefault()
            e.stopPropagation()
            save(ws.pinned.filter((x) => x.id !== p.id))
          }
        })
      )
      tiles.push(tile)
    }
    tiles.push(
      h(
        'a.tile.add',
        {
          href: '#',
          onclick: (e: MouseEvent) => {
            e.preventDefault()
            edit(null)
          }
        },
        h('span.ic', { html: icons.plus }),
        h('span.name', 'Add site')
      )
    )
    grid.replaceChildren(...tiles)
  }

  draw()
  ctx.bus.on(CH_SETTINGS, draw)
  ctx.bus.on(CH_APPDATA, draw)
  return { update: draw, theme: draw }
}
