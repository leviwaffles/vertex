// Bible service in main: chapters from the bundled texts, and search through the Bible worker thread.
// The worker starts with the first search (or warmSearch) and stops after a few idle minutes; nothing
// Bible-related runs or stays in memory for people who don't use it. No network, nothing recorded.
import { app } from 'electron'
import path from 'node:path'
import type { Worker } from 'node:worker_threads'
import { DEFAULT_TRANSLATION, TRANSLATIONS, TRANSLATION_IDS, type BibleChapter, type BibleInfo, type BibleSearchResult, type TranslationId } from '@shared/bible/types'
import { dataPath } from '../store'
import { readChapter, readIndex } from './text'
import type { SearchRequest, WorkerReply } from './worker'
import createWorker from './worker?nodeWorker'

// getAppPath() is the project folder in development and app.asar when installed.
const bibleDir = () => path.join(app.getAppPath(), 'resources', 'bible')
const IDLE = 5 * 60_000

export const bibleChapter = (t: TranslationId, book: string, chapter: number): Promise<BibleChapter> => readChapter(bibleDir(), t, book, chapter)

export async function bibleInfo(): Promise<BibleInfo> {
  const index = await readIndex(bibleDir())
  return { translations: TRANSLATION_IDS.map((id) => ({ id, ...TRANSLATIONS[id], verses: index.translations[id].verses, redLetter: index.translations[id].redLetter })) }
}

let worker: Worker | null = null
let building = false
let nextId = 1
let idleTimer: NodeJS.Timeout | null = null
let quitting = false
const pending = new Map<number, { resolve: (r: BibleSearchResult) => void; reject: (e: Error) => void }>()

function stop(reason: string): void {
  const w = worker
  worker = null
  building = false
  if (idleTimer) clearTimeout(idleTimer)
  idleTimer = null
  for (const p of pending.values()) p.reject(new Error(reason))
  pending.clear()
  void w?.terminate()
}

function touch(): void {
  if (idleTimer) clearTimeout(idleTimer)
  idleTimer = setTimeout(() => (building || pending.size ? touch() : stop('stopped')), IDLE)
  idleTimer.unref()
}

function start(first: TranslationId): Worker {
  if (worker) return worker
  building = true
  const w = createWorker({ workerData: { dir: bibleDir(), file: dataPath('bible-index.sqlite'), first } })
  worker = w
  w.on('message', (m: WorkerReply) => {
    if (w !== worker) return
    if ('building' in m) {
      building = m.building
      return
    }
    const p = pending.get(m.id)
    pending.delete(m.id)
    if ('error' in m) p?.reject(new Error(m.error))
    else p?.resolve(m.result)
  })
  const gone = (why: string) => {
    if (w === worker) stop(why)
  }
  w.on('error', (err) => {
    console.error('Bible worker:', err)
    gone('Search stopped unexpectedly')
  })
  w.on('exit', () => gone('Search stopped'))
  return w
}

app.on('will-quit', () => {
  quitting = true
  stop('quitting')
})

/** Start building the search index in the background, if it isn't there yet. */
export function warmSearch(first: TranslationId = DEFAULT_TRANSLATION): void {
  if (quitting) return
  start(first)
  touch()
}

export function bibleSearch(translation: TranslationId, query: string, limit: number, offset: number): Promise<BibleSearchResult> {
  if (quitting) return Promise.reject(new Error('quitting'))
  const w = start(translation)
  touch()
  return new Promise((resolve, reject) => {
    const r: SearchRequest = { id: nextId++, translation, query, limit, offset }
    pending.set(r.id, { resolve, reject })
    w.postMessage(r)
  })
}
