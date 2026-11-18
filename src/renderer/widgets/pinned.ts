// Pinned sites as a grid, a list or a dock. Sites come from the workspace's pinned list (shared with
// Settings › New Tab and the rest of Vertex), or from this widget's own list, which can have folders.
// Any site can have its own icon and name. Right-click a site to edit it.
import { h } from '../common/dom'
import { icons } from '../common/icons'
import { vx } from '../common/vx'
import { faviconEl } from '../common/favicon'
import { uid } from '@shared/random'
import type { PinnedSite } from '@shared/types'
import type { WidgetContext, WidgetHandle } from './api'
import { CH_APPDATA, CH_SETTINGS } from './channels'
import './styles/browser.css'

type S = { labels: boolean; look: 'grid' | 'list' | 'dock'; source: 'workspace' | 'own' }

interface Site {
  id: string
  title: string
  url: string
}
interface Folder {
  id: string
  title: string
  folder: true
  children: Site[]
}
type Item = Site | Folder
interface Data {
  own: Item[]
  /** Custom icon (data URL) and name per site id, for either source. */
  looks: Record<string, { icon?: string; title?: string }>
}

const isFolder = (i: Item): i is Folder => (i as Folder).folder === true
/** Small stable hash, so each site keeps the same monogram color. */
const hashOf = (t: string) => [...t].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7)
const ICON_PX = 64

/** Shrink a chosen image to a small square PNG data URL (kept in the widget's data). */
async function iconFromFile(file: File): Promise<string> {
  if (file.size > 5_000_000) throw new Error('That image is too large')
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image()
      i.onload = () => res(i)
      i.onerror = () => rej(new Error('That isn’t an image Vertex can read'))
      i.src = url
    })
    const c = document.createElement('canvas')
    c.width = c.height = ICON_PX
    const g = c.getContext('2d')!
    const s = Math.min(img.width, img.height)
    g.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, ICON_PX, ICON_PX)
    return c.toDataURL('image/png')
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** A one-line question in a small dialog (Electron has no window.prompt). Resolves null on cancel. */
function askText(title: string, value: string, note = ''): Promise<string | null> {
  return new Promise((resolve) => {
    const dlg = h('dialog.card.w-dialog') as HTMLDialogElement
    const input = h('input.input', { value, 'aria-label': title, maxlength: '40' }) as HTMLInputElement
    let answer: string | null = null
    const form = h('form.add-form', h('h3', title), input, note ? h('div.wk-sub', note) : null, h('div.row', h('button.btn', { type: 'button', onclick: () => dlg.close() }, 'Cancel'), h('button.btn.primary', { type: 'submit' }, 'OK')))
    form.addEventListener('submit', (e) => {
      e.preventDefault()
      answer = input.value
      dlg.close()
    })
    dlg.append(form)
    dlg.addEventListener('close', () => {
      dlg.remove()
      resolve(answer)
    })
    document.body.append(dlg)
    dlg.showModal()
    input.select()
  })
}

export function mount(ctx: WidgetContext): WidgetHandle {
  const grid = h('div.pinned')
  ctx.el.append(grid)
  let data: Data = { own: [], looks: {} }
  let openFolder: string | null = null
  const s = () => ctx.settings as S

  const workspace = () => {
    const a = ctx.appSettings()
    return a.workspaces.find((w) => w.id === ctx.workspaceId()) ?? a.workspaces[0]
  }
  const saveWorkspace = (list: PinnedSite[]) => {
    const a = ctx.appSettings()
    const id = workspace().id
    void vx.invoke('settings.set', 'workspaces', a.workspaces.map((w) => (w.id === id ? { ...w, pinned: list } : w)))
  }
  const saveData = () => {
    ctx.data.set(data)
    draw()
  }

  /** The list shown: workspace sites, or this widget's own items. */
  const items = (): Item[] => (s().source === 'own' ? data.own : workspace().pinned)

  const removeSite = (id: string) => {
    if (s().source === 'own') {
      data.own = data.own.filter((x) => x.id !== id).map((x) => (isFolder(x) ? { ...x, children: x.children.filter((c) => c.id !== id) } : x))
      delete data.looks[id]
      saveData()
    } else saveWorkspace(workspace().pinned.filter((x) => x.id !== id))
  }

  const edit = (p: Site | null, inFolder: string | null) => {
    const own = s().source === 'own'
    const look = p ? (data.looks[p.id] ?? {}) : {}
    let icon = look.icon ?? ''
    const dlg = h('dialog.card.w-dialog') as HTMLDialogElement
    const url = h('input.input', { value: p?.url ?? '', placeholder: 'https://example.com', 'aria-label': 'Address' }) as HTMLInputElement
    const title = h('input.input', { value: look.title ?? p?.title ?? '', placeholder: 'Name', 'aria-label': 'Name' }) as HTMLInputElement
    const folders = data.own.filter(isFolder)
    const folderSel = own
      ? (h('select.input', { 'aria-label': 'Folder' }, h('option', { value: '' }, 'No folder'), ...folders.map((f) => h('option', { value: f.id }, f.title)), h('option', { value: '__new' }, 'New folder…')) as HTMLSelectElement)
      : null
    if (folderSel) folderSel.value = inFolder ?? ''
    const preview = h('span.pv')
    const showIcon = () => {
      preview.replaceChildren(icon ? h('img', { src: icon, alt: '' }) : h('span.wk-sub', 'Site icon'))
      clearIcon.hidden = !icon
    }
    const file = h('input', { type: 'file', accept: 'image/*', hidden: true }) as HTMLInputElement
    const pick = h('button.btn.small', { type: 'button', onclick: () => file.click() }, 'Choose icon…')
    const clearIcon = h('button.btn.small.ghost', { type: 'button', onclick: () => ((icon = ''), showIcon()) }, 'Use site icon')
    const err = h('div.wk-sub.err')
    file.addEventListener('change', async () => {
      const f = file.files?.[0]
      if (!f) return
      try {
        icon = await iconFromFile(f)
        showIcon()
      } catch (e) {
        err.textContent = e instanceof Error ? e.message : 'Couldn’t use that image'
      }
    })
    const form = h(
      'form.add-form',
      h('h3', p ? 'Edit site' : 'Add a site'),
      url,
      title,
      h('div.iconrow', preview, pick, clearIcon, file),
      folderSel,
      err,
      h('div.row', h('button.btn', { type: 'button', onclick: () => dlg.close() }, 'Cancel'), h('button.btn.primary', { type: 'submit' }, 'Save'))
    )
    showIcon()
    form.addEventListener('submit', async (e) => {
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
      const id = p?.id ?? uid('p')
      const site: Site = { id, url: parsed.href, title: name }
      data.looks = { ...data.looks, [id]: { ...(icon ? { icon } : {}) } }
      if (!icon) delete data.looks[id]
      if (own) {
        let target = folderSel!.value
        if (target === '__new') {
          const fname = (await askText('New folder', ''))?.trim()
          if (!fname) return
          const f: Folder = { id: uid('f'), title: fname.slice(0, 40), folder: true, children: [] }
          data.own = [...data.own, f]
          target = f.id
        }
        // Take it out of wherever it was, then put it where it goes.
        let list = data.own.filter((x) => x.id !== id).map((x) => (isFolder(x) ? { ...x, children: x.children.filter((c) => c.id !== id) } : x))
        if (target) list = list.map((x) => (isFolder(x) && x.id === target ? { ...x, children: [...x.children, site] } : x))
        else {
          const at = data.own.findIndex((x) => x.id === id)
          list.splice(at < 0 ? list.length : at, 0, site)
        }
        data.own = list
        saveData()
      } else {
        const list = workspace().pinned
        saveWorkspace(p ? list.map((x) => (x.id === p.id ? { ...x, url: parsed.href, title: name } : x)) : [...list, site])
        ctx.data.set(data)
      }
      dlg.close()
    })
    url.addEventListener('input', () => url.setCustomValidity(''))
    dlg.append(form)
    dlg.addEventListener('close', () => dlg.remove())
    document.body.append(dlg)
    dlg.showModal()
    url.focus()
  }

  const iconFor = (p: Site, px: number) => {
    const custom = data.looks[p.id]?.icon
    if (custom) return h('span.ic', h('img.custom', { src: custom, alt: '' }))
    const fav = ctx.app().favicons[p.url]
    if (fav) return h('span.ic', faviconEl(p.url, fav, ctx.appSettings(), ctx.theme().accents.roles.siteIcons, px))
    return h(`span.ic.mono.tone${(hashOf(p.url) % 3) + 1}`, (p.title || p.url.replace(/^https?:\/\/(www\.)?/, '')).trim().charAt(0).toUpperCase() || '•')
  }

  const siteTile = (p: Site, folder: string | null) => {
    const name = data.looks[p.id]?.title || p.title
    const tile = h(
      'a.tile',
      {
        href: p.url,
        title: `${name}\n${p.url}`,
        oncontextmenu: (e: MouseEvent) => {
          e.preventDefault()
          edit(p, folder)
        }
      },
      iconFor(p, 24),
      h('span.name', name),
      s().look === 'list' ? h('span.url', p.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')) : null
    )
    tile.append(
      h('button.x', {
        type: 'button',
        title: 'Remove',
        'aria-label': `Remove ${name}`,
        html: icons.close,
        onclick: (e: MouseEvent) => {
          e.preventDefault()
          e.stopPropagation()
          removeSite(p.id)
        }
      })
    )
    return tile
  }

  const folderTile = (f: Folder) =>
    h(
      'a.tile.folder',
      {
        href: '#',
        title: f.title,
        onclick: (e: MouseEvent) => {
          e.preventDefault()
          openFolder = f.id
          draw()
        },
        oncontextmenu: async (e: MouseEvent) => {
          e.preventDefault()
          const name = await askText('Folder name', f.title, 'Leave it empty to remove the folder (its sites stay).')
          if (name === null) return
          data.own = name.trim()
            ? data.own.map((x) => (x.id === f.id ? { ...x, title: name.trim().slice(0, 40) } : x))
            : data.own.flatMap((x) => (x.id === f.id && isFolder(x) ? x.children : [x]))
          saveData()
        }
      },
      h('span.ic.fold', ...f.children.slice(0, 4).map((c) => h('i', iconFor(c, 12)))),
      h('span.name', f.title)
    )

  const addTile = () =>
    h(
      'a.tile.add',
      {
        href: '#',
        onclick: (e: MouseEvent) => {
          e.preventDefault()
          edit(null, openFolder)
        }
      },
      h('span.ic', { html: icons.plus }),
      h('span.name', 'Add site')
    )

  const draw = () => {
    const look = s().look
    grid.className = `pinned ${look}${s().labels ? '' : ' no-labels'}`
    const list = items()
    const folder = openFolder ? (data.own.find((x) => x.id === openFolder && isFolder(x)) as Folder | undefined) : undefined
    if (openFolder && (!folder || s().source !== 'own')) openFolder = null
    const tiles: HTMLElement[] = []
    if (folder) {
      tiles.push(h('button.back', { type: 'button', onclick: () => ((openFolder = null), draw()) }, h('span', { html: icons.back }), folder.title))
      for (const c of folder.children) tiles.push(siteTile(c, folder.id))
    } else {
      for (const it of list) tiles.push(isFolder(it) ? folderTile(it) : siteTile(it, null))
    }
    tiles.push(addTile())
    grid.replaceChildren(...tiles)
  }

  void (async () => {
    const saved = ctx.preview ? null : await ctx.data.get<Data>()
    if (saved && typeof saved === 'object') data = { own: Array.isArray(saved.own) ? saved.own : [], looks: saved.looks && typeof saved.looks === 'object' ? saved.looks : {} }
    draw()
  })()
  ctx.data.watch<Data>((v) => {
    if (v && typeof v === 'object') {
      data = { own: v.own ?? [], looks: v.looks ?? {} }
      draw()
    }
  })
  draw()
  ctx.bus.on(CH_SETTINGS, draw)
  ctx.bus.on(CH_APPDATA, draw)
  return { update: draw, theme: draw }
}
