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
 * Online translations (Stage 7), read with your own key: the ESV from api.esv.org, and one translation of
 * your choice from API.Bible (such as the NLT, if your key has it). Without a key or a connection, the
 * default bundled translation is shown instead, with a small note.
 */
export const ONLINE_IDS = ['esv', 'api'] as const
export type OnlineId = (typeof ONLINE_IDS)[number]
/** Anything a widget can read in: bundled or online. */
export type ReadingId = TranslationId | OnlineId
export const READING_IDS: readonly ReadingId[] = [...TRANSLATION_IDS, ...ONLINE_IDS]
export const isOnline = (t: unknown): t is OnlineId => t === 'esv' || t === 'api'
export const isReading = (t: unknown): t is ReadingId => READING_IDS.includes(t as ReadingId)
/** The bundled translation used for search, and when an online one can't be read. */
export const bundledFor = (t: ReadingId, fallback: TranslationId = DEFAULT_TRANSLATION): TranslationId => (isOnline(t) ? fallback : t)

/** What an online passage must show under it: its name, the copyright notice and the links its terms ask for. */
export interface Attribution {
  /** "ESV", "NLT". */
  short: string
  /** The copyright notice. */
  notice: string
  links: { label: string; url: string }[]
}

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
  translation: ReadingId
  /** OSIS id, such as "John". */
  book: string
  chapter: number
  title?: string
  headings: [number, string][]
  verses: BibleVerse[]
  /** Online translations: show this under the text. */
  attribution?: Attribution
  /** An online translation couldn't be read, so this is the bundled one instead. */
  fallback?: { wanted: ReadingId; reason: 'key' | 'offline' | 'error' }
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
  /** Online translations with a key saved. */
  online: { id: OnlineId; name: string; short: string }[]
}
