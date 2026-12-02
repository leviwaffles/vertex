// The Passage Reader's place, kept per widget, and moving a chapter back or forward. Pure.
import { BOOKS, bookByOsis } from './books'
import { TRANSLATION_IDS, type TranslationId } from './types'

/** Saved per widget: where you were and how you read. */
export interface ReaderPos {
  book: string
  chapter: number
  /** The first verse on screen. */
  top: number
  t?: TranslationId
  t2?: TranslationId
  par?: boolean
  zoom?: number
}

export const START: ReaderPos = { book: 'John', chapter: 1, top: 1 }
const isT = (x: unknown): x is TranslationId => TRANSLATION_IDS.includes(x as TranslationId)

/** A saved position, or the start when it's damaged. */
export function cleanPos(x: unknown): ReaderPos {
  const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>
  const book = bookByOsis(String(o.book ?? ''))
  if (!book) return { ...START }
  const chapter =
    Number.isInteger(o.chapter) && (o.chapter as number) >= 1 && (o.chapter as number) <= book.chapters
      ? (o.chapter as number)
      : 1
  const top =
    Number.isInteger(o.top) && (o.top as number) >= 1 && (o.top as number) <= 176 ? (o.top as number) : 1
  const zoom = o.zoom === 1 || o.zoom === 2 ? o.zoom : 0
  return {
    book: book.osis,
    chapter,
    top,
    ...(isT(o.t) ? { t: o.t } : {}),
    ...(isT(o.t2) ? { t2: o.t2 } : {}),
    ...(o.par === true ? { par: true } : {}),
    ...(zoom ? { zoom } : {})
  }
}

/** The chapter before or after, across books; null at either end of the Bible. */
export function stepChapter(
  book: string,
  chapter: number,
  dir: -1 | 1
): { book: string; chapter: number } | null {
  const b = bookByOsis(book)
  if (!b) return null
  if (chapter + dir >= 1 && chapter + dir <= b.chapters) return { book, chapter: chapter + dir }
  const nb = BOOKS[b.order - 1 + dir]
  return nb ? { book: nb.osis, chapter: dir > 0 ? 1 : nb.chapters } : null
}
