// Boards: the new tab's widget layout, stored in userData/boards.json (versioned, validated, with rolling
// backups), plus each widget instance's own data in userData/widget-data/<id>.json.
import { webContents } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { cleanBoard, cleanDoc, loadDoc, migrateLegacy, type Board, type BoardsDoc } from '@shared/widgets/model'
import { handle, v } from '../ipc'
import { EVENT_CHANNEL } from '@shared/ipc'
import { settings } from '../settings'
import { dataPath, readJson, writeFileAtomic } from '../store'

const FILE = () => dataPath('boards.json')
const BACKUPS = 5
/** At most one backup per this interval, so a burst of edits doesn't rotate out older states. */
const BACKUP_EVERY = 60 * 60 * 1000
const DATA_DIR = () => dataPath('widget-data')
const ID = /^[A-Za-z0-9_-]{1,64}$/
const MAX_DATA = 2_000_000
/** A removed widget's data is kept this long, so Undo can bring it back. */
const UNDO_WINDOW = 15 * 60 * 1000

let doc: BoardsDoc
let rev = 0
let saveTimer: NodeJS.Timeout | null = null
let lastBackup = 0
const removedAt = new Map<string, number>()

const backupFile = (n: number) => `${FILE()}.${n}`

/** The newest backup that still loads, for recovering from a damaged boards.json. */
function fromBackups(): BoardsDoc | null {
  for (let n = 1; n <= BACKUPS; n++) {
    const d = loadDoc(readJson(backupFile(n)))
    if (d) return d
  }
  return null
}

function rotateBackups(): void {
  if (Date.now() - lastBackup < BACKUP_EVERY || !fs.existsSync(FILE())) return
  lastBackup = Date.now()
  try {
    for (let n = BACKUPS - 1; n >= 1; n--) if (fs.existsSync(backupFile(n))) fs.copyFileSync(backupFile(n), backupFile(n + 1))
    fs.copyFileSync(FILE(), backupFile(1))
  } catch (err) {
    console.error('[boards] backup failed', err)
  }
}

function flush(): void {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = null
  rotateBackups()
  try {
    writeFileAtomic(FILE(), JSON.stringify(doc))
  } catch (err) {
    console.error('[boards] save failed', err)
  }
}

function changed(fromId = 0): void {
  rev++
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(flush, 400)
  // Every open new tab updates live; the tab that made the change knows it by `from`.
  for (const wc of webContents.getAllWebContents()) {
    if (!wc.isDestroyed() && wc.getURL().startsWith('vertex://')) wc.send(EVENT_CHANNEL, 'boards', { doc, rev, from: fromId })
  }
  sweepRemoved()
}

/** Widget ids present on any board. */
const liveIds = () => new Set(doc.boards.flatMap((b) => b.widgets.map((w) => w.id)))

function sweepRemoved(): void {
  const live = liveIds()
  const now = Date.now()
  for (const [id, at] of removedAt) {
    if (live.has(id)) removedAt.delete(id)
    else if (now - at > UNDO_WINDOW) {
      removedAt.delete(id)
      fs.rmSync(path.join(DATA_DIR(), `${id}.json`), { force: true })
    }
  }
}

export function initBoards(): void {
  const raw = readJson(FILE())
  const loaded = loadDoc(raw)
  if (loaded) doc = loaded
  else if (raw !== null || fs.existsSync(FILE())) {
    // Present but unusable: recover from the newest good backup (readJson already set the bad file aside).
    doc = fromBackups() ?? migrateLegacy(settings.value.newTab)
    console.warn('[boards] boards.json was damaged; recovered from', doc ? 'a backup' : 'defaults')
  } else {
    // First run of the widget platform: bring over the old new tab layout.
    doc = migrateLegacy(settings.value.newTab)
  }
  flush()
  // Data files of widgets that no longer exist anywhere (e.g. removed in a previous session).
  setTimeout(() => {
    try {
      const live = liveIds()
      for (const f of fs.existsSync(DATA_DIR()) ? fs.readdirSync(DATA_DIR()) : []) {
        const id = f.replace(/\.json$/, '')
        if (ID.test(id) && !live.has(id) && !id.startsWith('_')) removedAt.set(id, Date.now())
      }
    } catch {
      /* ignore */
    }
  }, 10_000)
  setInterval(sweepRemoved, 60_000).unref?.()
}

export function boardsDoc(): BoardsDoc {
  return doc
}

export function flushBoards(): void {
  if (saveTimer) flush()
}

/** Replace (or add) one board after validation. */
function putBoard(raw: unknown, fromId: number): boolean {
  const b = cleanBoard(raw)
  if (!b) return false
  const before = new Set(doc.boards.find((x) => x.id === b.id)?.widgets.map((w) => w.id) ?? [])
  const i = doc.boards.findIndex((x) => x.id === b.id)
  if (i < 0 && doc.boards.length >= 60) return false
  const boards = [...doc.boards]
  if (i < 0) boards.push(b)
  else boards[i] = b
  doc = { ...doc, boards }
  const now = new Set(b.widgets.map((w) => w.id))
  for (const id of before) if (!now.has(id)) removedAt.set(id, Date.now())
  changed(fromId)
  return true
}

// ---------------- per-instance widget data ----------------
const dataFile = (id: string) => path.join(DATA_DIR(), `${id}.json`)
const LEGACY_NOTES_CLAIMED = () => path.join(DATA_DIR(), '_legacy-notes-claimed')

function instanceType(id: string): string | undefined {
  for (const b of doc.boards) for (const w of b.widgets) if (w.id === id) return w.type
  return undefined
}

function getData(id: string): unknown {
  const f = dataFile(id)
  if (fs.existsSync(f)) return readJson(f)
  // The old new tab's notes text goes to the first Notes widget that asks for it.
  if (instanceType(id) === 'notes' && !fs.existsSync(LEGACY_NOTES_CLAIMED())) {
    const text = settings.value.newTab.notes
    fs.mkdirSync(DATA_DIR(), { recursive: true })
    fs.writeFileSync(LEGACY_NOTES_CLAIMED(), id)
    if (text) {
      const data = { text }
      writeFileAtomic(f, JSON.stringify(data))
      return data
    }
  }
  return null
}

function setData(id: string, data: unknown): void {
  const json = JSON.stringify(data ?? null)
  if (json.length > MAX_DATA) throw new Error('Widget data too large')
  writeFileAtomic(dataFile(id), json)
}

// ---------------- edit mode keys ----------------
/** New tabs currently in edit mode: they get Ctrl+C/V/D/X/A/Z/Y instead of Vertex's own shortcuts. */
const editing = new Set<number>()

export function isBoardEditing(wcId: number): boolean {
  return editing.has(wcId)
}

/** Doc-level fields a page may change: global style defaults, saved style presets, last board per workspace. */
function putMeta(raw: unknown, fromId: number): boolean {
  const p = v.obj(raw)
  const next: Record<string, unknown> = { ...doc }
  if ('styleDefaults' in p) next.styleDefaults = p.styleDefaults
  if ('stylePresets' in p) next.stylePresets = p.stylePresets
  if ('lastBoard' in p) next.lastBoard = p.lastBoard
  const clean = cleanDoc(next)
  if (!clean) return false
  doc = clean
  changed(fromId)
  return true
}

export function initBoardIpc(): void {
  handle('board.doc', () => ({ doc, rev }))
  handle('board.put', (c, board) => putBoard(board, c.sender.id))
  handle('board.meta', (c, patch) => putMeta(patch, c.sender.id))
  handle('board.editing', (c, on) => {
    const id = c.sender.id
    if (on === true) {
      if (!editing.has(id)) c.sender.once('destroyed', () => editing.delete(id))
      editing.add(id)
    } else editing.delete(id)
  })
  // Duplicate / paste: the copy starts with the original's data (its notes, to-dos…).
  handle('wdata.copy', (_c, from, to) => {
    const f = v.str(from, 64)
    const t = v.str(to, 64)
    if (!ID.test(f) || !ID.test(t) || f === t || !instanceType(t)) return false
    const src = dataFile(f)
    if (!fs.existsSync(src) || fs.existsSync(dataFile(t))) return false
    fs.copyFileSync(src, dataFile(t))
    return true
  })
  handle('wdata.get', (_c, id) => {
    const i = v.str(id, 64)
    if (!ID.test(i) || !instanceType(i)) return null
    return getData(i)
  })
  handle('wdata.set', (_c, id, data) => {
    const i = v.str(id, 64)
    if (!ID.test(i) || !instanceType(i)) throw new Error('Unknown widget')
    setData(i, data)
  })
}

export type { Board }
