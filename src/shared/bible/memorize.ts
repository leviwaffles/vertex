// Memory Verse, Prayer List and My Verses: the parts that are only arithmetic. Pure.
import { bookByOsis } from './books'
import type { Accent, Highlight, MemoryVerse, Prayer, VerseKey } from './userdata'
import { MAX_STEP, parseVerseKey } from './userdata'
import { daysBetween, shiftDay } from './plans'

// ---------------- Memory Verse: spaced repetition ----------------
/** Days until the next review after each step (Fibonacci). Step 0 is a new verse, reviewed the next day. */
export const INTERVALS = [1, 2, 3, 5, 8, 13, 21, 34, 55, 89] as const

/** How much of the text the fill-in hides at a step: none, every 3rd word, every 2nd, all. */
export function fillFor(step: number): MemoryVerse['fill'] {
  return step < 2 ? 0 : step < 4 ? 1 : step < 6 ? 2 : 3
}

/** After a review: "Got it" moves one step on, "Missed" two steps back; the next review is the step's interval away. */
export function review(m: MemoryVerse, got: boolean, today: string): MemoryVerse {
  const step = got ? Math.min(MAX_STEP, m.step + 1) : Math.max(0, m.step - 2)
  return { ...m, step, due: shiftDay(today, INTERVALS[step]), fill: fillFor(step), reviews: m.reviews + 1 }
}

/** Due now (today or overdue), most overdue first; then the rest by date. */
export function byDue(list: MemoryVerse[], today: string): { due: MemoryVerse[]; later: MemoryVerse[] } {
  const sorted = [...list].sort((a, b) => a.due.localeCompare(b.due) || a.at - b.at)
  return { due: sorted.filter((m) => m.due <= today), later: sorted.filter((m) => m.due > today) }
}

/** Days until a review ("2026-12-05" from "2026-12-02" is 3). */
export const daysUntil = (due: string, today: string): number => daysBetween(today, due)

export interface Word {
  text: string
  /** Hidden in fill-in mode. */
  hidden: boolean
}

/** The text as words and the spaces between them; words are hidden by the fill level (punctuation stays). */
export function fillIn(text: string, fill: MemoryVerse['fill']): Word[] {
  const out: Word[] = []
  let n = 0
  for (const part of text.split(/(\s+)/)) {
    if (!part) continue
    if (/^\s+$/.test(part) || !/[\p{L}\p{N}]/u.test(part)) {
      out.push({ text: part, hidden: false })
      continue
    }
    n++
    const hide = fill === 3 || (fill === 2 && n % 2 === 0) || (fill === 1 && n % 3 === 0)
    out.push({ text: part, hidden: hide })
  }
  return out
}

/** A hidden word as blanks: letters and digits become underscores, punctuation stays. */
export const blank = (word: string): string => word.replace(/[\p{L}\p{N}’']/gu, '_')

// ---------------- Prayer List ----------------
/** The day's three (or `n`) prayers to pray for: the same all day, all of them in turn over the days. */
export function prayFor(list: Prayer[], day: string, n = 3): Prayer[] {
  const open = list.filter((p) => !p.answered).sort((a, b) => a.at - b.at || a.id.localeCompare(b.id))
  if (open.length <= n) return open
  const start = (((daysBetween('2000-01-01', day) * n) % open.length) + open.length) % open.length
  return Array.from({ length: n }, (_, i) => open[(start + i) % open.length])
}

// ---------------- My Verses: highlights as passages ----------------
export interface HighlightRun {
  /** The first verse's key. */
  ref: VerseKey
  book: string
  chapter: number
  verse: number
  end: number
  accent: Accent
  /** The newest of its verses. */
  at: number
}

/** Highlighted verses next to each other in the same accent make one passage. In Bible order. */
export function highlightRuns(h: Record<VerseKey, Highlight>): HighlightRun[] {
  const list = Object.entries(h)
    .map(([k, v]) => ({ ...parseVerseKey(k), key: k, ...v }))
    .filter((x) => bookByOsis(x.book))
    .sort(
      (a, b) =>
        bookByOsis(a.book)!.order - bookByOsis(b.book)!.order || a.chapter - b.chapter || a.verse - b.verse
    )
  const out: HighlightRun[] = []
  for (const x of list) {
    const last = out[out.length - 1]
    if (
      last &&
      last.book === x.book &&
      last.chapter === x.chapter &&
      last.end === x.verse - 1 &&
      last.accent === x.accent
    ) {
      last.end = x.verse
      last.at = Math.max(last.at, x.at)
    } else
      out.push({
        ref: x.key,
        book: x.book,
        chapter: x.chapter,
        verse: x.verse,
        end: x.verse,
        accent: x.accent,
        at: x.at
      })
  }
  return out
}
