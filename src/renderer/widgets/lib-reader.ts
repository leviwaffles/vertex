// Draws a chapter for the Passage Reader: section headings, paragraphs and poetry lines from the stored line
// marks, words of Jesus in red, and one span per piece of a verse (a verse can run over several lines), so
// highlights, the selection and note marks are classes on `spans.get(n)`. Text only, never HTML.
import { h } from '../common/dom'
import type { BibleChapter, BibleVerse } from '@shared/bible/types'
import type { BibleSettings } from '@shared/bible/settings'

export interface Drawn {
  el: HTMLElement
  /** The pieces of each verse, by verse number. */
  spans: Map<number, HTMLElement[]>
}

/** A verse's text as nodes, with the words of Jesus in red. */
function textNodes(
  text: string,
  from: number,
  to: number,
  red: [number, number][],
  b: BibleSettings
): Node[] {
  const out: Node[] = []
  let at = from
  for (const [a0, b0] of b.redLetter ? red : []) {
    const a = Math.max(a0, from)
    const e = Math.min(b0, to)
    if (e <= a) continue
    if (a > at) out.push(document.createTextNode(text.slice(at, a)))
    out.push(h('span.red', text.slice(a, e)))
    at = e
  }
  if (to > at) out.push(document.createTextNode(text.slice(at, to)))
  return out
}

const vnum = (n: number, b: BibleSettings) =>
  b.verseNumbers === 'hidden' ? null : h('sup.vnum', { 'aria-hidden': 'true' }, String(n))

/** One translation, laid out as the translation lays it out. */
export function drawChapter(c: BibleChapter, b: BibleSettings): Drawn {
  const el = h('div.rd-chapter')
  const spans = new Map<number, HTMLElement[]>()
  const heads = new Map<number, string[]>()
  for (const [v, t] of c.headings) heads.set(v, [...(heads.get(v) ?? []), t])
  if (c.title) el.append(h('p.rd-title', c.title))
  let block: HTMLElement | null = null
  const open = (kind: number) => {
    block = kind === 0 ? h('p.rd-p') : h(`div.rd-l.k${kind}`)
    el.append(block)
    return block
  }
  for (const v of c.verses) {
    for (const t of heads.get(v.n) ?? []) {
      el.append(h('h4.rd-head', t))
      block = null
    }
    if (v.text === null) continue
    const cuts = (v.lines ?? []).filter(([o]) => o >= 0 && o < v.text!.length)
    const starts = [0, ...cuts.map(([o]) => o).filter((o) => o > 0), v.text.length]
    const pieces: HTMLElement[] = []
    for (let i = 0; i < starts.length - 1; i++) {
      const from = starts[i]
      const to = starts[i + 1]
      const cut = cuts.find(([o]) => o === from)
      const target = cut ? open(cut[1]) : (block ?? open(0))
      const span = h(
        'span.rv',
        { dataset: { n: String(v.n) } },
        i === 0 ? vnum(v.n, b) : null,
        ...textNodes(v.text, from, to, v.red ?? [], b)
      )
      target.append(span, document.createTextNode(' '))
      pieces.push(span)
    }
    spans.set(v.n, pieces)
  }
  // KJV epistles end with a note after the last verse.
  const last = c.verses.length
  for (const [v, t] of c.headings) if (v > last) el.append(h('p.rd-post', t))
  return { el, spans }
}

/** Two translations side by side, one row per verse of the first. `other(n)` is the second's text for that row. */
export function drawParallel(
  c: BibleChapter,
  other: (n: number) => BibleVerse | null,
  b: BibleSettings
): Drawn {
  const el = h('div.rd-par')
  const spans = new Map<number, HTMLElement[]>()
  const heads = new Map<number, string[]>()
  for (const [v, t] of c.headings) heads.set(v, [...(heads.get(v) ?? []), t])
  if (c.title) el.append(h('p.rd-title', c.title))
  const cell = (v: BibleVerse | null, n: number) =>
    h(
      'span.rv',
      { dataset: { n: String(n) } },
      v?.text
        ? [vnum(v.n, b), ...textNodes(v.text, 0, v.text.length, v.red ?? [], b)]
        : h('span.rd-none', '—')
    )
  for (const v of c.verses) {
    for (const t of heads.get(v.n) ?? []) el.append(h('h4.rd-head', t))
    const o = other(v.n)
    if (v.text === null && !o?.text) continue
    const a = cell(v, v.n)
    const z = cell(o, v.n)
    el.append(h('div.rd-row', a, z))
    spans.set(v.n, [a, z])
  }
  return { el, spans }
}
