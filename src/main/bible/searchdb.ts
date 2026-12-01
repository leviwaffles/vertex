// The full-text index: an SQLite FTS5 file (node:sqlite, as History uses) in the profile folder, built
// from the bundled texts. It holds nothing personal and is rebuilt whenever it's missing, damaged or
// older than the texts. Runs in the Bible worker thread only (worker.ts); the unit tests use it directly.
import fs from 'node:fs'
import { DatabaseSync, type StatementSync } from 'node:sqlite'
import { BOOKS } from '@shared/bible/books'
import type { BibleHit, BibleSearchResult, TranslationId } from '@shared/bible/types'
import { findMarks, fold, ftsExpression, parseQuery } from './query'
import { readBook, type BibleIndexFile } from './text'

const FORMAT = 1

/** The file is broken (SQLITE_CORRUPT, SQLITE_NOTADB), not merely busy. */
export const isDamaged = (err: unknown): boolean => [11, 26].includes((err as { errcode?: number } | null)?.errcode ?? 0)

export function removeIndex(file: string): void {
  for (const f of [file, file + '-journal']) fs.rmSync(f, { force: true })
}

const verseId = (order: number, chapter: number, verse: number) => order * 1_000_000 + chapter * 1000 + verse

export class BibleSearchDb {
  private db: DatabaseSync
  private statements = new Map<string, StatementSync>()
  private ready = new Set<TranslationId>()
  private done = new Map<TranslationId, number>()

  constructor(
    private file: string,
    private dir: string,
    private index: BibleIndexFile
  ) {
    try {
      this.db = this.open()
    } catch (err) {
      if (!isDamaged(err)) throw err
      removeIndex(file) // it can always be rebuilt
      this.db = this.open()
    }
    const rows = this.db.prepare('SELECT translation, version FROM built').all() as { translation: TranslationId; version: string }[]
    for (const r of rows) if (r.translation in index.translations && r.version === this.version(r.translation)) this.ready.add(r.translation)
  }

  private open(): DatabaseSync {
    const db = new DatabaseSync(this.file, { timeout: 5000 })
    try {
      db.exec(`
        PRAGMA journal_mode = DELETE;
        PRAGMA cache_size = -2048;
        CREATE TABLE IF NOT EXISTS built (translation TEXT PRIMARY KEY, version TEXT NOT NULL);
      `)
      db.prepare('SELECT count(*) FROM built').get()
    } catch (err) {
      db.close()
      throw err
    }
    return db
  }

  /** Changes when the texts or the index format change. */
  private version(t: TranslationId): string {
    const books = this.index.translations[t].books
    return `${FORMAT}:${BOOKS.map((b) => books[b.osis].sha256.slice(0, 8)).join('')}`
  }

  isReady(t: TranslationId): boolean {
    return this.ready.has(t)
  }

  progress(t: TranslationId): number {
    return this.ready.has(t) ? 1 : (this.done.get(t) ?? 0) / BOOKS.length
  }

  /**
   * Build one translation's index, in one transaction: an interrupted build leaves nothing behind.
   * `pause` runs between books so the thread can answer searches meanwhile.
   */
  async build(t: TranslationId, pause: () => Promise<void> = async () => {}): Promise<void> {
    if (this.ready.has(t)) return
    const db = this.db
    db.exec('BEGIN')
    try {
      db.exec(`
        DROP TABLE IF EXISTS fts_${t};
        DROP TABLE IF EXISTS verses_${t};
        CREATE TABLE verses_${t} (id INTEGER PRIMARY KEY, text TEXT NOT NULL);
        CREATE VIRTUAL TABLE fts_${t} USING fts5(text, content='', tokenize='unicode61');
      `)
      const addVerse = db.prepare(`INSERT INTO verses_${t} (id, text) VALUES (?, ?)`)
      const addFts = db.prepare(`INSERT INTO fts_${t} (rowid, text) VALUES (?, ?)`)
      let n = 0
      for (const b of BOOKS) {
        const chapters = await readBook(this.dir, t, b.osis)
        chapters.forEach((c, ci) =>
          c.v.forEach((text, vi) => {
            if (!text) return
            const id = verseId(b.order, ci + 1, vi + 1)
            addVerse.run(id, text)
            addFts.run(id, fold(text))
          })
        )
        this.done.set(t, ++n)
        await pause()
      }
      db.exec(`INSERT INTO fts_${t}(fts_${t}) VALUES ('optimize')`)
      db.prepare('INSERT OR REPLACE INTO built (translation, version) VALUES (?, ?)').run(t, this.version(t))
      db.exec('COMMIT')
      this.ready.add(t)
    } catch (err) {
      this.done.delete(t)
      db.exec('ROLLBACK')
      throw err
    }
  }

  search(t: TranslationId, query: string, limit: number, offset: number): BibleSearchResult {
    const terms = parseQuery(query)
    if (!this.ready.has(t)) return { ready: false, progress: this.progress(t), total: 0, hits: [] }
    if (!terms.length) return { ready: true, progress: 1, total: 0, hits: [] }
    const match = ftsExpression(terms)
    const total = (this.prepare(`SELECT count(*) AS n FROM fts_${t} WHERE fts_${t} MATCH ?`).get(match) as { n: number }).n
    // Best matches first, then Bible order.
    const rows = this.prepare(
      `SELECT f.id, v.text FROM (SELECT rowid AS id, rank AS r FROM fts_${t} WHERE fts_${t} MATCH ? ORDER BY r, id LIMIT ? OFFSET ?) f JOIN verses_${t} v ON v.id = f.id ORDER BY f.r, f.id`
    ).all(match, limit, offset) as { id: number; text: string }[]
    const hits: BibleHit[] = rows.map(({ id, text }) => ({
      book: BOOKS[Math.floor(id / 1_000_000) - 1].osis,
      chapter: Math.floor(id / 1000) % 1000,
      verse: id % 1000,
      text,
      marks: findMarks(text, terms)
    }))
    return { ready: true, progress: 1, total, hits }
  }

  private prepare(sql: string): StatementSync {
    let s = this.statements.get(sql)
    if (!s) this.statements.set(sql, (s = this.db.prepare(sql)))
    return s
  }

  close(): void {
    this.db.close()
  }
}
