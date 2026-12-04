// Reading Firefox: its profiles (profiles.ini) and, from a profile's places.sqlite, bookmarks and history.
// No Electron imports: unit-tested.
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { BookmarkNode } from '@shared/types'

export interface FirefoxProfile {
  name: string
  path: string
}

/** The profiles listed in profiles.ini (`dir` is the folder it's in). */
export function firefoxProfiles(ini: string, dir: string): FirefoxProfile[] {
  const out: FirefoxProfile[] = []
  for (const block of ini.split(/^\[/m)) {
    if (!/^Profile\d+\]/.test(block)) continue
    const v = (k: string) => block.match(new RegExp(`^${k}=(.*)$`, 'm'))?.[1]?.trim()
    const p = v('Path')
    if (!p) continue
    const full = v('IsRelative') === '0' ? p : path.join(dir, p)
    out.push({ name: v('Name') || path.basename(p), path: full })
  }
  return out
}

/** Firefox stores times in microseconds since 1970. */
const usToMs = (t: number | bigint | null) => (t == null ? Date.now() : Math.round(Number(t) / 1000))

const ROOTS: [guid: string, title: string][] = [
  ['toolbar_____', 'Bookmarks Toolbar'],
  ['menu________', 'Bookmarks Menu'],
  ['unfiled_____', 'Other Bookmarks'],
  ['mobile______', 'Mobile Bookmarks']
]

/** The bookmark folders with something in them, as Vertex bookmarks (web and file addresses only). */
export function firefoxBookmarks(db: DatabaseSync): BookmarkNode[] {
  type Row = { id: number; type: number; parent: number; title: string | null; url: string | null; added: number | null; guid: string }
  const rows = db
    .prepare(
      `SELECT b.id AS id, b.type AS type, b.parent AS parent, b.title AS title, p.url AS url, b.dateAdded AS added, b.guid AS guid
       FROM moz_bookmarks b LEFT JOIN moz_places p ON p.id = b.fk ORDER BY b.parent, b.position`
    )
    .all() as Row[]
  const kids = new Map<number, Row[]>()
  for (const r of rows) kids.set(r.parent, [...(kids.get(r.parent) ?? []), r])
  const build = (r: Row, depth: number): BookmarkNode | null => {
    if (depth > 40) return null
    if (r.type === 1) return r.url && /^(https?|file|ftp):/.test(r.url) ? { id: '', type: 'bookmark', title: r.title || r.url, url: r.url, createdAt: usToMs(r.added) } : null
    if (r.type !== 2) return null
    const children = (kids.get(r.id) ?? []).map((c) => build(c, depth + 1)).filter((c): c is BookmarkNode => !!c)
    return { id: '', type: 'folder', title: r.title || 'Folder', createdAt: usToMs(r.added), children }
  }
  return ROOTS.flatMap(([guid, title]) => {
    const root = rows.find((r) => r.guid === guid)
    const node = root ? build(root, 0) : null
    return node && node.type === 'folder' && node.children?.length ? [{ ...node, title }] : []
  })
}

/** The latest visits, oldest first. */
export function firefoxVisits(db: DatabaseSync, limit = 50_000): { url: string; title: string; time: number }[] {
  const rows = db
    .prepare(
      `SELECT p.url AS url, p.title AS title, v.visit_date AS t FROM moz_historyvisits v JOIN moz_places p ON p.id = v.place_id
       ORDER BY v.visit_date DESC LIMIT ?`
    )
    .all(limit) as { url: string; title: string | null; t: number }[]
  return rows.filter((r) => /^(https?|file|ftp):/.test(r.url)).map((r) => ({ url: r.url, title: r.title ?? '', time: usToMs(r.t) })).reverse()
}
