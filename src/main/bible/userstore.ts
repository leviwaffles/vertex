// The user's Bible content (highlights, notes, saved verses, prayers, plans, memory verses) in
// userData/bible-user.json, with rolling backups. It isn't tied to any widget: removing one keeps it,
// unless the user says otherwise, and then it goes only once the widget can no longer be brought back
// with Undo. Never sent anywhere; private windows neither see nor change it.
import { app, dialog, type WebContents } from 'electron'
import fs from 'node:fs'
import { randomUUID } from 'node:crypto'
import {
  applyEdit,
  BIBLE_KINDS,
  cleanUserData,
  cleanUserDataCounted,
  countUserData,
  describeCounts,
  dropKinds,
  exportUserData,
  mergeUserData,
  readExport,
  type BibleCounts,
  type BibleKind,
  type BibleUserData
} from '@shared/bible/userdata'
import { isReading } from '@shared/bible/types'
import { widgetDef } from '@shared/widgets/catalog'
import { broadcast, handle, v } from '../ipc'
import { initOnlineIpc } from './online'
import { dataPath, readJson, writeFileAtomic } from '../store'
import { boardsDoc, findInstance, onBoardsChanged } from '../widgets/boards'
import { BrowserWin } from '../window'
import { bibleChapter, bibleInfo } from './service'

const FILE = () => dataPath('bible-user.json')
const BACKUPS = 5
const BACKUP_EVERY = 60 * 60_000
/** As long as a removed widget can be brought back (boards.ts). */
const UNDO_WINDOW = 15 * 60_000
const MAX_FILE = 25_000_000
const ID = /^[A-Za-z0-9_-]{1,64}$/

/** A removed widget whose data the user chose to delete too. */
interface Drop {
  kinds: BibleKind[]
  at: number
}

let data: BibleUserData | null = null
let drops: Record<string, Drop> = {}
let saveTimer: NodeJS.Timeout | null = null
let lastBackup = 0

const backupFile = (n: number) => `${FILE()}.${n}`

function cleanDrops(raw: unknown): Record<string, Drop> {
  const out: Record<string, Drop> = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const [id, d] of Object.entries(raw as Record<string, Partial<Drop> | null>)) {
    if (!ID.test(id) || !Array.isArray(d?.kinds) || typeof d.at !== 'number') continue
    out[id] = { kinds: BIBLE_KINDS.filter((k) => d.kinds!.includes(k)), at: d.at }
  }
  return out
}

function load(): BibleUserData {
  if (data) return data
  const had = fs.existsSync(FILE())
  let raw = readJson(FILE()) // sets a file it can't parse aside
  for (let n = 1; had && raw === null && n <= BACKUPS; n++) raw = readJson(backupFile(n))
  const r = cleanUserDataCounted(raw)
  // Something in the file isn't understood (a newer Vertex, a bad disk): keep the original next to it.
  if (r.skipped) {
    try {
      fs.copyFileSync(FILE(), `${FILE()}.before-cleaning`)
    } catch {
      /* recovered from a backup: that is still there */
    }
  }
  drops = cleanDrops((raw as { drops?: unknown } | null)?.drops)
  return (data = r.data)
}

/** Keep the file as it is now as backup 1 (at most hourly, unless `force`). */
function rotate(force = false): void {
  if ((!force && Date.now() - lastBackup < BACKUP_EVERY) || !fs.existsSync(FILE())) return
  lastBackup = Date.now()
  try {
    for (let n = BACKUPS - 1; n >= 1; n--) if (fs.existsSync(backupFile(n))) fs.copyFileSync(backupFile(n), backupFile(n + 1))
    fs.copyFileSync(FILE(), backupFile(1))
  } catch (err) {
    console.error('[bible] backup failed', err)
  }
}

function flush(): void {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = null
  if (!data) return
  try {
    writeFileAtomic(FILE(), JSON.stringify({ ...data, ...(Object.keys(drops).length ? { drops } : {}) }))
  } catch (err) {
    console.error('[bible] save failed', err)
  }
}

function change(next: BibleUserData, kinds: BibleKind[], opts: { backup?: boolean } = {}): void {
  if (opts.backup && saveTimer) flush()
  rotate(opts.backup)
  data = next
  if (opts.backup) flush()
  else saveSoon()
  // Only which kinds changed: pages that may see the data read it again.
  broadcast('bibleData', { kinds })
}

function saveSoon(): void {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(flush, 400)
}

app.on('will-quit', () => {
  if (saveTimer) flush()
})

export const bibleUserData = (): BibleUserData => load()

export function bibleEdit(edit: unknown): string | null {
  const r = applyEdit(load(), edit, Date.now(), randomUUID)
  if (r.data !== data) change(r.data, [r.kind])
  return r.id
}

// ---------------- removing a widget ----------------
/** Kinds some widget on any board shows, not counting `except`. */
function kindsInUse(except: ReadonlySet<string>): Set<BibleKind> {
  const out = new Set<BibleKind>()
  for (const b of boardsDoc().boards) for (const w of b.widgets) if (!except.has(w.id)) for (const k of widgetDef(w.type)?.bible ?? []) out.add(k)
  return out
}

/** What would have no widget left if these were removed (only kinds with something in them). */
function leaving(ids: string[]): BibleKind[] {
  const gone = new Set(ids)
  const inUse = kindsInUse(gone)
  const counts = countUserData(load())
  const kinds = new Set(ids.flatMap((id) => widgetDef(findInstance(id)?.type ?? '')?.bible ?? []))
  return BIBLE_KINDS.filter((k) => kinds.has(k) && !inUse.has(k) && counts[k] > 0)
}

/** Delete what widgets removed over 15 minutes ago left, unless they're back or another widget shows it. */
export function sweepDrops(now = Date.now()): void {
  const d = load()
  for (const [id, drop] of Object.entries(drops)) {
    if (now - drop.at < UNDO_WINDOW) continue
    delete drops[id]
    const inUse = kindsInUse(new Set())
    const kinds = findInstance(id) ? [] : drop.kinds.filter((k) => !inUse.has(k))
    if (kinds.length) change(dropKinds(data ?? d, kinds), kinds, { backup: true })
    else saveSoon()
  }
}

// ---------------- export, import ----------------
const imports = new Map<string, BibleUserData>()

async function exportFile(sender: WebContents): Promise<boolean> {
  const w = BrowserWin.fromWebContents(sender)
  const r = await dialog.showSaveDialog(w?.win as Electron.BaseWindow, { defaultPath: `vertex-bible-${new Date().toISOString().slice(0, 10)}.json`, filters: [{ name: 'Vertex Bible data', extensions: ['json'] }] })
  if (r.canceled || !r.filePath) return false
  writeFileAtomic(r.filePath, JSON.stringify(exportUserData(load(), Date.now()), null, 2))
  return true
}

async function importPick(sender: WebContents): Promise<{ token: string; counts: BibleCounts; skipped: number } | null> {
  const w = BrowserWin.fromWebContents(sender)
  const r = await dialog.showOpenDialog(w?.win as Electron.BaseWindow, { properties: ['openFile'], filters: [{ name: 'Vertex Bible data', extensions: ['json'] }] })
  if (r.canceled || !r.filePaths[0]) return null
  if (fs.statSync(r.filePaths[0]).size > MAX_FILE) throw new Error('That file is too large to be Vertex Bible data.')
  let raw: unknown
  try {
    raw = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'))
  } catch {
    raw = null
  }
  const x = readExport(raw)
  if (!x) throw new Error('That file isn’t Vertex Bible data.')
  const token = randomUUID()
  imports.clear() // one at a time
  imports.set(token, x.data)
  return { token, counts: countUserData(x.data), skipped: x.skipped }
}

function importApply(token: string, how: 'merge' | 'replace'): string {
  const x = imports.get(token)
  if (!x) throw new Error('Choose the file again')
  imports.clear()
  // Merging can go past the limits of one kind: cleaned again.
  const next = how === 'replace' ? x : cleanUserData(mergeUserData(load(), x))
  change(next, [...BIBLE_KINDS], { backup: true })
  return describeCounts(countUserData(next))
}

export function initBibleIpc(isPrivate: (wc: WebContents) => boolean): void {
  const open = (wc: WebContents) => {
    if (isPrivate(wc)) throw new Error('Not in a private window')
  }
  handle('bible.info', () => bibleInfo())
  initOnlineIpc()
  handle('bible.chapter', (_c, t, book, chapter) => bibleChapter(isReading(t) ? t : 'bsb', v.str(book, 8), v.int(chapter)))
  handle('bible.counts', (c) => (isPrivate(c.sender) ? null : countUserData(load())))
  handle('bible.export', (c) => (open(c.sender), exportFile(c.sender)))
  handle('bible.importPick', (c) => (open(c.sender), importPick(c.sender)))
  handle('bible.importApply', (c, token, how) => (open(c.sender), importApply(v.str(token, 64), v.oneOf(how, ['merge', 'replace'] as const))))
  // Removing widgets: what to ask about, and the answer ("delete" waits for the undo window).
  handle('bible.leaving', (c, ids) => {
    if (isPrivate(c.sender)) return ''
    const list = (Array.isArray(ids) ? ids : []).slice(0, 400).filter((x): x is string => typeof x === 'string')
    return describeCounts(countUserData(load()), leaving(list))
  })
  handle('bible.dropWith', (c, ids) => {
    open(c.sender)
    load()
    const list = (Array.isArray(ids) ? ids : []).slice(0, 400).filter((x): x is string => typeof x === 'string' && ID.test(x))
    const kinds = leaving(list)
    const first = list.find((id) => widgetDef(findInstance(id)?.type ?? '')?.bible)
    if (!kinds.length || !first) return
    drops[first] = { kinds, at: Date.now() }
    saveSoon()
  })
  // Undo brought it back: its data stays. (The removal itself comes right after dropWith.)
  onBoardsChanged(() => {
    for (const [id, d] of Object.entries(drops))
      if (Date.now() - d.at > 2000 && findInstance(id)) {
        delete drops[id]
        saveSoon()
      }
  })
  setInterval(() => {
    if (data && Object.keys(drops).length) sweepDrops()
  }, 60_000).unref?.()
  // Deletions still waiting from the last session.
  if (fs.existsSync(FILE())) setTimeout(() => load() && sweepDrops(), 10_000).unref?.()
}
