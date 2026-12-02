// Verse numbering: your highlights and notes are kept by KJV-numbered key ("Rom.16.25"), and every bundled
// translation numbers verses the same way except one place: the WEB has Romans 16:25–27 as 14:24–26
// (its 16:25 is empty). These map between a translation's own numbers and the keys. Pure.
import type { TranslationId } from './types'
import type { VerseKey } from './userdata'

export interface Loc {
  chapter: number
  verse: number
}

interface Move {
  book: string
  /** In the translation: chapter, first and last verse. */
  from: [number, number, number]
  /** In KJV numbering: chapter and first verse. */
  to: [number, number]
}

const MOVES: Partial<Record<TranslationId, Move[]>> = {
  web: [{ book: 'Rom', from: [14, 24, 26], to: [16, 25] }]
}

/** The KJV-numbered place of a translation's verse; null for a slot that only exists because text moved away. */
export function toKjv(t: TranslationId, book: string, chapter: number, verse: number): Loc | null {
  for (const m of MOVES[t] ?? []) {
    if (m.book !== book) continue
    const [c, a, b] = m.from
    if (chapter === c && verse >= a && verse <= b) return { chapter: m.to[0], verse: m.to[1] + verse - a }
    // Where the moved verses would have been in this translation (WEB Romans 16:25).
    if (chapter === m.to[0] && verse >= m.to[1] && verse <= m.to[1] + b - a) return null
  }
  return { chapter, verse }
}

/** Where a KJV-numbered verse is in a translation. */
export function fromKjv(t: TranslationId, book: string, chapter: number, verse: number): Loc {
  for (const m of MOVES[t] ?? []) {
    if (m.book !== book) continue
    const [c, a, b] = m.from
    if (chapter === m.to[0] && verse >= m.to[1] && verse <= m.to[1] + b - a)
      return { chapter: c, verse: a + verse - m.to[1] }
  }
  return { chapter, verse }
}

/** The key highlights and notes are stored under, for a verse as the translation numbers it. */
export function verseKey(t: TranslationId, book: string, chapter: number, verse: number): VerseKey | null {
  const k = toKjv(t, book, chapter, verse)
  return k ? `${book}.${k.chapter}.${k.verse}` : null
}
