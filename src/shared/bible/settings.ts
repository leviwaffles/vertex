// Settings › Bible (settings.bible).
import { DEFAULT_TRANSLATION, TRANSLATIONS, isOnline, isReading, type ReadingId } from './types'

/** Which online translations are set up. The keys themselves are never here (main keeps them encrypted). */
export interface OnlineSettings {
  /** An ESV API key is saved. */
  esv: boolean
  /** The API.Bible translation you chose (its key is saved), or null. */
  api: { id: string; short: string; name: string } | null
}

export interface BibleSettings {
  translation: ReadingId
  /** Scripture text only; everything else is Plex Mono. */
  font: 'mono' | 'serif'
  verseNumbers: 'superscript' | 'inline' | 'hidden'
  /** Words of Jesus in red, where the translation marks them. */
  redLetter: boolean
  /** "b john 3:16" in the address bar goes to Scripture Search. */
  keyword: boolean
  online: OnlineSettings
}

export const BIBLE_DEFAULTS: BibleSettings = { translation: DEFAULT_TRANSLATION, font: 'mono', verseNumbers: 'superscript', redLetter: false, keyword: true, online: { esv: false, api: null } }

const oneOf = <T extends string>(x: unknown, list: readonly T[], fallback: T): T => list.find((v) => v === x) ?? fallback
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const str = (x: unknown, max: number) => (typeof x === 'string' ? x.replace(/\p{Cc}/gu, ' ').trim().slice(0, max) : '')

function cleanOnline(x: unknown): OnlineSettings {
  const o = isObj(x) ? x : {}
  const a = isObj(o.api) ? o.api : null
  const id = a ? str(a.id, 64) : ''
  return {
    esv: o.esv === true,
    api: a && /^[A-Za-z0-9-]{1,64}$/.test(id) ? { id, short: str(a.short, 16) || 'API', name: str(a.name, 120) || 'API.Bible translation' } : null
  }
}

export function cleanBibleSettings(s: BibleSettings): BibleSettings {
  return {
    translation: isReading(s.translation) ? s.translation : BIBLE_DEFAULTS.translation,
    font: oneOf(s.font, ['mono', 'serif'], BIBLE_DEFAULTS.font),
    verseNumbers: oneOf(s.verseNumbers, ['superscript', 'inline', 'hidden'], BIBLE_DEFAULTS.verseNumbers),
    redLetter: s.redLetter === true,
    keyword: typeof s.keyword === 'boolean' ? s.keyword : BIBLE_DEFAULTS.keyword,
    online: cleanOnline(s.online)
  }
}

/** A translation's name and abbreviation, online ones included. */
export function readingName(t: ReadingId, b: Pick<BibleSettings, 'online'>): { name: string; short: string } {
  if (t === 'esv') return { name: 'English Standard Version', short: 'ESV' }
  if (t === 'api') return { name: b.online.api?.name ?? 'API.Bible translation', short: b.online.api?.short ?? 'API' }
  return TRANSLATIONS[t]
}

/** The online translations that are set up. */
export function onlineReady(b: Pick<BibleSettings, 'online'>): ('esv' | 'api')[] {
  return [...(b.online.esv ? (['esv'] as const) : []), ...(b.online.api ? (['api'] as const) : [])]
}

/** Online, and set up. */
export const usable = (t: ReadingId, b: Pick<BibleSettings, 'online'>): boolean => !isOnline(t) || onlineReady(b).includes(t)
