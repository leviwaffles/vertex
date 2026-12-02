// Boards: the new tab's widget layout, stored in userData/boards.json (versioned, validated, with rolling
// backups), plus each widget instance's own data in userData/widget-data/<id>.json.
import { BaseWindow, dialog, webContents } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { cleanBoard, cleanDoc, loadDoc, migrateLegacy, newInstance, type Board, type BoardsDoc } from '@shared/widgets/model'
import { firstFree } from '@shared/widgets/layout'
import { topLevel } from '@shared/widgets/groups'
import { handle, v } from '../ipc'
import { exportBoards, importBoards, type ImportResult } from '@shared/widgets/collection'
import { EVENT_CHANNEL } from '@shared/ipc'
import { settings } from '../settings'
import { dataPath, readJson, writeFileAtomic } from '../store'

const FILE = () => dataPath('boards.json')
const BACKUPS = 5
const OLD_LAYOUT = () => dataPath('boards.before-fibonacci.json')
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
const goneListeners: ((id: string) => void)[] = []

/** Called once a removed widget's undo window has closed (its data, keys and cache can go). */
export function onInstanceGone(fn: (id: string) => void): void {
  goneListeners.push(fn)
}

const copyListeners: ((from: string, to: string) => void)[] = []

/** Called when a duplicated or pasted widget takes over the original's data. */
export function onInstanceCopied(fn: (from: string, to: string) => void): void {
  copyListeners.push(fn)
}

/** A widget instance anywhere on any board. */
export function findInstance(id: string): Board['widgets'][number] | undefined {
  for (const b of doc.boards) for (const w of b.widgets) if (w.id === id) return w
  return undefined
}

const backupFile = (n: number) => `${FILE()}.${n}`

/** The newest backup that still loads, for recovering from a damaged boards.json. */
function fromBackups(): BoardsDoc | null {
  for (let n = 1; n <= BACKUPS; n++) {
    const d = loadDoc(readJson(backupFile(n)))
    if (d) return d
  }
  return null
}

/** Every boards file as text, backups included (to see what they still refer to). Null if one can't be read. */
export function boardFilesText(): string | null {
  let out = JSON.stringify(doc)
  for (const f of [FILE(), ...Array.from({ length: BACKUPS }, (_, i) => backupFile(i + 1))]) {
    if (!fs.existsSync(f)) continue
    try {
      out += fs.readFileSync(f, 'utf8')
    } catch {
      return null
    }
  }
  return out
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
  for (const fn of boardListeners) fn()
}

/** Change one widget instance anywhere (validated like everything else on a board). */
export function updateInstance(id: string, fn: (w: Board['widgets'][number]) => Board['widgets'][number]): boolean {
  const bi = doc.boards.findIndex((b) => b.widgets.some((w) => w.id === id))
  if (bi < 0) return false
  const b = doc.boards[bi]
  const next = cleanBoard({ ...b, widgets: b.widgets.map((w) => (w.id === id ? fn(structuredClone(w)) : w)) })
  if (!next) return false
  const boards = [...doc.boards]
  boards[bi] = next
  doc = { ...doc, boards }
  changed()
  return true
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
      for (const fn of goneListeners) fn(id)
    }
  }
}

export function initBoards(): void {
  const raw = readJson(FILE())
  // Boards from before Fibonacci sizes: keep that layout (once) so a board can have it back.
  try {
    const old = (raw as { boards?: { sizing?: unknown }[] } | null)?.boards
    if (Array.isArray(old) && old.some((b) => b && b.sizing === undefined) && !fs.existsSync(OLD_LAYOUT())) fs.copyFileSync(FILE(), OLD_LAYOUT())
  } catch (err) {
    console.error('[boards] could not keep the old layout', err)
  }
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

/** A board's layout from before Fibonacci sizes: its grid and where each widget was. */
function oldLayout(id: string): { grid: Board['grid']; widgets: { id: string; rect: Board['widgets'][number]['rect']; layouts?: Board['widgets'][number]['layouts'] }[] } | null {
  const raw = readJson(OLD_LAYOUT()) as { boards?: Record<string, unknown>[] } | null
  const found = Array.isArray(raw?.boards) ? raw.boards.find((b) => b && b.id === id && b.mode !== 'freeform') : null
  const b = found ? cleanBoard({ ...found, sizing: 'free' }) : null
  return b ? { grid: b.grid, widgets: b.widgets.map((w) => ({ id: w.id, rect: w.rect, layouts: w.layouts })) } : null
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
  return findInstance(id)?.type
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

const dataListeners: ((id: string) => void)[] = []

/** Called when a widget's saved data changed (from any page, or from main). */
export function onWidgetData(fn: (id: string) => void): void {
  dataListeners.push(fn)
}

const boardListeners: (() => void)[] = []

/** Called when any board changed (widgets added, removed or re-configured). */
export function onBoardsChanged(fn: () => void): void {
  boardListeners.push(fn)
}

export const widgetData = (id: string): unknown => getData(id)

/** Save a widget's data from main; every new tab showing it follows along. */
export function saveWidgetData(id: string, data: unknown, except?: Electron.WebContents): void {
  setData(id, data)
  for (const wc of webContents.getAllWebContents()) {
    if (wc !== except && !wc.isDestroyed() && wc.getURL().startsWith('vertex://newtab')) wc.send(EVENT_CHANNEL, 'wdata', { id, data })
  }
  for (const fn of dataListeners) fn(id)
}

/** Put a new widget on a board at its first free spot. Null when the board is locked or full. */
export function addWidget(boardId: string, type: string): string | null {
  const b = doc.boards.find((x) => x.id === boardId)
  if (!b || b.locked || b.widgets.length >= 400) return null
  const inst = newInstance(type, { x: 0, y: 0 })
  const items = topLevel(b.widgets).map((w) => ({ id: w.id, rect: w.rect }))
  if (b.mode === 'freeform') inst.rect = { x: 0, y: items.reduce((m, i) => Math.max(m, i.rect.y + i.rect.h), 0) + b.grid.gap, w: inst.rect.w * 80, h: inst.rect.h * 72 }
  else inst.rect = firstFree(items, inst.rect.w, inst.rect.h, b.grid.cols)
  return putBoard({ ...b, widgets: [...b.widgets, inst] }, 0) ? inst.id : null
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
  if ('openOn' in p) next.openOn = p.openOn
  const clean = cleanDoc(next)
  if (!clean) return false
  doc = clean
  changed(fromId)
  return true
}

// ---------------- several boards: add, duplicate, remove, order, export / import ----------------
export interface ImportSummary {
  ids: string[]
  names: string[]
  skipped: number
}

/** Saved data of every widget on these boards, by instance id. */
function dataOf(boards: Board[]): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const b of boards)
    for (const w of b.widgets) {
      const f = dataFile(w.id)
      if (fs.existsSync(f)) {
        const d = readJson(f)
        if (d !== null) out[w.id] = d
      }
    }
  return out
}

/** Add validated boards (fresh ids) and their data. */
function addImported(res: ImportResult, fromId = 0): ImportSummary {
  const room = Math.max(0, 60 - doc.boards.length)
  if (!room) throw new Error('You have 60 boards, the most Vertex keeps. Remove one first.')
  const boards = res.boards.slice(0, room)
  doc = { ...doc, boards: [...doc.boards, ...boards] }
  changed(fromId)
  fs.mkdirSync(DATA_DIR(), { recursive: true })
  for (const [id, value] of res.data) {
    if (!instanceType(id)) continue
    try {
      setData(id, value)
    } catch (err) {
      console.warn('[boards] skipped imported data for', id, err)
    }
  }
  return { ids: boards.map((b) => b.id), names: boards.map((b) => b.name), skipped: res.skipped + (res.boards.length - boards.length) }
}

function removeBoard(id: string, fromId: number): boolean {
  const b = doc.boards.find((x) => x.id === id)
  if (!b || doc.boards.length <= 1) return false
  for (const w of b.widgets) removedAt.set(w.id, Date.now())
  const next = cleanDoc({ ...doc, boards: doc.boards.filter((x) => x.id !== id) })
  if (!next) return false
  doc = next
  changed(fromId)
  return true
}

function orderBoards(ids: unknown, fromId: number): boolean {
  if (!Array.isArray(ids)) return false
  const pos = new Map(ids.filter((x): x is string => typeof x === 'string').map((x, i) => [x, i]))
  const boards = [...doc.boards].sort((a, b) => (pos.get(a.id) ?? 1e6) - (pos.get(b.id) ?? 1e6))
  doc = { ...doc, boards }
  changed(fromId)
  return true
}

const safeName = (s: string) => s.replace(/[^\w -]+/g, '').trim().replace(/\s+/g, '-').slice(0, 40) || 'board'

async function exportToFile(sender: Electron.WebContents, ids: unknown, withData: boolean): Promise<boolean> {
  const want = Array.isArray(ids) ? new Set(ids.filter((x): x is string => typeof x === 'string')) : null
  const boards = want ? doc.boards.filter((b) => want.has(b.id)) : doc.boards
  if (!boards.length) return false
  const day = new Date().toISOString().slice(0, 10)
  const name = boards.length === 1 ? `vertex-board-${safeName(boards[0].name)}-${day}.json` : `vertex-boards-${day}.json`
  const win = BaseWindow.getAllWindows().find((w) => w.contentView.children.some((c) => (c as Electron.WebContentsView).webContents === sender)) ?? BaseWindow.getFocusedWindow()
  const opts = { defaultPath: name, filters: [{ name: 'Vertex boards', extensions: ['json'] }] }
  const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
  if (r.canceled || !r.filePath) return false
  // Widget data never includes API keys: those live in safeStorage, outside widget data.
  writeFileAtomic(r.filePath, JSON.stringify(exportBoards(boards, withData ? dataOf(boards) : undefined), null, 2))
  return true
}

async function importFromFile(sender: Electron.WebContents): Promise<ImportSummary | null> {
  const win = BaseWindow.getAllWindows().find((w) => w.contentView.children.some((c) => (c as Electron.WebContentsView).webContents === sender)) ?? BaseWindow.getFocusedWindow()
  const opts: Electron.OpenDialogOptions = { properties: ['openFile'], filters: [{ name: 'Vertex boards', extensions: ['json'] }] }
  const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
  if (r.canceled || !r.filePaths[0]) return null
  if (fs.statSync(r.filePaths[0]).size > 25_000_000) throw new Error('That file is too large to be a board export.')
  let raw: unknown
  try {
    raw = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'))
  } catch {
    throw new Error('That file isn’t a Vertex board export.')
  }
  return addImported(importBoards(raw), sender.id)
}

/** Boards (and their data) for the full settings backup. */
export function backupPayload(): { boards: BoardsDoc; widgetData: Record<string, unknown> } {
  return { boards: doc, widgetData: dataOf(doc.boards) }
}

/** Restore boards from a full settings backup (replaces the current boards; data for their widgets). */
export function restoreBackup(rawDoc: unknown, rawData: unknown): boolean {
  const next = loadDoc(rawDoc)
  if (!next) return false
  rotateBackups()
  const before = liveIds()
  doc = next
  changed(0)
  const live = liveIds()
  for (const id of before) if (!live.has(id)) removedAt.set(id, Date.now())
  if (rawData && typeof rawData === 'object' && !Array.isArray(rawData)) {
    fs.mkdirSync(DATA_DIR(), { recursive: true })
    for (const [id, value] of Object.entries(rawData as Record<string, unknown>)) {
      if (!ID.test(id) || !live.has(id)) continue
      try {
        setData(id, value)
      } catch {
        /* too large: skip */
      }
    }
  }
  return true
}

export function initBoardIpc(): void {
  handle('board.doc', () => ({ doc, rev }))
  handle('board.put', (c, board) => putBoard(board, c.sender.id))
  handle('board.meta', (c, patch) => putMeta(patch, c.sender.id))
  // New boards (blank, starter, from a theme) come in like imports: validated, fresh ids.
  handle('board.add', (c, board) => addImported(importBoards(exportBoards([v.obj(board) as unknown as Board]), { hold: false }), c.sender.id).ids[0] ?? null)
  handle('board.duplicate', (c, id) => {
    const b = doc.boards.find((x) => x.id === v.str(id, 64))
    if (!b) return null
    const res = importBoards(JSON.parse(JSON.stringify(exportBoards([{ ...b, name: `${b.name} copy`.slice(0, 40) }], dataOf([b])))), { hold: false })
    return addImported(res, c.sender.id).ids[0] ?? null
  })
  handle('board.remove', (c, id) => removeBoard(v.str(id, 64), c.sender.id))
  handle('board.order', (c, ids) => orderBoards(ids, c.sender.id))
  handle('board.oldLayout', (_c, id) => oldLayout(v.str(id, 64)))
  handle('board.export', (c, ids, withData) => exportToFile(c.sender, ids, withData === true))
  handle('board.import', (c) => importFromFile(c.sender))
  // Share codes are decoded in the page; what comes out is validated here like a file (layout only).
  handle('board.importRaw', (c, raw) => {
    const r = v.obj(raw)
    return addImported(importBoards({ vertexBoards: r.vertexBoards, boards: r.boards }), c.sender.id)
  })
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
    for (const fn of copyListeners) fn(f, t)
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
  handle('wdata.set', (c, id, data) => {
    const i = v.str(id, 64)
    if (!ID.test(i) || !instanceType(i)) throw new Error('Unknown widget')
    // Other open new tabs showing this widget follow along (a timer started in one tab runs in all).
    saveWidgetData(i, data, c.sender)
  })
}

export type { Board }
