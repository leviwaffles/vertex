// Online translations: turning what the ESV API and API.Bible send into Vertex's chapter format, the notices
// their terms ask for, and the ESV's limit on stored verses. Pure; the requests are in src/main/bible/online.ts.
//
// ESV API (api.esv.org/docs): GET /v3/passage/text/?q=…, header "Authorization: Token <key>". Terms: no more
// than 500 verses or half of any book stored or shown at once, the copyright notice, "ESV" with each
// quotation and a link to www.esv.org, non-commercial use, no change to the words.
// API.Bible (docs.api.bible): GET /v1/bibles/{id}/chapters/{BOOK.n}, header "api-key: <key>". Terms: stored
// content no more than 30 days old, removed when the key goes, the Bible's copyright and a link to
// api.bible, and each fetched passage reported to FUMS (their usage counter).
import { BOOKS, bookByOsis } from './books'
import type { Attribution, BibleChapter, BibleVerse, LineKind } from './types'
import { VERSE_COUNTS } from './versecounts'

/** USFM book codes (API.Bible chapter ids are "JHN.3"), in canonical order. */
const USFM =
  'GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV'.split(
    ' '
  )
export const usfmOf = (osis: string): string | null => {
  const b = bookByOsis(osis)
  return b ? USFM[b.order - 1] : null
}
export const osisOfUsfm = (code: string): string | null => {
  const i = USFM.indexOf(code.toUpperCase())
  return i < 0 ? null : BOOKS[i].osis
}

// ---------------- notices ----------------
export const ESV_NOTICE =
  'Scripture quotations are from the ESV® Bible (The Holy Bible, English Standard Version®), © 2001 by Crossway, a publishing ministry of Good News Publishers. Used by permission. All rights reserved. The ESV text may not be quoted in any publication made available to the public by a Creative Commons license. The ESV may not be translated into any other language.'

export const esvAttribution = (): Attribution => ({
  short: 'ESV',
  notice: ESV_NOTICE,
  links: [{ label: 'esv.org', url: 'https://www.esv.org/' }]
})

export function apiAttribution(short: string, name: string, copyright: string): Attribution {
  const notice = copyright.trim() ? `${name} (${short}). ${clean(copyright)}` : `${name} (${short}).`
  return { short, notice, links: [{ label: 'api.bible', url: 'https://api.bible' }] }
}

/** Text from a server: no control characters or markup, spaces tidied. */
function clean(s: string): string {
  return s
    .replace(/<[^>]*>/g, ' ')
    .replace(/\p{Cc}+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 2000)
}

// ---------------- ESV ----------------
/** The query for one chapter: "John 3", "Song of Solomon 2". */
export function esvQuery(book: string, chapter: number): string {
  return `${bookByOsis(book)!.name} ${chapter}`
}

/** The ESV request's options: plain verses with numbers, nothing else (headings, footnotes and copyright are shown by Vertex). */
export const ESV_PARAMS: Record<string, string> = {
  'include-passage-references': 'false',
  'include-verse-numbers': 'true',
  'include-first-verse-numbers': 'true',
  'include-footnotes': 'false',
  'include-footnote-body': 'false',
  'include-headings': 'false',
  'include-short-copyright': 'false',
  'include-copyright': 'false',
  'include-passage-horizontal-lines': 'false',
  'include-heading-horizontal-lines': 'false',
  'include-selahs': 'true',
  'indent-paragraphs': '0',
  'indent-poetry': 'false',
  'line-length': '0'
}

/**
 * The ESV's plain text ("[1] In the beginning… [2] …") as verses. A blank line starts a paragraph, a single
 * line break a poetry line. Throws when it isn't the chapter asked for.
 */
export function parseEsv(json: unknown, book: string, chapter: number): BibleChapter {
  const o = json as { passages?: unknown; parsed?: unknown }
  const text =
    Array.isArray(o?.passages) && typeof o.passages[0] === 'string' ? (o.passages[0] as string) : null
  if (text === null) throw new Error('No passage in the reply')
  // parsed: [[43003001, 43003036]] — book (2 digits) chapter (3) verse (3).
  const first = Array.isArray(o.parsed) && Array.isArray(o.parsed[0]) ? Number(o.parsed[0][0]) : NaN
  const b = bookByOsis(book)!
  if (
    Number.isFinite(first) &&
    (Math.floor(first / 1_000_000) !== b.order || Math.floor(first / 1000) % 1000 !== chapter)
  )
    throw new Error('A different passage came back')
  const verses = new Map<number, BibleVerse>()
  const parts = text.replace(/\r\n?/g, '\n').split(/\[(\d{1,3})\]/)
  // parts: [before, n, text, n, text…]
  for (let i = 1; i < parts.length; i += 2) {
    const n = Number(parts[i])
    const raw = parts[i + 1] ?? ''
    const lines: [number, LineKind][] = []
    let out = ''
    // Breaks before the verse's first word belong to the verse start.
    const before = (parts[i - 1] ?? '').match(/\n[ \t]*\n\s*$/)
      ? 0
      : (parts[i - 1] ?? '').match(/\n\s*$/)
        ? 1
        : -1
    if (i > 1 && before >= 0) lines.push([0, before as LineKind])
    const chunks = raw.split(/(\n[ \t]*\n|\n)/)
    for (const c of chunks) {
      if (c === undefined || c === '') continue
      if (/^\n/.test(c)) {
        if (out.trim()) lines.push([out.trimEnd().length + 1, c.length > 1 && /\n[ \t]*\n/.test(c) ? 0 : 1])
        out = out.trimEnd() + ' '
        continue
      }
      out += clean(c) + ' '
    }
    const t = out.replace(/\s+/g, ' ').trim()
    if (!t || n < 1) continue
    // Line marks can't point past the end.
    const marks = lines.filter(([at]) => at < t.length)
    verses.set(n, { n, text: t, ...(marks.length ? { lines: dedupe(marks) } : {}) })
  }
  if (!verses.size) throw new Error('No verses in the reply')
  return {
    translation: 'esv',
    book,
    chapter,
    headings: [],
    verses: fill(verses),
    attribution: esvAttribution()
  }
}

const dedupe = (l: [number, LineKind][]) => l.filter((x, i) => l.findIndex((y) => y[0] === x[0]) === i)

/** Verses 1…max, with null for any the reply left out. */
function fill(map: Map<number, BibleVerse>): BibleVerse[] {
  const max = Math.max(...map.keys())
  return Array.from({ length: max }, (_, i) => map.get(i + 1) ?? { n: i + 1, text: null })
}

// ---------------- API.Bible ----------------
interface Node {
  name?: string
  type?: string
  text?: string
  attrs?: Record<string, unknown>
  items?: Node[]
}

/** Paragraph styles: section headings, the psalm title, and how a line starts. */
const HEADING = /^(s\d?|ms\d?|mr|sr|r|sp|qa)$/
const LINE_OF: Record<string, LineKind> = {
  p: 0,
  m: 0,
  pi: 0,
  pi1: 0,
  pi2: 0,
  nb: 0,
  pmo: 0,
  pm: 0,
  q: 1,
  q1: 1,
  qm: 1,
  qm1: 1,
  q2: 2,
  q3: 2,
  qm2: 2,
  qr: 1,
  qc: 1,
  li: 1,
  li1: 1,
  li2: 2
}

/**
 * A chapter from API.Bible (content-type=json) as verses: text by verseId, section headings before the
 * verse they come before, the psalm title ("d"), line starts from paragraph styles, and words of Jesus ("wj").
 */
export function parseApiBible(
  json: unknown,
  book: string,
  chapter: number,
  attribution: Attribution
): BibleChapter {
  const data = (json as { data?: { content?: unknown; id?: unknown } })?.data
  if (!data || !Array.isArray(data.content)) throw new Error('No chapter in the reply')
  const want = `${usfmOf(book)}.${chapter}`
  if (typeof data.id === 'string' && data.id.toUpperCase() !== want)
    throw new Error('A different chapter came back')
  const text = new Map<number, string>()
  const lines = new Map<number, [number, LineKind][]>()
  const red = new Map<number, [number, number][]>()
  const headings: [number, string][] = []
  let title = ''
  let pendingHeads: string[] = []
  let pendingLine: LineKind | null = null
  let stanza = false

  const add = (n: number, s: string, wj: boolean) => {
    const before = text.get(n) ?? ''
    const sep = before && !/\s$/.test(before) && !/^[\s,.;:!?’”)]/.test(s) ? ' ' : ''
    const at = before.length + sep.length
    if (pendingHeads.length) {
      for (const hd of pendingHeads) headings.push([n, hd])
      pendingHeads = []
    }
    if (pendingLine !== null) {
      const kind = (stanza ? (pendingLine === 2 ? 4 : 3) : pendingLine) as LineKind
      lines.set(n, [...(lines.get(n) ?? []), [at, kind]])
      pendingLine = null
      stanza = false
    }
    text.set(n, before + sep + s)
    if (wj) red.set(n, [...(red.get(n) ?? []), [at, at + s.length]])
  }
  const plain = (nodes: Node[] | undefined): string =>
    (nodes ?? [])
      .map((x) => (x.type === 'text' ? (x.text ?? '') : x.name === 'note' ? '' : plain(x.items)))
      .join('')
  const walk = (nodes: Node[] | undefined, wj: boolean) => {
    for (const x of nodes ?? []) {
      if (x.type === 'text') {
        const id = typeof x.attrs?.verseId === 'string' ? x.attrs.verseId : ''
        const m = /^([1-3A-Z]{3})\.(\d+)\.(\d+)$/i.exec(id)
        if (!m || osisOfUsfm(m[1]) !== book || Number(m[2]) !== chapter) continue
        const s = clean(x.text ?? '')
        if (s) add(Number(m[3]), s, wj)
        continue
      }
      if (x.name === 'verse' || x.name === 'note') continue
      const style = typeof x.attrs?.style === 'string' ? x.attrs.style : ''
      if (x.name === 'para') {
        if (style === 'd' && !text.size) {
          title = clean(plain(x.items))
          continue
        }
        if (HEADING.test(style)) {
          const hd = clean(plain(x.items))
          if (hd) pendingHeads.push(hd)
          continue
        }
        if (style === 'b') {
          stanza = true
          continue
        }
        pendingLine = LINE_OF[style] ?? 0
        walk(x.items, false)
        continue
      }
      walk(x.items, wj || style === 'wj')
    }
  }
  walk(data.content as Node[], false)
  if (!text.size) throw new Error('No verses in the reply')
  const map = new Map<number, BibleVerse>()
  for (const [n, t] of text) {
    const tidy = t.replace(/\s+/g, ' ')
    const lead = tidy.length - tidy.trimStart().length
    const final = tidy.trim()
    const shift = (o: number) => Math.max(0, Math.min(final.length, o - lead))
    const l = (lines.get(n) ?? [])
      .map(([o, k]) => [shift(o), k] as [number, LineKind])
      .filter(([o]) => o < final.length)
    const r = (red.get(n) ?? [])
      .map(([a, z]) => [shift(a), shift(z)] as [number, number])
      .filter(([a, z]) => z > a)
    map.set(n, { n, text: final, ...(l.length ? { lines: dedupe(l) } : {}), ...(r.length ? { red: r } : {}) })
  }
  return {
    translation: 'api',
    book,
    chapter,
    ...(title ? { title } : {}),
    headings,
    verses: fill(map),
    attribution
  }
}

// ---------------- the ESV's storage limit ----------------
export interface CachedChapter {
  book: string
  chapter: number
  verses: number
  /** Last shown, ms. */
  used: number
}

/** The most ESV verses kept at once, and the share of any one book. */
export const ESV_MAX_VERSES = 500
export const bookVerses = (book: string): number => (VERSE_COUNTS[book] ?? []).reduce((a, b) => a + b, 0)

/** May this chapter be kept at all? Not when it is half of its book or more (short books). */
export const esvMayKeep = (book: string, verses: number): boolean =>
  verses * 2 < bookVerses(book) && verses <= ESV_MAX_VERSES

/** Which stored chapters to drop (least recently shown first) so the rest stay within the ESV's limits. */
export function esvEvict(list: CachedChapter[]): CachedChapter[] {
  const keep = [...list].sort((a, b) => b.used - a.used)
  const out: CachedChapter[] = []
  let total = 0
  const perBook = new Map<string, number>()
  for (const c of keep) {
    const inBook = (perBook.get(c.book) ?? 0) + c.verses
    if (total + c.verses > ESV_MAX_VERSES || inBook * 2 >= bookVerses(c.book)) {
      out.push(c)
      continue
    }
    total += c.verses
    perBook.set(c.book, inBook)
  }
  return out
}

/** API.Bible content must be no more than 30 days old. */
export const API_MAX_AGE = 30 * 86_400_000
