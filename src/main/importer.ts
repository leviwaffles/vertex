// Import bookmarks and history from Chrome / Edge profiles on this PC.
// The History database is locked while that browser runs, so we copy it to a temp file first.
import { app } from 'electron'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { ImportSource } from '@shared/ipc'
import type { BookmarkNode } from '@shared/types'
import { importFolder } from './bookmarks'
import { importVisits } from './history'

const ROOTS: Record<ImportSource['browser'], string> = {
  chrome: path.join(process.env.LOCALAPPDATA ?? '', 'Google', 'Chrome', 'User Data'),
  edge: path.join(process.env.LOCALAPPDATA ?? '', 'Microsoft', 'Edge', 'User Data')
}

export function findSources(): ImportSource[] {
  const out: ImportSource[] = []
  for (const browser of ['chrome', 'edge'] as const) {
    const root = ROOTS[browser]
    if (!fs.existsSync(root)) continue
    let names: Record<string, { name?: string }> = {}
    try {
      names = JSON.parse(fs.readFileSync(path.join(root, 'Local State'), 'utf8'))?.profile?.info_cache ?? {}
    } catch {
      /* ignore */
    }
    for (const dir of fs.readdirSync(root)) {
      if (dir !== 'Default' && !/^Profile \d+$/.test(dir)) continue
      const p = path.join(root, dir)
      if (!fs.existsSync(path.join(p, 'Bookmarks')) && !fs.existsSync(path.join(p, 'History'))) continue
      const label = `${browser === 'chrome' ? 'Chrome' : 'Edge'} — ${names[dir]?.name ?? dir}`
      out.push({ browser, profile: dir, label, path: p })
    }
  }
  return out
}

function isKnownSource(src: ImportSource): boolean {
  return findSources().some((s) => s.path === src.path)
}

interface ChromeNode {
  type: 'url' | 'folder'
  name: string
  url?: string
  children?: ChromeNode[]
  date_added?: string
}

const webkitToMs = (t: number | string | bigint) => Number(BigInt(t ?? 0) / 1000n) - 11644473600000

function convert(n: ChromeNode, depth = 0): BookmarkNode | null {
  if (depth > 40) return null
  const createdAt = n.date_added ? webkitToMs(n.date_added) : Date.now()
  if (n.type === 'url') return n.url && /^(https?|file|ftp):/.test(n.url) ? { id: '', type: 'bookmark', title: n.name, url: n.url, createdAt } : null
  return { id: '', type: 'folder', title: n.name, createdAt, children: (n.children ?? []).map((c) => convert(c, depth + 1)).filter((c): c is BookmarkNode => !!c) }
}

export function runImport(src: ImportSource, what: { bookmarks: boolean; history: boolean }): { bookmarks: number; history: number } {
  if (!isKnownSource(src)) throw new Error('Unknown import source')
  const result = { bookmarks: 0, history: 0 }
  const label = src.label

  if (what.bookmarks) {
    const file = path.join(src.path, 'Bookmarks')
    if (fs.existsSync(file)) {
      const json = JSON.parse(fs.readFileSync(file, 'utf8')) as { roots: Record<string, ChromeNode> }
      const nodes = ['bookmark_bar', 'other', 'synced']
        .map((k) => json.roots?.[k])
        .filter((r): r is ChromeNode => !!r)
        .map((r) => convert(r))
        .filter((r): r is BookmarkNode => !!r && (r.children?.length ?? 0) > 0)
      if (nodes.length) result.bookmarks = importFolder(`Imported from ${label}`, nodes)
    }
  }

  if (what.history) {
    const file = path.join(src.path, 'History')
    if (fs.existsSync(file)) {
      const tmp = path.join(app.getPath('temp') || os.tmpdir(), `vertex-import-${Date.now()}.sqlite`)
      fs.copyFileSync(file, tmp)
      try {
        const db = new DatabaseSync(tmp, { readOnly: true })
        const rows = db
          .prepare(
            `SELECT urls.url AS url, urls.title AS title, visits.visit_time AS t FROM visits JOIN urls ON urls.id = visits.url
             ORDER BY visits.visit_time DESC LIMIT 50000`
          )
          .all() as { url: string; title: string; t: number }[]
        db.close()
        result.history = importVisits(rows.map((r) => ({ url: r.url, title: r.title ?? '', time: webkitToMs(r.t) })).reverse())
      } finally {
        fs.rmSync(tmp, { force: true })
      }
    }
  }
  return result
}
