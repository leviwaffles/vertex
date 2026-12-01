// Bible data types, shared by main and the renderer.

/** The bundled, public-domain translations. `bsb` is the default. */
export const TRANSLATIONS = {
  bsb: { name: 'Berean Standard Bible', short: 'BSB' },
  kjv: { name: 'King James Version', short: 'KJV' },
  web: { name: 'World English Bible', short: 'WEB' },
  asv: { name: 'American Standard Version', short: 'ASV' }
} as const

export type TranslationId = keyof typeof TRANSLATIONS
export const TRANSLATION_IDS = Object.keys(TRANSLATIONS) as TranslationId[]
export const DEFAULT_TRANSLATION: TranslationId = 'bsb'

/**
 * One chapter as stored (resources/bible/<translation>/<OSIS book>.br is brotli-compressed
 * `{ f: 1, t, b, c: StoredChapter[] }`). Verse text is plain: no markup, poetry lines joined by spaces.
 */
export interface StoredChapter {
  /** Verse 1 is at index 0. null: this translation leaves the verse out (a textual variant). */
  v: (string | null)[]
  /** Psalm title ("A Psalm of David…"). */
  t?: string
  /** Headings: [before this verse, text]. A number past the last verse is a closing note. */
  h?: [number, string][]
  /** Line breaks by verse: [offset of the line's first character, kind]. */
  l?: Record<string, [number, LineKind][]>
  /** Words of Jesus by verse: [start, end) offsets. */
  r?: Record<string, [number, number][]>
}

/** 0 new paragraph, 1 poetry line, 2 indented poetry line, 3 and 4 the same after a stanza break. */
export type LineKind = 0 | 1 | 2 | 3 | 4

export interface BibleVerse {
  n: number
  text: string | null
  lines?: [number, LineKind][]
  red?: [number, number][]
}

export interface BibleChapter {
  translation: TranslationId
  /** OSIS id, such as "John". */
  book: string
  chapter: number
  title?: string
  headings: [number, string][]
  verses: BibleVerse[]
}

export interface BibleHit {
  book: string
  chapter: number
  verse: number
  text: string
  /** Matches in `text`: [start, end) offsets. */
  marks: [number, number][]
}

export interface BibleSearchResult {
  /** false while the search index for this translation is still being built (see `progress`). */
  ready: boolean
  /** 0 to 1, for the translation asked for. */
  progress: number
  total: number
  hits: BibleHit[]
}

export interface BibleInfo {
  translations: { id: TranslationId; name: string; short: string; verses: number; redLetter: boolean }[]
}
