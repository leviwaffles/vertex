// Search text handling, the same for the index and for queries: case, accents and "æ" don't matter
// (KJV and ASV write "Judæa"), and words split where SQLite's unicode61 tokenizer splits them.

export const fold = (s: string): string =>
  s
    .replace(/[æÆ]/g, 'ae')
    .replace(/[œŒ]/g, 'oe')
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()

const WORD = /[\p{L}\p{N}]+/gu

export interface Term {
  /** Folded words that must follow each other. */
  words: string[]
  /** The last word may be the start of a longer one. */
  prefix: boolean
}

/** `love "only begotten" neigh` -> all words, "phrases", and the last word while you type it. */
export function parseQuery(query: string): Term[] {
  const terms: Term[] = []
  const q = query.slice(0, 200).replace(/[“”„«»]/g, '"')
  const re = /"([^"]*)("|$)|[^\s"]+/g
  for (const m of q.matchAll(re)) {
    const words = fold(m[1] ?? m[0]).match(WORD)
    if (words) terms.push({ words, prefix: false })
  }
  const last = terms[terms.length - 1]
  // Still being typed: not closed by a quote or a space.
  if (last && !/["\s]$/.test(q) && last.words[last.words.length - 1].length > 1) last.prefix = true
  return terms.slice(0, 13)
}

/** FTS5 expression; every word is quoted, so nothing typed is ever read as FTS syntax. */
export const ftsExpression = (terms: Term[]): string => terms.map((t) => `"${t.words.join(' ')}"${t.prefix ? ' *' : ''}`).join(' AND ')

/** Where the terms are in a verse: merged [start, end) offsets in the original text. */
export function findMarks(text: string, terms: Term[]): [number, number][] {
  const words = [...text.matchAll(WORD)].map((m) => ({ w: fold(m[0]), from: m.index, to: m.index + m[0].length }))
  const marks: [number, number][] = []
  for (const t of terms) {
    const n = t.words.length
    for (let i = 0; i + n <= words.length; i++) {
      if (t.words.every((x, j) => (t.prefix && j === n - 1 ? words[i + j].w.startsWith(x) : words[i + j].w === x))) marks.push([words[i].from, words[i + n - 1].to])
    }
  }
  marks.sort((a, b) => a[0] - b[0])
  const out: [number, number][] = []
  for (const m of marks) {
    const last = out[out.length - 1]
    if (last && m[0] <= last[1]) last[1] = Math.max(last[1], m[1])
    else out.push([m[0], m[1]])
  }
  return out
}
