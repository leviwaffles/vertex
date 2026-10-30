// Bookmarks manager: folder tree, search, add/edit/delete, drag to reorder or move into folders.
import { vx } from '../../common/vx'
import { bootTheme } from '../../common/theme'
import { h, clear, debounce } from '../../common/dom'
import { icons } from '../../common/icons'
import { faviconEl } from '../../common/favicon'
import { pageHeader } from '../../common/pagekit'
import type { BookmarkNode, Settings } from '@shared/types'
import type { ResolvedTheme } from '@shared/theme'
import { displayUrl } from '@shared/url'

const app = document.getElementById('app')!
let tree: BookmarkNode
let folderId = 'bar'
let query = ''
let favs: Record<string, string> = {}
let settings: Settings
let theme: ResolvedTheme
let dragId: string | null = null

const side = h('nav.bm-tree', { 'aria-label': 'Folders' })
const list = h('div.bm-list')
const search = h('input.input', { type: 'search', placeholder: 'Search bookmarks', 'aria-label': 'Search bookmarks' }) as HTMLInputElement
const title = h('h2.bm-title')

function find(id: string, n: BookmarkNode = tree): BookmarkNode | null {
  if (n.id === id) return n
  for (const c of n.children ?? []) {
    const r = find(id, c)
    if (r) return r
  }
  return null
}

function all(n: BookmarkNode = tree, out: BookmarkNode[] = []): BookmarkNode[] {
  for (const c of n.children ?? []) {
    if (c.type === 'bookmark') out.push(c)
    else all(c, out)
  }
  return out
}

function renderTree(): void {
  clear(side)
  const walk = (n: BookmarkNode, depth: number) => {
    if (n.type !== 'folder') return
    if (n.id !== 'root') {
      const el = h(`button.folder${n.id === folderId && !query ? '.on' : ''}`, { style: `padding-left:${10 + (depth - 1) * 14}px`, onclick: () => {
        folderId = n.id
        query = ''
        search.value = ''
        render()
      } }, h('span', { html: icons.folder }), h('span.name', n.title))
      el.addEventListener('dragover', (e) => {
        if (dragId && dragId !== n.id) {
          e.preventDefault()
          el.classList.add('drop')
        }
      })
      el.addEventListener('dragleave', () => el.classList.remove('drop'))
      el.addEventListener('drop', (e) => {
        e.preventDefault()
        el.classList.remove('drop')
        if (dragId) void vx.invoke('bookmarks.move', dragId, n.id, 9999)
      })
      side.append(el)
    }
    n.children?.forEach((c) => walk(c, depth + 1))
  }
  walk(tree, 0)
}

function item(n: BookmarkNode, index: number): HTMLElement {
  const isFolder = n.type === 'folder'
  const el = h('div.li', { draggable: query ? 'false' : 'true' })
  const icon = isFolder ? h('span', { html: icons.folder, style: 'width:16px;height:16px;color:var(--text-2);display:grid' }) : faviconEl(n.url!, favs[n.url!], settings, theme.accents.roles.siteIcons)
  const main = isFolder
    ? h('button.main.link-like', { onclick: () => ((folderId = n.id), render()) }, h('div.t', n.title), h('div.s', `${n.children?.length ?? 0} items`))
    : h('a.main', { href: n.url, title: n.url }, h('div.t', n.title || n.url), h('div.s', displayUrl(n.url!)))
  const acts = h(
    'div.acts',
    h('button.icon-btn', { title: 'Edit', html: icons.settings, onclick: () => edit(n, el) }),
    h('button.icon-btn', { title: 'Delete', html: icons.trash, onclick: () => vx.invoke('bookmarks.remove', n.id) })
  )
  if (!isFolder) acts.prepend(h('button.icon-btn', { title: 'Open in new tab', html: icons.external, onclick: () => vx.invoke('tab.open', n.url!, { background: true }) }))
  el.append(h('span.grip', { html: icons.drag }), icon, main, acts)
  el.addEventListener('dragstart', (e) => {
    dragId = n.id
    e.dataTransfer!.effectAllowed = 'move'
    el.classList.add('dragging')
  })
  el.addEventListener('dragend', () => {
    dragId = null
    el.classList.remove('dragging')
  })
  el.addEventListener('dragover', (e) => {
    if (!dragId || dragId === n.id) return
    e.preventDefault()
    el.classList.add(isFolder ? 'drop-into' : 'drop-before')
  })
  el.addEventListener('dragleave', () => el.classList.remove('drop-into', 'drop-before'))
  el.addEventListener('drop', (e) => {
    e.preventDefault()
    el.classList.remove('drop-into', 'drop-before')
    if (!dragId) return
    if (isFolder) void vx.invoke('bookmarks.move', dragId, n.id, 9999)
    else void vx.invoke('bookmarks.move', dragId, folderId, index)
  })
  return el
}

function edit(n: BookmarkNode, el: HTMLElement): void {
  const t = h('input.input', { value: n.title, placeholder: 'Name' }) as HTMLInputElement
  const u = n.type === 'bookmark' ? (h('input.input', { value: n.url, placeholder: 'URL' }) as HTMLInputElement) : null
  const form = h('form.edit-row', t, u, h('button.btn.small.primary', { type: 'submit' }, 'Save'), h('button.btn.small', { type: 'button', onclick: () => render() }, 'Cancel'))
  form.addEventListener('submit', (e) => {
    e.preventDefault()
    void vx.invoke('bookmarks.update', n.id, { title: t.value, url: u?.value })
  })
  el.replaceWith(h('div.li', form))
  t.select()
}

async function addItem(type: 'folder' | 'bookmark'): Promise<void> {
  const target = query ? 'other' : folderId
  if (type === 'folder') {
    await vx.invoke('bookmarks.add', target, { type: 'folder', title: 'New folder' })
    return
  }
  const id = await vx.invoke('bookmarks.add', target, { type: 'bookmark', title: 'New bookmark', url: 'https://' })
  setTimeout(() => {
    const n = find(id)
    const el = [...list.querySelectorAll('.li')].pop() as HTMLElement | undefined
    if (n && el) edit(n, el)
  }, 120)
}

function render(): void {
  renderTree()
  clear(list)
  let items: BookmarkNode[]
  if (query) {
    const q = query.toLowerCase()
    items = all().filter((b) => b.title.toLowerCase().includes(q) || b.url!.toLowerCase().includes(q))
    title.textContent = `Results for “${query}”`
  } else {
    const f = find(folderId) ?? find('bar')!
    folderId = f.id
    items = f.children ?? []
    title.textContent = f.title
  }
  if (!items.length) {
    list.append(h('div.empty-state', query ? 'No bookmarks match' : 'This folder is empty. Press Ctrl+D on any page to bookmark it.'))
    return
  }
  const box = h('div.list')
  items.forEach((n, i) => box.append(item(n, i)))
  list.append(box)
}

async function loadFavicons(): Promise<void> {
  favs = await vx.invoke('favicon.get', all().map((b) => b.url!).slice(0, 500))
}

async function main(): Promise<void> {
  const st = await bootTheme((s, t) => {
    settings = s.settings
    theme = t
    if (tree) render()
  })
  settings = st.settings
  tree = await vx.invoke('bookmarks.tree')
  await loadFavicons()
  app.append(
    h(
      'div.page.wide',
      pageHeader('Bookmarks', theme, h('div.search-box', h('span', { html: icons.search }), search)),
      h(
        'div.bm-layout',
        side,
        h('div', h('div.toolbar-row', title, h('div.grow'), h('button.btn.small', { onclick: () => addItem('folder') }, 'New folder'), h('button.btn.small.primary', { onclick: () => addItem('bookmark') }, 'Add bookmark')), list)
      )
    )
  )
  search.addEventListener('input', debounce(() => {
    query = search.value.trim()
    render()
  }, 120))
  vx.on('bookmarks', (t) => {
    tree = t
    render()
  })
  render()
}

void main()
