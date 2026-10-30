// Bookmarks: a folder tree in bookmarks.json with a "Bookmarks bar" and "Other bookmarks" root.
import type { BookmarkNode } from '@shared/types'
import { uid } from '@shared/random'
import { JsonStore, dataPath } from './store'
import { broadcast } from './ipc'

function fresh(): BookmarkNode {
  const now = Date.now()
  return {
    id: 'root',
    type: 'folder',
    title: 'Bookmarks',
    createdAt: now,
    children: [
      { id: 'bar', type: 'folder', title: 'Bookmarks bar', children: [], createdAt: now },
      { id: 'other', type: 'folder', title: 'Other bookmarks', children: [], createdAt: now }
    ]
  }
}

function clean(n: unknown, depth = 0): BookmarkNode | null {
  if (!n || typeof n !== 'object' || depth > 40) return null
  const o = n as Record<string, unknown>
  if (typeof o.id !== 'string' || typeof o.title !== 'string') return null
  if (o.type === 'bookmark') {
    if (typeof o.url !== 'string') return null
    return { id: o.id, type: 'bookmark', title: o.title, url: o.url, createdAt: Number(o.createdAt) || Date.now() }
  }
  const children = Array.isArray(o.children) ? o.children.map((c) => clean(c, depth + 1)).filter((c): c is BookmarkNode => !!c) : []
  return { id: o.id, type: 'folder', title: o.title, children, createdAt: Number(o.createdAt) || Date.now() }
}

let store: JsonStore<BookmarkNode>

export function initBookmarks(): void {
  store = new JsonStore(dataPath('bookmarks.json'), (raw) => {
    const t = clean(raw)
    if (!t || t.id !== 'root' || !t.children?.some((c) => c.id === 'bar')) return fresh()
    return t
  })
}

export const tree = () => store.data

function changed(): void {
  store.save()
  broadcast('bookmarks', store.data)
}

function find(id: string, node = store.data, parent: BookmarkNode | null = null): { node: BookmarkNode; parent: BookmarkNode | null } | null {
  if (node.id === id) return { node, parent }
  for (const c of node.children ?? []) {
    const r = find(id, c, node)
    if (r) return r
  }
  return null
}

export function walk(fn: (n: BookmarkNode, path: string[]) => void, node = store.data, path: string[] = []): void {
  fn(node, path)
  for (const c of node.children ?? []) walk(fn, c, node.id === 'root' ? path : [...path, node.title])
}

export function addBookmark(parentId: string, n: { title: string; url?: string; type: 'folder' | 'bookmark' }): string {
  const parent = find(parentId)?.node
  if (!parent || parent.type !== 'folder') throw new Error('No such folder')
  const node: BookmarkNode =
    n.type === 'folder'
      ? { id: uid('f'), type: 'folder', title: n.title.slice(0, 300) || 'New folder', children: [], createdAt: Date.now() }
      : { id: uid('b'), type: 'bookmark', title: (n.title || n.url || '').slice(0, 300), url: String(n.url), createdAt: Date.now() }
  parent.children!.push(node)
  changed()
  return node.id
}

export function updateBookmark(id: string, patch: { title?: string; url?: string }): void {
  const r = find(id)
  if (!r || id === 'root') return
  if (typeof patch.title === 'string') r.node.title = patch.title.slice(0, 300)
  if (typeof patch.url === 'string' && r.node.type === 'bookmark') r.node.url = patch.url
  changed()
}

export function removeBookmark(id: string): void {
  if (['root', 'bar', 'other'].includes(id)) return
  const r = find(id)
  if (!r?.parent) return
  r.parent.children = r.parent.children!.filter((c) => c.id !== id)
  changed()
}

export function moveBookmark(id: string, parentId: string, index: number): void {
  if (['root', 'bar', 'other'].includes(id)) return
  const r = find(id)
  const target = find(parentId)?.node
  if (!r?.parent || !target || target.type !== 'folder') return
  if (find(parentId, r.node)) return // can't move a folder into itself
  r.parent.children = r.parent.children!.filter((c) => c.id !== id)
  const i = Math.max(0, Math.min(index, target.children!.length))
  target.children!.splice(i, 0, r.node)
  changed()
}

export function findByUrl(url: string): string | null {
  let hit: string | null = null
  walk((n) => {
    if (!hit && n.type === 'bookmark' && n.url === url) hit = n.id
  })
  return hit
}

export function allBookmarks(): { title: string; url: string; path: string[] }[] {
  const out: { title: string; url: string; path: string[] }[] = []
  walk((n, path) => {
    if (n.type === 'bookmark' && n.url) out.push({ title: n.title, url: n.url, path })
  })
  return out
}

/** Merge an imported folder under "Other bookmarks". */
export function importFolder(title: string, nodes: BookmarkNode[]): number {
  const other = find('other')!.node
  let count = 0
  const reid = (n: BookmarkNode): BookmarkNode => {
    if (n.type === 'bookmark') count++
    return { ...n, id: uid(n.type === 'folder' ? 'f' : 'b'), children: n.children?.map(reid) }
  }
  other.children!.push({ id: uid('f'), type: 'folder', title, createdAt: Date.now(), children: nodes.map(reid) })
  changed()
  return count
}

export function flushBookmarks(): void {
  store?.flush()
}
