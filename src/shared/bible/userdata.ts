// The user's own Bible content: highlights, notes, saved verses, prayer list, reading plans, memory
// verses. One document (userData/bible-user.json), separate from boards and widgets, so it survives
// removing a widget. Everything read from disk, a widget or an imported file goes through the cleaners
// here. Pure; the store is src/main/bible/userstore.ts.
import { bookByOsis } from './books'
import { TRANSLATION_IDS, type TranslationId } from './types'

export type Accent = 1 | 2 | 3

/** One verse, "John.3.16". Numbering is the KJV's, so it means the same in every translation. */
export type VerseKey = string

interface Item {
  id: string
  /** Created and last changed, ms. */
  at: number
  updated: number
}

/** A verse, or verses up to `end` of the same chapter. */
interface AtVerse {
  ref: VerseKey
  end?: number
}

export interface Highlight {
  accent: Accent
  at: number
}

export interface BibleNote extends Item, AtVerse {
  text: string
}

export interface SavedVerse extends Item, AtVerse {
  translation: TranslationId
  tags: string[]
  accent?: Accent
}

export interface Prayer extends Item {
  text: string
  person?: string
  ref?: VerseKey
  end?: number
  /** When it was marked answered. Answered prayers are kept. */
  answered?: number
}

export interface PlanProgress extends Item {
  /** A built-in plan's id, or "custom". */
  plan: string
  name: string
  days: number
  /** The day it started, "2026-12-01". */
  start: string
  missed: 'catchUp' | 'shift'
  /** Custom plans: OSIS book ids. */
  books?: string[]
  /** Passages read: "day:passage" (both from 0) -> the date they were checked off. */
  done: Record<string, string>
}

export interface MemoryVerse extends Item, AtVerse {
  translation: TranslationId
  /** Position on the review intervals, 0 to 9. */
  step: number
  /** Next review, "2026-12-01". */
  due: string
  /** Fill-in level: 0 none hidden, 1 every third word, 2 every second, 3 all. */
  fill: 0 | 1 | 2 | 3
  reviews: number
}

export interface BibleUserData {
  version: 1
  highlights: Record<VerseKey, Highlight>
  notes: BibleNote[]
  saved: SavedVerse[]
  prayers: Prayer[]
  plans: PlanProgress[]
  memory: MemoryVerse[]
}

export type ListKind = 'notes' | 'saved' | 'prayers' | 'plans' | 'memory'
export type BibleKind = 'highlights' | ListKind
export const LIST_KINDS: readonly ListKind[] = ['notes', 'saved', 'prayers', 'plans', 'memory']
export const BIBLE_KINDS: readonly BibleKind[] = ['highlights', ...LIST_KINDS]

/** How each kind is named to the user: one, several. */
export const KIND_NAMES: Record<BibleKind, [string, string]> = {
  highlights: ['highlight', 'highlights'],
  notes: ['note', 'notes'],
  saved: ['saved verse', 'saved verses'],
  prayers: ['prayer', 'prayers'],
  plans: ['reading plan', 'reading plans'],
  memory: ['memory verse', 'memory verses']
}

/** Most entries kept per kind, so a hostile file can't fill the disk or the page. */
export const LIMITS: Record<BibleKind, number> = { highlights: 35_000, notes: 5000, saved: 5000, prayers: 5000, plans: 100, memory: 2000 }
const MAX_NOTE = 10_000
export const MAX_STEP = 9

export const emptyUserData = (): BibleUserData => ({ version: 1, highlights: {}, notes: [], saved: [], prayers: [], plans: [], memory: [] })

// ---------------- field cleaners ----------------
type Rec = Record<string, unknown>
const isObj = (x: unknown): x is Rec => !!x && typeof x === 'object' && !Array.isArray(x)
const ID = /^[A-Za-z0-9_-]{1,40}$/
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/
const PLAN = /^[a-z0-9-]{1,40}$/
const DONE = /^\d{1,4}:\d{1,3}$/

/** "John.3.16" if it names a possible verse. Verse numbers are only bounded (the longest chapter has 176). */
export function cleanVerseKey(x: unknown): VerseKey | null {
  if (typeof x !== 'string') return null
  const m = /^([1-3]?[A-Za-z]{2,7})\.([1-9]\d{0,2})\.([1-9]\d{0,2})$/.exec(x)
  const book = m && bookByOsis(m[1])
  return m && book && Number(m[2]) <= book.chapters && Number(m[3]) <= 176 ? x : null
}

export function parseVerseKey(key: VerseKey): { book: string; chapter: number; verse: number } {
  const [book, chapter, verse] = key.split('.')
  return { book, chapter: Number(chapter), verse: Number(verse) }
}

// Control characters and lone surrogates out; newlines stay in multi-line text.
const text = (x: unknown, max: number, multiline = false): string => {
  if (typeof x !== 'string') return ''
  const s = x
    .slice(0, max * 2)
    .replace(/\r\n?/g, '\n')
    .replace(multiline ? /[^\P{Cc}\n]+/gu : /\p{Cc}+/gu, ' ')
    .trim()
  return s.slice(0, max).replace(/\p{Cs}/gu, '').trim()
}
const when = (x: unknown, fallback: number): number => (typeof x === 'number' && Number.isFinite(x) && x > 0 && x < 8.64e15 ? Math.floor(x) : fallback)
const whole = (x: unknown, min: number, max: number, fallback: number): number => (Number.isInteger(x) ? Math.min(max, Math.max(min, x as number)) : fallback)
const accentOf = (x: unknown): Accent | undefined => (x === 1 || x === 2 || x === 3 ? x : undefined)

/** A real calendar day, "2026-12-01". */
export function cleanDay(x: unknown): string | null {
  const m = typeof x === 'string' ? DAY.exec(x) : null
  if (!m) return null
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  return Number(m[1]) >= 1900 && d.toISOString().slice(0, 10) === x ? (x as string) : null
}

/** This computer's calendar day for a time. */
export function localDay(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const translationOf = (x: unknown): TranslationId => TRANSLATION_IDS.find((t) => t === x) ?? 'bsb'

function atVerse(x: Rec): AtVerse | null {
  const ref = cleanVerseKey(x.ref)
  if (!ref) return null
  const first = parseVerseKey(ref).verse
  const end = whole(x.end, 0, 176, 0)
  return end > first ? { ref, end } : { ref }
}

function tagsOf(x: unknown): string[] {
  const seen = new Map<string, string>()
  for (const t of Array.isArray(x) ? x.slice(0, 100) : []) {
    const s = text(t, 40)
    if (s && !seen.has(s.toLowerCase()) && seen.size < 13) seen.set(s.toLowerCase(), s)
  }
  return [...seen.values()]
}

const CLEAN: { [K in ListKind]: (x: Rec, base: Item, now: number) => BibleUserData[K][number] | null } = {
  notes: (x, base) => {
    const at = atVerse(x)
    const t = text(x.text, MAX_NOTE, true)
    return at && t ? { ...base, ...at, text: t } : null
  },
  saved: (x, base) => {
    const at = atVerse(x)
    if (!at) return null
    const accent = accentOf(x.accent)
    return { ...base, ...at, translation: translationOf(x.translation), tags: tagsOf(x.tags), ...(accent ? { accent } : {}) }
  },
  prayers: (x, base) => {
    const t = text(x.text, 2000, true)
    if (!t) return null
    const person = text(x.person, 80)
    const answered = when(x.answered, 0)
    return { ...base, text: t, ...(person ? { person } : {}), ...(atVerse(x) ?? {}), ...(answered ? { answered } : {}) }
  },
  plans: (x, base, now) => {
    const name = text(x.name, 80)
    const plan = typeof x.plan === 'string' && PLAN.test(x.plan) ? x.plan : null
    if (!name || !plan) return null
    const books = Array.isArray(x.books) ? [...new Set(x.books.slice(0, 200).filter((b): b is string => typeof b === 'string' && !!bookByOsis(b)))] : []
    if (plan === 'custom' && !books.length) return null
    const days = whole(x.days, 1, 1500, 0)
    if (!days) return null
    const done: Record<string, string> = {}
    let n = 0
    for (const [k, d] of isObj(x.done) ? Object.entries(x.done) : []) {
      const day = cleanDay(d)
      if (DONE.test(k) && day && n++ < 20_000) done[k] = day
    }
    return { ...base, plan, name, days, start: cleanDay(x.start) ?? localDay(now), missed: x.missed === 'shift' ? 'shift' : 'catchUp', ...(books.length ? { books } : {}), done }
  },
  memory: (x, base, now) => {
    const at = atVerse(x)
    if (!at) return null
    return {
      ...base,
      ...at,
      translation: translationOf(x.translation),
      step: whole(x.step, 0, MAX_STEP, 0),
      due: cleanDay(x.due) ?? localDay(now),
      fill: whole(x.fill, 0, 3, 0) as MemoryVerse['fill'],
      reviews: whole(x.reviews, 0, 1_000_000, 0)
    }
  }
}

function cleanItem<K extends ListKind>(kind: K, raw: unknown, now: number): BibleUserData[K][number] | null {
  if (!isObj(raw) || typeof raw.id !== 'string' || !ID.test(raw.id)) return null
  // A time from the future (another computer's wrong clock) would win every merge: cap it.
  const at = Math.min(when(raw.at, now), now)
  return CLEAN[kind](raw, { id: raw.id, at, updated: Math.max(at, Math.min(when(raw.updated, at), now)) }, now)
}

/** Any value -> valid data; what isn't valid is left out (and counted). */
export function cleanUserDataCounted(raw: unknown, now = Date.now()): { data: BibleUserData; skipped: number } {
  const data = emptyUserData()
  let skipped = 0
  if (!isObj(raw)) return { data, skipped }
  let n = 0
  for (const [k, x] of isObj(raw.highlights) ? Object.entries(raw.highlights) : []) {
    const ref = cleanVerseKey(k)
    const accent = isObj(x) ? accentOf(x.accent) : undefined
    if (!ref || !accent || n >= LIMITS.highlights) skipped++
    else {
      data.highlights[ref] = { accent, at: Math.min(when((x as Rec).at, now), now) }
      n++
    }
  }
  for (const kind of LIST_KINDS) {
    const ids = new Set<string>()
    for (const x of Array.isArray(raw[kind]) ? (raw[kind] as unknown[]) : []) {
      const item = ids.size < LIMITS[kind] ? cleanItem(kind, x, now) : null
      if (!item || ids.has(item.id)) skipped++
      else {
        ids.add(item.id)
        ;(data[kind] as Item[]).push(item)
      }
    }
  }
  return { data, skipped }
}

export const cleanUserData = (raw: unknown): BibleUserData => cleanUserDataCounted(raw).data

// ---------------- edits ----------------
export type BibleEdit =
  | { op: 'highlight'; refs: VerseKey[]; accent: Accent | null }
  /** Add (no id) or replace (its id) one entry. */
  | { op: 'put'; kind: ListKind; item: unknown }
  | { op: 'remove'; kind: ListKind; id: string }

/**
 * Apply one edit from a widget. Returns the new data, which kind changed and the entry's id; throws on
 * anything invalid.
 */
export function applyEdit(data: BibleUserData, raw: unknown, now: number, newId: () => string): { data: BibleUserData; kind: BibleKind; id: string | null } {
  if (!isObj(raw)) throw new Error('Expected an edit')
  if (raw.op === 'highlight') {
    const refs = (Array.isArray(raw.refs) ? raw.refs.slice(0, 176) : []).map(cleanVerseKey)
    const accent = raw.accent === null ? null : accentOf(raw.accent)
    if (!refs.length || refs.includes(null) || accent === undefined) throw new Error('Not a highlight')
    const highlights = { ...data.highlights }
    for (const r of refs as VerseKey[]) {
      if (accent === null) delete highlights[r]
      else highlights[r] = { accent, at: now }
    }
    if (Object.keys(highlights).length > LIMITS.highlights) throw new Error('Too many highlights')
    return { data: { ...data, highlights }, kind: 'highlights', id: null }
  }
  const kind = LIST_KINDS.find((k) => k === raw.kind)
  if (!kind) throw new Error('Unknown kind')
  const list = data[kind] as Item[]
  if (raw.op === 'remove') {
    if (!list.some((x) => x.id === raw.id)) return { data, kind, id: null }
    return { data: { ...data, [kind]: list.filter((x) => x.id !== raw.id) }, kind, id: raw.id as string }
  }
  if (raw.op !== 'put' || !isObj(raw.item)) throw new Error('Unknown edit')
  const id = raw.item.id === undefined ? newId() : raw.item.id
  const i = list.findIndex((x) => x.id === id)
  if (raw.item.id !== undefined && i < 0) throw new Error('That entry no longer exists')
  const item = cleanItem(kind, { ...raw.item, id, at: i < 0 ? now : list[i].at, updated: now }, now)
  if (!item) throw new Error('Not a valid entry')
  if (i < 0 && list.length >= LIMITS[kind]) throw new Error(`You have ${LIMITS[kind]} ${KIND_NAMES[kind][1]}, the most Vertex keeps`)
  const next = [...list]
  if (i < 0) next.push(item)
  else next[i] = item
  return { data: { ...data, [kind]: next }, kind, id: item.id }
}

/** Without these kinds. */
export function dropKinds(data: BibleUserData, kinds: readonly BibleKind[]): BibleUserData {
  const out = { ...data }
  const none = emptyUserData()
  for (const k of kinds) (out as Rec)[k] = none[k]
  return out
}

/** Both sets of data; for the same entry the one changed last wins, and plan check-offs are combined. */
export function mergeUserData(a: BibleUserData, b: BibleUserData): BibleUserData {
  const out = emptyUserData()
  const add = (from: Record<VerseKey, Highlight>) => {
    for (const [k, x] of Object.entries(from)) if (!out.highlights[k] || x.at > out.highlights[k].at) out.highlights[k] = x
  }
  add(a.highlights)
  add(b.highlights)
  for (const kind of LIST_KINDS) {
    const map = new Map((a[kind] as Item[]).map((x) => [x.id, x]))
    for (const x of b[kind] as Item[]) {
      const mine = map.get(x.id)
      let win = !mine || x.updated > mine.updated ? x : mine
      if (kind === 'plans' && mine) win = { ...win, done: { ...(mine as PlanProgress).done, ...(x as PlanProgress).done } } as PlanProgress
      map.set(x.id, win)
    }
    ;(out[kind] as Item[]) = [...map.values()]
  }
  return out
}

export type BibleCounts = Record<BibleKind, number>

export function countUserData(d: BibleUserData): BibleCounts {
  return { highlights: Object.keys(d.highlights).length, notes: d.notes.length, saved: d.saved.length, prayers: d.prayers.length, plans: d.plans.length, memory: d.memory.length }
}

/** "3 notes, 1 prayer" (kinds with nothing left out; '' when there's nothing). */
export function describeCounts(c: BibleCounts, kinds: readonly BibleKind[] = BIBLE_KINDS): string {
  return kinds
    .filter((k) => c[k] > 0)
    .map((k) => `${c[k].toLocaleString('en-US')} ${KIND_NAMES[k][c[k] === 1 ? 0 : 1]}`)
    .join(', ')
}

// ---------------- the export file ----------------
export const exportUserData = (data: BibleUserData, now: number) => ({ vertexBible: 1, exportedAt: new Date(now).toISOString(), data })

/** Read an export file's content. Null: it isn't one. */
export function readExport(raw: unknown): { data: BibleUserData; skipped: number } | null {
  if (!isObj(raw) || raw.vertexBible !== 1 || !isObj(raw.data)) return null
  return cleanUserDataCounted(raw.data)
}
