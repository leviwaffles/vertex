// Import bookmarks and history from the other browsers on this computer: Chrome, Edge, Brave and Chromium
// (one format) and Firefox, from where each keeps its profiles on Windows or Linux (including Snap and
// Flatpak installs). A browser's databases are locked while it runs, so they're copied to a temp file first.
import { app } from 'electron'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { ImportSource } from '@shared/ipc'
import type { BookmarkNode } from '@shared/types'
import { importFolder } from './bookmarks'
import { importVisits } from './history'
import { firefoxBookmarks, firefoxProfiles, firefoxVisits } from './importfirefox'

type Browser = ImportSource['browser']
const NAMES: Record<Browser, string> = { chrome: 'Chrome', edge: 'Edge', brave: 'Brave', chromium: 'Chromium', firefox: 'Firefox' }

/** Where each browser keeps its profiles here (a Chromium "User Data" folder, or Firefox's profiles.ini folder). */
function roots(): [Browser, string][] {
  const home = os.homedir()
  if (process.platform === 'win32') {
    const local = process.env.LOCALAPPDATA ?? path.join(home, 'AppData', 'Local')
    const roaming = process.env.APPDATA ?? path.join(home, 'AppData', 'Roaming')
    return [
      ['chrome', path.join(local, 'Google', 'Chrome', 'User Data')],
      ['edge', path.join(local, 'Microsoft', 'Edge', 'User Data')],
      ['brave', path.join(local, 'BraveSoftware', 'Brave-Browser', 'User Data')],
      ['chromium', path.join(local, 'Chromium', 'User Data')],
      ['firefox', path.join(roaming, 'Mozilla', 'Firefox')]
    ]
  }
  const config = process.env.XDG_CONFIG_HOME || path.join(home, '.config')
  const flatpak = (id: string, ...p: string[]) => path.join(home, '.var', 'app', id, ...p)
  return [
    ['chrome', path.join(config, 'google-chrome')],
    ['chrome', flatpak('com.google.Chrome', 'config', 'google-chrome')],
    ['edge', path.join(config, 'microsoft-edge')],
    ['edge', flatpak('com.microsoft.Edge', 'config', 'microsoft-edge')],
    ['brave', path.join(config, 'BraveSoftware', 'Brave-Browser')],
    ['brave', flatpak('com.brave.Browser', 'config', 'BraveSoftware', 'Brave-Browser')],
    ['chromium', path.join(config, 'chromium')],
    ['chromium', path.join(home, 'snap', 'chromium', 'common', 'chromium')],
    ['chromium', flatpak('org.chromium.Chromium', 'config', 'chromium')],
    ['firefox', path.join(home, '.mozilla', 'firefox')],
    ['firefox', path.join(home, 'snap', 'firefox', 'common', '.mozilla', 'firefox')],
    ['firefox', flatpak('org.mozilla.firefox', '.mozilla', 'firefox')]
  ]
}

export function findSources(): ImportSource[] {
  const out: ImportSource[] = []
  const seen = new Set<string>()
  const add = (s: ImportSource) => {
    if (seen.has(s.path)) return
    seen.add(s.path)
    out.push(s)
  }
  for (const [browser, root] of roots()) {
    if (!fs.existsSync(root)) continue
    if (browser === 'firefox') {
      let ini = ''
      try {
        ini = fs.readFileSync(path.join(root, 'profiles.ini'), 'utf8')
      } catch {
        continue
      }
      for (const p of firefoxProfiles(ini, root)) {
        if (fs.existsSync(path.join(p.path, 'places.sqlite'))) add({ browser, profile: p.name, label: `Firefox — ${p.name}`, path: p.path })
      }
      continue
    }
    let names: Record<string, { name?: string }> = {}
    try {
      names = JSON.parse(fs.readFileSync(path.join(root, 'Local State'), 'utf8'))?.profile?.info_cache ?? {}
    } catch {
      /* ignore */
    }
    let dirs: string[] = []
    try {
      dirs = fs.readdirSync(root)
    } catch {
      continue
    }
    for (const dir of dirs) {
      if (dir !== 'Default' && !/^Profile \d+$/.test(dir)) continue
      const p = path.join(root, dir)
      if (!fs.existsSync(path.join(p, 'Bookmarks')) && !fs.existsSync(path.join(p, 'History'))) continue
      add({ browser, profile: dir, label: `${NAMES[browser]} — ${names[dir]?.name ?? dir}`, path: p })
    }
  }
  return out
}

function isKnownSource(src: ImportSource): boolean {
  return findSources().some((s) => s.path === src.path && s.browser === src.browser)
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

/** Opens a copy of a (possibly locked) SQLite file, with its write-ahead log, read-only; removed afterwards. */
function withCopy<T>(file: string, read: (db: DatabaseSync) => T): T {
  const tmp = path.join(app.getPath('temp') || os.tmpdir(), `vertex-import-${Date.now()}.sqlite`)
  fs.copyFileSync(file, tmp)
  // Firefox keeps recent changes in places.sqlite-wal until it closes.
  if (fs.existsSync(file + '-wal')) fs.copyFileSync(file + '-wal', tmp + '-wal')
  try {
    const db = new DatabaseSync(tmp)
    try {
      return read(db)
    } finally {
      db.close()
    }
  } finally {
    for (const f of [tmp, tmp + '-wal', tmp + '-shm']) fs.rmSync(f, { force: true })
  }
}

export function runImport(src: ImportSource, what: { bookmarks: boolean; history: boolean }): { bookmarks: number; history: number } {
  if (!isKnownSource(src)) throw new Error('Unknown import source')
  const result = { bookmarks: 0, history: 0 }
  const label = src.label

  if (src.browser === 'firefox') {
    const file = path.join(src.path, 'places.sqlite')
    if (!fs.existsSync(file)) return result
    withCopy(file, (db) => {
      if (what.bookmarks) {
        const nodes = firefoxBookmarks(db)
        if (nodes.length) result.bookmarks = importFolder(`Imported from ${label}`, nodes)
      }
      if (what.history) result.history = importVisits(firefoxVisits(db))
    })
    return result
  }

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
      const rows = withCopy(
        file,
        (db) =>
          db
            .prepare(
              `SELECT urls.url AS url, urls.title AS title, visits.visit_time AS t FROM visits JOIN urls ON urls.id = visits.url
               ORDER BY visits.visit_time DESC LIMIT 50000`
            )
            .all() as { url: string; title: string; t: number }[]
      )
      result.history = importVisits(rows.map((r) => ({ url: r.url, title: r.title ?? '', time: webkitToMs(r.t) })).reverse())
    }
  }
  return result
}
