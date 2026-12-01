// Reads the bundled Bible texts (resources/bible, inside app.asar in an installed Vertex). One book is
// read and unpacked per request and only the chapter asked for is kept, so nothing stays in memory here.
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { promisify } from 'node:util'
import { bookByOsis } from '@shared/bible/books'
import { TRANSLATION_IDS, type BibleChapter, type StoredChapter, type TranslationId } from '@shared/bible/types'

const brotli = promisify(zlib.brotliDecompress)
const MAX_BOOK = 4 * 1024 * 1024

export interface BibleIndexFile {
  format: number
  translations: Record<TranslationId, { verses: number; redLetter: boolean; omitted: string[]; books: Record<string, { sha256: string; verses: number[] }> }>
}

export async function readIndex(dir: string): Promise<BibleIndexFile> {
  return JSON.parse(await fs.promises.readFile(path.join(dir, 'index.json'), 'utf8')) as BibleIndexFile
}

export async function readBook(dir: string, translation: TranslationId, book: string): Promise<StoredChapter[]> {
  if (!TRANSLATION_IDS.includes(translation) || !bookByOsis(book)) throw new Error('Unknown book')
  const packed = await fs.promises.readFile(path.join(dir, translation, book + '.br'))
  const data = JSON.parse((await brotli(packed, { maxOutputLength: MAX_BOOK })).toString('utf8')) as { f: number; t: string; b: string; c: StoredChapter[] }
  if (data.f !== 1 || data.t !== translation || data.b !== book) throw new Error('Damaged Bible data')
  return data.c
}

export async function readChapter(dir: string, translation: TranslationId, book: string, chapter: number): Promise<BibleChapter> {
  const b = bookByOsis(book)
  if (!b || !Number.isInteger(chapter) || chapter < 1 || chapter > b.chapters) throw new Error('Unknown chapter')
  const c = (await readBook(dir, translation, book))[chapter - 1]
  return {
    translation,
    book,
    chapter,
    ...(c.t ? { title: c.t } : {}),
    headings: c.h ?? [],
    verses: c.v.map((text, i) => {
      const lines = c.l?.[i + 1]
      const red = c.r?.[i + 1]
      return { n: i + 1, text, ...(lines ? { lines } : {}), ...(red ? { red } : {}) }
    })
  }
}
