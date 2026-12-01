// The reading list (pages saved for later) and photo sets for the Image widget's slideshow.
//
// The reading list lives in main because pages are saved from outside the new tab too: the page's
// right-click menu and the command palette. Private windows never add to it.
//
// A photo set is a copy of up to 100 images from a folder the user picks, kept under backgrounds/<set>/
// and served by vertex://bg like background images. Copying (instead of remembering the folder's path)
// keeps paths out of settings, exports and share codes, and means vertex://bg never reads outside
// Vertex's own data folder.
import fs from 'node:fs'
import path from 'node:path'
import { dialog, type WebContents } from 'electron'
import type { ReadingItem } from '@shared/ipc'
import { JsonStore, dataPath } from '../store'
import { broadcast, handle, v } from '../ipc'
import { BrowserWin } from '../window'
import { cleanReading } from '@shared/widgets/readinglist'

const MAX_ITEMS = 500

let store: JsonStore<ReadingItem[]> | null = null
const file = () => (store ??= new JsonStore(dataPath('reading-list.json'), cleanReading))

export function readingList(): ReadingItem[] {
  return file().data
}

function save(list: ReadingItem[]): void {
  file().data = cleanReading(list)
  file().save()
  broadcast('reading', file().data)
}

/** Add a page (or move it back to the top, unread, if it's already there). */
export function addToReading(url: string, title: string): ReadingItem | null {
  if (!/^https?:\/\//i.test(url)) return null
  const rest = file().data.filter((x) => x.url !== url)
  const item: ReadingItem = { id: `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, url, title: title.trim().slice(0, 300) || url, addedAt: Date.now() }
  save([item, ...rest].slice(0, MAX_ITEMS))
  return item
}

export function flushReading(): void {
  store?.flush()
}

// ---------------- photo sets ----------------
const IMAGE = /\.(png|jpe?g|webp|gif|avif)$/i
const SET = /^set[A-Za-z0-9_-]{1,40}$/
const MAX_PHOTOS = 100
const MAX_PHOTO_BYTES = 40_000_000
const MAX_SET_BYTES = 600_000_000

const setDir = (set: string) => path.join(dataPath('backgrounds'), set)

export function listSet(set: string): string[] {
  if (!SET.test(set)) return []
  try {
    return fs
      .readdirSync(setDir(set))
      .filter((n) => IMAGE.test(n))
      .sort()
  } catch {
    return []
  }
}

/** Ask for a folder and copy its images (newest first, up to the limits) into a new set. */
async function pickFolder(sender: WebContents): Promise<{ set: string; count: number } | null> {
  const w = BrowserWin.fromWebContents(sender)
  const r = await dialog.showOpenDialog(w?.win as Electron.BaseWindow, { title: 'Choose a folder of photos', properties: ['openDirectory'] })
  if (r.canceled || !r.filePaths[0]) return null
  const src = r.filePaths[0]
  const files = fs
    .readdirSync(src, { withFileTypes: true })
    .filter((d) => d.isFile() && IMAGE.test(d.name))
    .map((d) => {
      const full = path.join(src, d.name)
      const st = fs.statSync(full)
      return { full, size: st.size, mtime: st.mtimeMs, ext: path.extname(d.name).toLowerCase() }
    })
    .filter((f) => f.size > 0 && f.size <= MAX_PHOTO_BYTES)
    .sort((a, b) => b.mtime - a.mtime)
  if (!files.length) throw new Error('That folder has no pictures in it (PNG, JPEG, WebP, GIF or AVIF).')
  const set = `set${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
  const dir = setDir(set)
  fs.mkdirSync(dir, { recursive: true })
  let total = 0
  let n = 0
  for (const f of files) {
    if (n >= MAX_PHOTOS || total + f.size > MAX_SET_BYTES) break
    fs.copyFileSync(f.full, path.join(dir, `${String(n).padStart(3, '0')}${f.ext === '.jpeg' ? '.jpg' : f.ext}`))
    total += f.size
    n++
  }
  return { set, count: n }
}

/**
 * Photo copies no board uses any more. Run once at startup with every place a set may still be named
 * (boards, their backups, widget data), so Undo and restoring a backup never lose pictures.
 */
export function sweepPhotoSets(references: string): number {
  let n = 0
  let dirs: fs.Dirent[] = []
  try {
    dirs = fs.readdirSync(dataPath('backgrounds'), { withFileTypes: true })
  } catch {
    return 0
  }
  for (const d of dirs) {
    if (!d.isDirectory() || !SET.test(d.name) || references.includes(d.name)) continue
    fs.rmSync(setDir(d.name), { recursive: true, force: true })
    n++
  }
  return n
}

export function initReadingIpc(isPrivate: (wc: WebContents) => boolean): void {
  handle('reading.list', (c) => (isPrivate(c.sender) ? [] : readingList()))
  handle('reading.add', (c, url, title) => (isPrivate(c.sender) ? null : addToReading(v.str(url, 4000), v.str(title, 300))))
  handle('reading.remove', (_c, id) => save(file().data.filter((x) => x.id !== v.str(id, 40))))
  handle('reading.mark', (_c, id, read) => {
    const i = v.str(id, 40)
    save(file().data.map((x) => (x.id === i ? (read === true ? { ...x, readAt: Date.now() } : { id: x.id, url: x.url, title: x.title, addedAt: x.addedAt }) : x)))
  })
  handle('wimage.pickFolder', (c) => pickFolder(c.sender))
  handle('wimage.list', (_c, set) => listSet(v.str(set, 60)))
}
