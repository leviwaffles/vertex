// Bible reference parser: "John 3:16", "jn 3 16", "1 Cor 13:4-7", "Ps 23", "Gen 1:1–2:3",
// "Mt 5:3,5,7; 6:9", "I John 1:9". Returns null for anything that isn't a reference, so a search box
// can fall through to text search. Chapters are checked against the book; verses are not (counts differ
// between translations), so a reader clamps or reports those.
import { bookByOsis, findBook, type BibleBook } from './books'

export interface RefSpan {
  chapter: number
  /** null: from the start of the chapter. */
  verse: number | null
  endChapter: number
  /** null: to the end of endChapter. */
  endVerse: number | null
}

export interface BibleRef {
  /** OSIS id. */
  book: string
  /** Empty when only a book was given. */
  spans: RefSpan[]
}

const ORDINALS: Record<string, string> = { i: '1', ii: '2', iii: '3', first: '1', second: '2', third: '3', '1st': '1', '2nd': '2', '3rd': '3' }

type Tok = { n: number } | ':' | '-' | ',' | ';' | 'f' | 'ff'

/** Book name and the rest, or null. */
function splitBook(text: string): { book: BibleBook; rest: string } | null {
  let t = text
  // "I John", "1st John", "Second Corinthians" -> "1 John" …; not "Isaiah" (a separator must follow).
  t = t.replace(/^(i{1,3}|[123](?:st|nd|rd)|first|second|third)(?:[\s.]+)(?=[a-z])/i, (_m, o: string) => ORDINALS[o.toLowerCase()] + ' ')
  t = t.replace(/^(?:the\s+)?(?:book|gospel|epistle)\s+(?:of|according\s+to)\s+/i, '')
  const m = /^((?:[123]\s*)?\p{L}[\p{L}.'’]*(?:\s+\p{L}[\p{L}.'’]*)*)(.*)$/su.exec(t)
  if (!m) return null
  // The book is the longest run of words that names one, so "John chapter 3 verse 16" works.
  const words = m[1].split(/\s+/)
  const join = (n: number) => words.slice(0, n).join(' ')
  for (let n = words.length; n > 0; n--) {
    const book = findBook(join(n))
    if (book) return { book, rest: words.slice(n).join(' ') + m[2] }
  }
  return null
}

function tokenize(rest: string): Tok[] | null {
  const s = rest
    .toLowerCase()
    .replace(/\bchapters?\b|\bch(?:ap)?s?\b\.?/g, ' ')
    .replace(/\bverses?\b|\bvv?\b\.?|(?<=\d)vv?\.?(?=\s*\d)/g, ':')
    .replace(/\b(?:to|through|thru)\b/g, '-')
    .replace(/\band\b|&/g, ',')
  const out: Tok[] = []
  const re = /\s*(?:(\d{1,3})(?!\d)|([:.])|([-–—‐‑‒−]+)|(,)|(;)|(ff?)(?![a-z])\.?)/y
  let end = 0
  for (;;) {
    re.lastIndex = end
    const m = re.exec(s)
    if (!m) break
    end = re.lastIndex
    out.push(m[1] ? { n: Number(m[1]) } : m[2] ? ':' : m[3] ? '-' : m[4] ? ',' : m[5] ? ';' : m[6] === 'ff' ? 'ff' : 'f')
  }
  return s.slice(end).trim() ? null : out
}

const num = (t: Tok | undefined): number | null => (typeof t === 'object' ? t.n : null)

/** Parse a reference; null if the text isn't one. A book on its own gives empty spans. */
export function parseReference(input: string): BibleRef | null {
  if (input.length > 200) return null
  const text = input.normalize('NFKC').trim().replace(/\s+/g, ' ')
  const split = splitBook(text)
  if (!split) return null
  const { book } = split
  const toks = tokenize(split.rest)
  if (!toks) return null
  // Punctuation around the numbers: "John, 3:16." "John: 3"
  while (toks[0] === ':' || toks[0] === ',') toks.shift()
  while (toks.length && (toks[toks.length - 1] === ':' || toks[toks.length - 1] === ',' || toks[toks.length - 1] === ';')) toks.pop()
  if (!toks.length) return { book: book.osis, spans: [] }

  const spans: RefSpan[] = []
  const single = book.chapters === 1
  let i = 0
  let chapter: number | null = null // the chapter a bare verse number belongs to
  let fresh = true // the next number starts a chapter (start of the text, or after ";")

  /** A position: "3:16", "3 16", "3" (chapter), or "16" (verse of the current chapter). */
  const point = (allowChapter: boolean, spaceVerse: boolean): { c: number; v: number | null } | null => {
    const a = num(toks[i])
    if (a === null || a === 0) return null
    i++
    let b: number | null = null
    if (toks[i] === ':') {
      b = num(toks[i + 1])
      if (b === null) return null
      i += 2
    } else if (spaceVerse && num(toks[i]) !== null) {
      b = num(toks[i])
      i++
    }
    if (b !== null) return b > 0 ? { c: a, v: b } : null
    if (!allowChapter && chapter !== null) return { c: chapter, v: a }
    // "Jude 5" means verse 5; "Jude 1" the whole (only) chapter.
    if (single && a > 1) return { c: 1, v: a }
    return { c: a, v: null }
  }

  while (i < toks.length) {
    const from = point(fresh, fresh)
    if (!from) return null
    const span: RefSpan = { chapter: from.c, verse: from.v, endChapter: from.c, endVerse: from.v }
    chapter = from.v === null ? null : from.c
    if (toks[i] === 'f' || toks[i] === 'ff') {
      if (from.v === null) return null
      span.endVerse = toks[i] === 'f' ? from.v + 1 : null
      i++
    } else if (toks[i] === '-') {
      i++
      const to = point(from.v === null, false)
      if (!to) return null
      span.endChapter = to.c
      span.endVerse = to.v
      if (to.v !== null) chapter = to.c
      // "Gen 1-2:3": from the start of chapter 1 to 2:3.
    }
    if (span.endChapter < span.chapter) return null
    if (span.endChapter === span.chapter && span.endVerse !== null && span.endVerse < (span.verse ?? 1)) return null
    if (span.endChapter > book.chapters) return null
    spans.push(span)
    if (i >= toks.length) break
    const sep = toks[i]
    if (sep === ';') fresh = true
    else if (sep === ',') fresh = chapter === null
    else return null
    i++
    // Doubled separators ("3, , 5") are a typo, not a reference.
    if (num(toks[i]) === null) return null
  }
  return { book: book.osis, spans }
}

/** "John 3:16–18; 4:1" (or with the short book name: "Jn 3:16"). */
export function formatReference(ref: BibleRef, style: 'full' | 'short' = 'full'): string {
  const book = bookByOsis(ref.book)
  if (!book) return ''
  // One psalm is "Psalm 23".
  const name = style === 'short' ? book.short : book.osis === 'Ps' && ref.spans.length === 1 && ref.spans[0].endChapter === ref.spans[0].chapter ? 'Psalm' : book.name
  let out = ''
  let chapter: number | null = null
  for (const s of ref.spans) {
    const start = s.verse !== null || (s.endVerse !== null && s.endChapter !== s.chapter)
    const sameChapter = start && chapter === s.chapter
    if (out) out += sameChapter ? ', ' : '; '
    out += sameChapter ? `${s.verse ?? 1}` : start ? `${s.chapter}:${s.verse ?? 1}` : `${s.chapter}`
    if (s.endChapter !== s.chapter) out += `–${s.endChapter}${s.endVerse !== null ? ':' + s.endVerse : start ? ':end' : ''}`
    else if (start && s.endVerse === null) out += 'ff'
    else if (start && s.endVerse !== s.verse) out += `–${s.endVerse}`
    chapter = start ? s.endChapter : null
  }
  return out ? `${name} ${out}` : name
}

/** OSIS form, for links and tests: "John.3.16-John.3.18". */
export function osisReference(ref: BibleRef): string {
  return ref.spans
    .map((s) => {
      const a = `${ref.book}.${s.chapter}${s.verse !== null ? '.' + s.verse : ''}`
      const b = `${ref.book}.${s.endChapter}${s.endVerse !== null ? '.' + s.endVerse : ''}`
      return a === b ? a : `${a}-${b}`
    })
    .join(' ')
}
