// History + favicon cache in SQLite (node:sqlite, built into Electron's Node — no native rebuilds).
import { DatabaseSync, type StatementSync } from 'node:sqlite'
import type { Session } from 'electron'
import type { HistoryEntry } from '@shared/types'
import { hostOf } from '@shared/url'
import { dataPath } from './store'

let db: DatabaseSync
let st: Record<string, StatementSync>

export function initHistory(): void {
  db = new DatabaseSync(dataPath('history.sqlite'))
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS visits (id INTEGER PRIMARY KEY, url TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', visited_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS visits_time ON visits(visited_at);
    CREATE TABLE IF NOT EXISTS urls (url TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT '', visit_count INTEGER NOT NULL DEFAULT 0, last_visit INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS favicons (host TEXT PRIMARY KEY, data TEXT NOT NULL, updated INTEGER NOT NULL);
  `)
  st = {
    addVisit: db.prepare('INSERT INTO visits (url, title, visited_at) VALUES (?, ?, ?)'),
    lastVisit: db.prepare('SELECT id, url, visited_at FROM visits ORDER BY id DESC LIMIT 1'),
    upsertUrl: db.prepare(
      `INSERT INTO urls (url, title, visit_count, last_visit) VALUES (?, ?, 1, ?)
       ON CONFLICT(url) DO UPDATE SET visit_count = visit_count + 1, last_visit = excluded.last_visit, title = CASE WHEN excluded.title = '' THEN urls.title ELSE excluded.title END`
    ),
    setTitle: db.prepare('UPDATE visits SET title = ? WHERE id = (SELECT id FROM visits WHERE url = ? ORDER BY id DESC LIMIT 1)'),
    setUrlTitle: db.prepare('UPDATE urls SET title = ? WHERE url = ?'),
    search: db.prepare(
      `SELECT id, url, title, visited_at AS visitedAt FROM visits WHERE visited_at < ? AND (url LIKE ? ESCAPE '\\' OR title LIKE ? ESCAPE '\\') ORDER BY visited_at DESC LIMIT 300`
    ),
    suggest: db.prepare(
      `SELECT url, title, visit_count AS count FROM urls WHERE url LIKE ? ESCAPE '\\' OR title LIKE ? ESCAPE '\\' ORDER BY (url LIKE ? ESCAPE '\\') DESC, visit_count DESC, last_visit DESC LIMIT 8`
    ),
    del: db.prepare('DELETE FROM visits WHERE id = ?'),
    clearSince: db.prepare('DELETE FROM visits WHERE visited_at >= ?'),
    pruneUrls: db.prepare('DELETE FROM urls WHERE url NOT IN (SELECT DISTINCT url FROM visits)'),
    getIcon: db.prepare('SELECT data FROM favicons WHERE host = ?'),
    setIcon: db.prepare('INSERT OR REPLACE INTO favicons (host, data, updated) VALUES (?, ?, ?)'),
    importVisit: db.prepare('INSERT INTO visits (url, title, visited_at) VALUES (?, ?, ?)'),
    // Most visited over the last 30 days (by visit rows, so old habits fade).
    top: db.prepare(
      `SELECT url, MAX(title) AS title, COUNT(*) AS count, MAX(visited_at) AS at FROM visits WHERE visited_at > ? AND url LIKE 'http%' GROUP BY url ORDER BY count DESC, at DESC LIMIT ?`
    ),
    recent: db.prepare(`SELECT url, MAX(title) AS title, MAX(visited_at) AS at FROM visits WHERE url LIKE 'http%' GROUP BY url ORDER BY at DESC LIMIT ?`)
  }
}

const like = (s: string) => '%' + s.replace(/[\\%_]/g, (c) => '\\' + c) + '%'

export function recordVisit(url: string, title: string): void {
  const now = Date.now()
  const last = st.lastVisit.get() as { url: string; visited_at: number } | undefined
  if (last && last.url === url && now - last.visited_at < 5000) return // ignore reload bursts
  st.addVisit.run(url, title, now)
  st.upsertUrl.run(url, title, now)
}

export function updateTitle(url: string, title: string): void {
  st.setTitle.run(title, url)
  st.setUrlTitle.run(title, url)
}

export function searchHistory(text: string, before = Number.MAX_SAFE_INTEGER): HistoryEntry[] {
  const q = like(text.trim())
  return st.search.all(before, q, q) as unknown as HistoryEntry[]
}

export function suggestHistory(text: string): { url: string; title: string }[] {
  const t = text.trim()
  if (!t) return []
  return st.suggest.all(like(t), like(t), like(t).slice(1)) as unknown as { url: string; title: string }[]
}

export interface PageRow {
  url: string
  title: string
  count?: number
  at: number
}

/** For the Jump back in widget: most visited (30 days) and most recent pages, one row per URL. */
export function topPages(limit: number): { mostVisited: PageRow[]; recent: PageRow[] } {
  return {
    mostVisited: st.top.all(Date.now() - 30 * 86400_000, limit) as unknown as PageRow[],
    recent: st.recent.all(limit) as unknown as PageRow[]
  }
}

export function deleteVisits(ids: number[]): void {
  for (const id of ids) if (Number.isInteger(id)) st.del.run(id)
  st.pruneUrls.run()
}

export function clearHistory(sinceMs: number): void {
  st.clearSince.run(sinceMs)
  st.pruneUrls.run()
}

export function importVisits(rows: { url: string; title: string; time: number }[]): number {
  let n = 0
  db.exec('BEGIN')
  try {
    for (const r of rows) {
      if (!/^https?:/.test(r.url)) continue
      st.importVisit.run(r.url, r.title, r.time)
      st.upsertUrl.run(r.url, r.title, r.time)
      n++
    }
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
  return n
}

// ---- favicons ----
const iconMem = new Map<string, string>()

export function faviconFor(url: string): string | undefined {
  const h = hostOf(url)
  if (!h) return undefined
  if (iconMem.has(h)) return iconMem.get(h)
  const row = st.getIcon.get(h) as { data: string } | undefined
  if (row) iconMem.set(h, row.data)
  return row?.data
}

/** Download a favicon through the page's own session and cache it as a data URL (max 200 KB). */
export async function saveFavicon(pageUrl: string, iconUrl: string, ses: Session, persist: boolean): Promise<string | undefined> {
  const h = hostOf(pageUrl)
  if (!h) return undefined
  let data: string
  if (iconUrl.startsWith('data:image/')) {
    data = iconUrl.slice(0, 200_000)
  } else {
    const res = await ses.fetch(iconUrl, { credentials: 'omit' } as RequestInit)
    if (!res.ok) return undefined
    const type = res.headers.get('content-type') || 'image/x-icon'
    if (!/^image\//.test(type)) return undefined
    const buf = Buffer.from(await res.arrayBuffer())
    if (buf.length > 200_000) return undefined
    data = `data:${type.split(';')[0]};base64,${buf.toString('base64')}`
  }
  iconMem.set(h, data)
  if (persist) st.setIcon.run(h, data, Date.now())
  return data
}

/**
 * At quit: fold the write-ahead log into the database file. The connection is deliberately not closed
 * here: with Electron 45, closing it in will-quit sometimes left the process hanging (or crashed it)
 * after everything else had finished; see PROGRESS.md. Every change is already committed to disk, and
 * the connection ends with the process.
 */
export function closeHistory(): void {
  try {
    db?.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  } catch {
    /* ignore */
  }
}
