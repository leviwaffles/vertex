// Bookmarks folder: any bookmark folder as a list or a grid. The folder is picked in the widget
// (a menu of every folder), remembered per widget.
import { h } from '../common/dom'
import { icons } from '../common/icons'
import { vx } from '../common/vx'
import { faviconEl } from '../common/favicon'
import type { BookmarkNode } from '@shared/types'
import type { WidgetContext, WidgetHandle } from './api'
import './styles/browser.css'

type S = { look: 'list' | 'grid' }

const SAMPLE: BookmarkNode = {
  id: 'root',
  title: 'Bookmarks bar',
  type: 'folder',
  children: [
    { id: '1', title: 'Wikipedia', url: 'https://www.wikipedia.org', type: 'bookmark' },
    { id: '2', title: 'GitHub', url: 'https://github.com', type: 'bookmark' },
    { id: '3', title: 'MDN Web Docs', url: 'https://developer.mozilla.org', type: 'bookmark' },
    { id: '4', title: 'Hacker News', url: 'https://news.ycombinator.com', type: 'bookmark' }
  ]
} as BookmarkNode

function folders(n: BookmarkNode, depth = 0, out: { node: BookmarkNode; depth: number }[] = []) {
  if (n.type === 'folder') {
    out.push({ node: n, depth })
    for (const c of n.children ?? []) folders(c, depth + 1, out)
  }
  return out
}
const find = (n: BookmarkNode, id: string): BookmarkNode | null => (n.id === id ? n : (n.children ?? []).reduce<BookmarkNode | null>((a, c) => a ?? find(c, id), null))

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wbook')
  ctx.el.append(root)
  let tree: BookmarkNode | null = null
  let folderId: string | null = null
  let path: string[] = []

  const draw = () => {
    if (!tree) return
    const s = ctx.settings as S
    const base = (folderId && find(tree, folderId)) || tree.children?.find((c) => c.type === 'folder') || tree
    const cur = path.length ? (find(base, path[path.length - 1]) ?? base) : base
    const sel = h('select.wk-input.grow', { 'aria-label': 'Bookmark folder' }, ...folders(tree).filter((f) => f.depth > 0).map((f) => h('option', { value: f.node.id }, `${' '.repeat(Math.max(0, f.depth - 1))}${f.node.title || 'Folder'}`))) as HTMLSelectElement
    // A board's folder may be the root itself, or gone: name it rather than show a blank box.
    if (![...sel.options].some((o) => o.value === base.id)) sel.prepend(h('option', { value: base.id }, base.title || 'Bookmarks'))
    sel.value = base.id
    sel.addEventListener('change', () => {
      folderId = sel.value
      path = []
      ctx.data.set({ folderId })
      draw()
    })
    const head = h('div.wk-head', path.length ? h('button.wk-icon', { type: 'button', 'aria-label': 'Up a folder', html: icons.back, onclick: () => (path.pop(), draw()) }) : null, sel)
    const kids = cur.children ?? []
    const color = ctx.theme().accents.roles.siteIcons
    const app = ctx.appSettings()
    const items = kids.map((k) =>
      k.type === 'folder'
        ? h(`button.wk-row.bm.fold`, { type: 'button', onclick: () => (path.push(k.id), draw()) }, h('span.fi', { html: icons.folder }), h('span.t', k.title || 'Folder'), h('span.s', String(k.children?.length ?? 0)))
        : h('a.wk-row.bm', { href: k.url!, title: k.url }, faviconEl(k.url!, undefined, app, color, s.look === 'grid' ? 20 : 14), h('span.t', k.title || k.url!))
    )
    root.className = `wbook ${s.look}`
    root.replaceChildren(head, kids.length ? h(s.look === 'grid' ? 'div.bgrid' : 'div.wk-list', ...items) : h('div.wk-sub.pad', 'This folder is empty'))
    ctx.state.ready()
  }

  const load = async () => {
    try {
      tree = ctx.preview ? SAMPLE : await vx.invoke('bookmarks.tree')
      const saved = ctx.preview ? null : await ctx.data.get<{ folderId?: string }>()
      folderId = saved?.folderId ?? null
      draw()
    } catch {
      ctx.state.error('Couldn’t read your bookmarks', () => void load())
    }
  }
  void load()
  const off = vx.on('bookmarks', (t) => {
    tree = t
    draw()
  })
  return { update: draw, unmount: off }
}
