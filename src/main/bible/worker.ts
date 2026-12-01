// Bible worker thread: builds the search index and answers searches, so neither ever blocks the browser.
// If the index can't be opened or turns out damaged, the thread answers, ends, and the next search
// starts a new one (which builds a new index).
import { parentPort, workerData } from 'node:worker_threads'
import { TRANSLATION_IDS, type BibleSearchResult, type TranslationId } from '@shared/bible/types'
import { BibleSearchDb, isDamaged, removeIndex } from './searchdb'
import { readIndex } from './text'

export interface SearchRequest {
  id: number
  translation: TranslationId
  query: string
  limit: number
  offset: number
}
export type WorkerReply = { id: number; result: BibleSearchResult } | { id: number; error: string } | { building: boolean }

const port = parentPort!
const { dir, file, first } = workerData as { dir: string; file: string; first: TranslationId }
const send = (m: WorkerReply) => port.postMessage(m)
const text = (err: unknown) => (err instanceof Error ? err.message : String(err))
// After the replies already posted have left.
const end = () => setTimeout(() => process.exit(0), 50)

const queue: TranslationId[] = [first, ...TRANSLATION_IDS.filter((t) => t !== first)]
const waiting: SearchRequest[] = []
let db: BibleSearchDb | null = null
let failed = ''

function answer(r: SearchRequest): void {
  if (!db) return send({ id: r.id, error: failed })
  try {
    // Someone is waiting for this one: build it next.
    if (!db.isReady(r.translation) && queue.includes(r.translation)) queue.unshift(...queue.splice(queue.indexOf(r.translation), 1))
    send({ id: r.id, result: db.search(r.translation, r.query, r.limit, r.offset) })
  } catch (err) {
    failed = text(err)
    send({ id: r.id, error: failed })
    if (!isDamaged(err)) return
    queue.length = 0
    db.close()
    db = null
    removeIndex(file)
    end()
  }
}

port.on('message', (r: SearchRequest) => {
  if (db || failed) answer(r)
  else waiting.push(r)
})

async function main(): Promise<void> {
  try {
    db = new BibleSearchDb(file, dir, await readIndex(dir))
  } catch (err) {
    failed = text(err)
    end()
  }
  for (const r of waiting.splice(0)) answer(r)
  while (db && queue.length) {
    const t = queue.shift()!
    try {
      await db.build(t, () => new Promise((r) => setImmediate(r)))
    } catch (err) {
      if (db) console.error(`Bible search index (${t}) failed:`, err)
    }
  }
  send({ building: false })
}

void main()
