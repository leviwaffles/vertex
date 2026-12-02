// Settings › Bible (settings.bible).
import { DEFAULT_TRANSLATION, TRANSLATION_IDS, type TranslationId } from './types'

export interface BibleSettings {
  translation: TranslationId
  /** Scripture text only; everything else is Plex Mono. */
  font: 'mono' | 'serif'
  verseNumbers: 'superscript' | 'inline' | 'hidden'
  /** Words of Jesus in red, where the translation marks them. */
  redLetter: boolean
  /** "b john 3:16" in the address bar goes to Scripture Search. */
  keyword: boolean
}

export const BIBLE_DEFAULTS: BibleSettings = { translation: DEFAULT_TRANSLATION, font: 'mono', verseNumbers: 'superscript', redLetter: false, keyword: true }

const oneOf = <T extends string>(x: unknown, list: readonly T[], fallback: T): T => list.find((v) => v === x) ?? fallback

export function cleanBibleSettings(s: BibleSettings): BibleSettings {
  return {
    translation: oneOf(s.translation, TRANSLATION_IDS, BIBLE_DEFAULTS.translation),
    font: oneOf(s.font, ['mono', 'serif'], BIBLE_DEFAULTS.font),
    verseNumbers: oneOf(s.verseNumbers, ['superscript', 'inline', 'hidden'], BIBLE_DEFAULTS.verseNumbers),
    redLetter: s.redLetter === true,
    keyword: typeof s.keyword === 'boolean' ? s.keyword : BIBLE_DEFAULTS.keyword
  }
}
