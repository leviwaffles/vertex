// Downloads: tracks items from every session, persists the list, and supports pause/resume/open/show.
import { app, shell, type DownloadItem, type Session, type WebContents } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import type { DownloadItemState } from '@shared/types'
import { uid } from '@shared/random'
import { JsonStore, dataPath } from './store'
import { broadcast } from './ipc'
import { settings } from './settings'

let store: JsonStore<DownloadItemState[]>
const live = new Map<string, DownloadItem>()
const wired = new WeakSet<Session>()
let timer: NodeJS.Timeout | null = null
let onStart: (() => void) | null = null

export function initDownloads(onStarted: () => void): void {
  onStart = onStarted
  // Leftovers from downloads that were awaiting approval when Vertex last quit.
  void fs.promises.rm(path.join(app.getPath('temp'), 'Vertex pending downloads'), { recursive: true, force: true }).catch(() => {})
  store = new JsonStore(dataPath('downloads.json'), (raw) =>
    Array.isArray(raw)
      ? (raw as DownloadItemState[]).filter((d) => d && typeof d.id === 'string').map((d) => ({ ...d, state: d.state === 'progressing' || d.state === 'paused' ? 'interrupted' : d.state }))
      : []
  )
}

export const listDownloads = () => store.data

function push(): void {
  if (timer) return
  timer = setTimeout(() => {
    timer = null
    broadcast('downloads', store.data)
    store.save(1000)
  }, 150)
}

function uniquePath(dir: string, name: string): string {
  const safe = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/^\.+/, '') || 'download'
  const ext = path.extname(safe)
  const base = safe.slice(0, safe.length - ext.length)
  let p = path.join(dir, safe)
  for (let i = 1; fs.existsSync(p); i++) p = path.join(dir, `${base} (${i})${ext}`)
  return p
}

// ---------- approval ----------
/** What the approval prompt shows. */
export interface DownloadInfo {
  filename: string
  url: string
  host: string
  page?: string // host of the page that started it, when different
  mime: string
  totalBytes: number
  secure: boolean
  executable: boolean
  disguised: boolean // e.g. invoice.pdf.exe
  isPrivate: boolean
  saveAs: boolean // "ask where to save" is on, so Save as… is the main button
}
export type DownloadChoice = 'save' | 'saveAs' | null
type Asker = (wc: WebContents | null, info: DownloadInfo) => Promise<DownloadChoice>
type SaveDialog = (wc: WebContents | null, defaultPath: string) => Promise<string | null>

let asker: Asker | null = null
let saveDialog: SaveDialog | null = null
let queue: Promise<unknown> = Promise.resolve()

export function setDownloadAsker(ask: Asker, pickPath: SaveDialog): void {
  asker = ask
  saveDialog = pickPath
}

// File types that can run code when opened on Windows.
const EXECUTABLE = new Set(
  'exe msi msix msixbundle appx appxbundle bat cmd com scr pif cpl ps1 psm1 vbs vbe js jse wsf wsh hta jar lnk reg dll sys inf application gadget msc msp mst iso img vhd vhdx'.split(' ')
)
const DOC_LIKE = new Set('pdf doc docx xls xlsx ppt pptx txt jpg jpeg png gif mp3 mp4 zip rar 7z html htm'.split(' '))

export function describeDownload(filename: string, url: string, mime: string, totalBytes: number, pageUrl: string | undefined, isPrivate: boolean): DownloadInfo {
  const parts = filename.toLowerCase().split('.')
  const ext = parts.length > 1 ? parts[parts.length - 1] : ''
  const inner = parts.length > 2 ? parts[parts.length - 2] : ''
  let host = ''
  let secure = false
  try {
    const u = new URL(url)
    host = u.protocol === 'blob:' || u.protocol === 'data:' ? 'this page' : u.hostname
    secure = u.protocol === 'https:' || u.protocol === 'blob:' || u.protocol === 'data:'
  } catch {
    host = 'unknown'
  }
  let page: string | undefined
  try {
    const pu = pageUrl ? new URL(pageUrl) : null
    const p = pu && /^https?:$/.test(pu.protocol) ? pu.hostname : ''
    if (p && p !== host) page = p
  } catch {
    /* ignore */
  }
  return {
    filename,
    url: url.slice(0, 2000),
    host,
    page,
    mime: mime || 'unknown',
    totalBytes,
    secure,
    executable: EXECUTABLE.has(ext),
    disguised: EXECUTABLE.has(ext) && DOC_LIKE.has(inner),
    isPrivate,
    saveAs: settings.value.privacy.askWhereToSave
  }
}

async function moveFile(from: string, to: string): Promise<void> {
  try {
    await fs.promises.rename(from, to)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EXDEV') throw e
    await fs.promises.copyFile(from, to)
    await fs.promises.unlink(from)
  }
}

export function wireDownloads(ses: Session, isPrivate: boolean): void {
  if (wired.has(ses)) return
  wired.add(ses)
  ses.on('will-download', (_e, item, wc) => {
    const approve = settings.value.privacy.approveDownloads && asker
    if (!approve) {
      if (!settings.value.privacy.askWhereToSave) item.setSavePath(uniquePath(app.getPath('downloads'), item.getFilename()))
      return track(item, isPrivate)
    }
    // Awaiting approval: hold the file in a private temp folder. Pausing alone isn't enough (data
    // already in flight still lands), so nothing reaches Downloads until you choose Save.
    const holdDir = path.join(app.getPath('temp'), 'Vertex pending downloads', uid('h'))
    fs.mkdirSync(holdDir, { recursive: true })
    item.setSavePath(uniquePath(holdDir, item.getFilename()))
    item.pause()
    let ended: 'completed' | 'cancelled' | 'interrupted' | null = null
    item.once('done', (_ev, state) => (ended = state))
    const discard = () => {
      const rm = () => void fs.promises.rm(holdDir, { recursive: true, force: true }).catch(() => {})
      if (ended) rm()
      else {
        item.once('done', rm)
        item.cancel()
      }
    }
    const page = wc && !wc.isDestroyed() ? wc : null
    const info = describeDownload(item.getFilename(), item.getURL(), item.getMimeType(), item.getTotalBytes(), page?.getURL(), isPrivate)
    // One prompt at a time.
    queue = queue.then(async () => {
      const choice = await asker!(page && !page.isDestroyed() ? page : null, info).catch(() => null)
      if (!choice || ended === 'cancelled' || ended === 'interrupted') return discard()
      let dest = uniquePath(app.getPath('downloads'), item.getFilename())
      if (choice === 'saveAs') {
        const picked = await saveDialog?.(page && !page.isDestroyed() ? page : null, dest)
        if (!picked) return discard()
        dest = picked
      }
      track(item, isPrivate, { dest, holdDir, ended })
      if (!ended) item.resume()
    })
  })
}

/** Approved download being held in a temp folder: where it goes, and whether it already finished. */
interface Held {
  dest: string
  holdDir: string
  ended: 'completed' | 'cancelled' | 'interrupted' | null
}

function track(item: DownloadItem, isPrivate: boolean, held?: Held): void {
  const id = uid('d')
  const shownPath = () => held?.dest ?? item.getSavePath()
  const st: DownloadItemState = {
    id,
    filename: path.basename(shownPath()) || item.getFilename(),
    path: shownPath(),
    url: item.getURL(),
    totalBytes: item.getTotalBytes(),
    receivedBytes: item.getReceivedBytes(),
    state: 'progressing',
    startedAt: Date.now()
  }
  if (!isPrivate) store.data.unshift(st)
  store.data = store.data.slice(0, 300)
  onStart?.()
  const finish = async (state: 'completed' | 'cancelled' | 'interrupted') => {
    st.receivedBytes = item.getReceivedBytes()
    st.totalBytes = item.getTotalBytes()
    st.state = state
    live.delete(id)
    if (held) {
      if (state === 'completed') {
        try {
          await moveFile(item.getSavePath(), held.dest)
        } catch {
          // Couldn't move it (e.g. destination locked): point the list at where it really is.
          st.path = item.getSavePath()
          held = undefined
        }
      }
      if (held) void fs.promises.rm(held.holdDir, { recursive: true, force: true }).catch(() => {})
    } else {
      st.path = item.getSavePath()
      st.filename = path.basename(st.path) || st.filename
    }
    push()
  }
  if (held?.ended) {
    void finish(held.ended)
    return
  }
  live.set(id, item)
  item.on('updated', (_ev, state) => {
    st.path = shownPath()
    st.filename = path.basename(st.path) || st.filename
    st.receivedBytes = item.getReceivedBytes()
    st.totalBytes = item.getTotalBytes()
    st.state = state === 'interrupted' ? 'interrupted' : item.isPaused() ? 'paused' : 'progressing'
    push()
  })
  item.once('done', (_ev, state) => void finish(state))
  push()
}

export function downloadAction(id: string, op: 'pause' | 'resume' | 'cancel' | 'open' | 'show' | 'remove' | 'clear'): void {
  if (op === 'clear') {
    store.data = store.data.filter((d) => d.state === 'progressing' || d.state === 'paused')
    return push()
  }
  const st = store.data.find((d) => d.id === id)
  const item = live.get(id)
  switch (op) {
    case 'pause':
      item?.pause()
      break
    case 'resume':
      if (item?.canResume()) item.resume()
      break
    case 'cancel':
      item?.cancel()
      break
    case 'open':
      if (st && st.state === 'completed' && fs.existsSync(st.path)) void shell.openPath(st.path)
      break
    case 'show':
      if (st && fs.existsSync(st.path)) shell.showItemInFolder(st.path)
      break
    case 'remove':
      store.data = store.data.filter((d) => d.id !== id)
      break
  }
  push()
}

export function activeDownloadCount(): number {
  return store.data.filter((d) => d.state === 'progressing').length
}

export function clearDownloadList(): void {
  store.data = store.data.filter((d) => d.state === 'progressing' || d.state === 'paused')
  push()
}

export function flushDownloads(): void {
  store?.flush()
}
