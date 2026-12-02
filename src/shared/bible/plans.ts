// Reading plans: the built-in plans, custom plans, and where you are in one. Pure.
//
// A plan is one or more tracks of chapters in reading order. Each track is spread over the plan's days by
// verse count, so days are about the same length (chapters stay whole). A day's reading is a list of
// passages: runs of chapters of one book. Check-offs are stored as "day:passage" (both from 0), so the
// schedule for a plan id, its books and its length must never change once released.
import { BOOKS, bookByOsis } from './books'
import { formatReference } from './reference'
import { VERSE_COUNTS } from './versecounts'
import { localDay, type PlanProgress } from './userdata'

export interface Passage {
  book: string
  from: number
  to: number
}

/** "Gen 1-11" style blocks, for writing orders by hand. */
type Block = string

export interface BuiltinPlan {
  id: string
  name: string
  days: number
  about: string
  tracks: Block[][]
}

const whole = (osis: string): Block => `${osis} 1-${bookByOsis(osis)!.chapters}`
const range = (from: string, to: string): Block[] => {
  const a = bookByOsis(from)!.order
  const z = bookByOsis(to)!.order
  return BOOKS.filter((b) => b.order >= a && b.order <= z).map((b) => whole(b.osis))
}

/**
 * Chronological, made by hand and approximate: books and blocks sit where their events happen or where they
 * were most likely written. Job after Genesis 11; Psalms in four groups (Moses, David, the kingdom, after the
 * exile); the prophets beside the kings of their time; the letters inside Acts.
 */
const CHRONOLOGICAL: Block[] = [
  'Gen 1-11',
  'Job 1-42',
  'Gen 12-50',
  ...range('Exod', 'Deut'),
  'Ps 90-90',
  ...range('Josh', 'Ruth'),
  whole('1Sam'),
  whole('2Sam'),
  whole('1Chr'),
  'Ps 1-72',
  '1Kgs 1-11',
  '2Chr 1-9',
  whole('Prov'),
  whole('Eccl'),
  whole('Song'),
  '1Kgs 12-22',
  '2Kgs 1-14',
  '2Chr 10-25',
  whole('Jonah'),
  whole('Amos'),
  whole('Hos'),
  '2Kgs 15-17',
  '2Chr 26-28',
  'Isa 1-39',
  whole('Mic'),
  'Ps 73-89',
  '2Kgs 18-21',
  '2Chr 29-33',
  whole('Nah'),
  whole('Zeph'),
  whole('Joel'),
  '2Kgs 22-25',
  '2Chr 34-36',
  whole('Hab'),
  whole('Jer'),
  whole('Lam'),
  whole('Obad'),
  'Isa 40-66',
  whole('Ezek'),
  whole('Dan'),
  'Ezra 1-6',
  whole('Hag'),
  whole('Zech'),
  whole('Esth'),
  'Ezra 7-10',
  whole('Neh'),
  'Ps 91-150',
  whole('Mal'),
  ...range('Matt', 'John'),
  'Acts 1-14',
  whole('Jas'),
  whole('Gal'),
  'Acts 15-18',
  whole('1Thess'),
  whole('2Thess'),
  'Acts 19-20',
  whole('1Cor'),
  whole('2Cor'),
  whole('Rom'),
  'Acts 21-28',
  whole('Eph'),
  whole('Phil'),
  whole('Col'),
  whole('Phlm'),
  whole('1Tim'),
  whole('Titus'),
  whole('1Pet'),
  whole('Heb'),
  whole('2Tim'),
  whole('2Pet'),
  whole('Jude'),
  ...range('1John', '3John'),
  whole('Rev')
]

export const BUILTIN_PLANS: BuiltinPlan[] = [
  {
    id: 'gospels-21',
    name: 'Gospels in 21 days',
    days: 21,
    about: 'Matthew, Mark, Luke and John, about 4 chapters a day.',
    tracks: [range('Matt', 'John')]
  },
  {
    id: 'psalms-proverbs-34',
    name: 'Psalms & Proverbs in 34 days',
    days: 34,
    about: 'Some psalms and some proverbs every day.',
    tracks: [[whole('Ps')], [whole('Prov')]]
  },
  {
    id: 'nt-89',
    name: 'New Testament in 89 days',
    days: 89,
    about: 'Matthew to Revelation, about 3 chapters a day.',
    tracks: [range('Matt', 'Rev')]
  },
  {
    id: 'bible-377',
    name: 'Whole Bible in 377 days',
    days: 377,
    about: 'Genesis to Revelation, about 3.2 chapters a day.',
    tracks: [range('Gen', 'Rev')]
  },
  {
    id: 'chronological',
    name: 'Chronological',
    days: 377,
    about: 'The whole Bible in the order things happened, roughly. About 3.2 chapters a day.',
    tracks: [CHRONOLOGICAL]
  }
]

/** Lengths a custom plan offers first (days). */
export const PLAN_LENGTHS = [21, 34, 89, 377] as const

interface Unit {
  book: string
  chapter: number
  verses: number
}

function units(blocks: Block[]): Unit[] {
  const out: Unit[] = []
  for (const b of blocks) {
    const m = /^(\S+) (\d+)-(\d+)$/.exec(b)
    if (!m || !bookByOsis(m[1])) throw new Error(`Bad block ${b}`)
    for (let c = Number(m[2]); c <= Number(m[3]); c++)
      out.push({ book: m[1], chapter: c, verses: VERSE_COUNTS[m[1]][c - 1] })
  }
  return out
}

/** Chapters spread over `days` by verse count: each chapter goes to the day its middle falls in. */
function spread(list: Unit[], days: number): Unit[][] {
  const out: Unit[][] = Array.from({ length: days }, () => [])
  const total = list.reduce((n, u) => n + u.verses, 0)
  const n = list.length
  let at = 0
  let last = -1
  list.forEach((u, i) => {
    const want = Math.floor(((at + u.verses / 2) / total) * days)
    // Never go back a day. With at least a chapter a day, skip no day and leave a chapter for each day to come.
    const lo = Math.max(last, n >= days ? days - (n - i) : 0, 0)
    const hi = n >= days ? Math.min(last + 1, days - 1) : days - 1
    const d = Math.max(lo, Math.min(hi, want))
    out[d].push(u)
    last = d
    at += u.verses
  })
  return out
}

/** Runs of chapters of one book. */
function passages(list: Unit[]): Passage[] {
  const out: Passage[] = []
  for (const u of list) {
    const p = out[out.length - 1]
    if (p && p.book === u.book && p.to === u.chapter - 1) p.to = u.chapter
    else out.push({ book: u.book, from: u.chapter, to: u.chapter })
  }
  return out
}

/** The tracks of a plan as saved: a built-in plan by id, or custom books in canonical order. */
function tracksOf(p: Pick<PlanProgress, 'plan' | 'books'>): Block[][] {
  if (p.plan === 'custom') {
    const books = BOOKS.filter((b) => p.books?.includes(b.osis))
    return books.length ? [books.map((b) => whole(b.osis))] : []
  }
  return BUILTIN_PLANS.find((b) => b.id === p.plan)?.tracks ?? []
}

/** Chapters in a custom plan of these books: the most days it can have. */
export const chapterCount = (books: string[]): number =>
  BOOKS.filter((b) => books.includes(b.osis)).reduce((n, b) => n + b.chapters, 0)

/** Every day's passages. Days with no reading (a custom plan longer than its chapters) are empty. */
export function schedule(p: Pick<PlanProgress, 'plan' | 'books' | 'days'>): Passage[][] {
  const days = Math.max(1, p.days)
  const tracks = tracksOf(p).map((t) => spread(units(t), days))
  return Array.from({ length: days }, (_, d) => passages(tracks.flatMap((t) => t[d])))
}

export const passageText = (x: Passage, style: 'full' | 'short' = 'short'): string =>
  formatReference(
    { book: x.book, spans: [{ chapter: x.from, verse: null, endChapter: x.to, endVerse: null }] },
    style
  )

// ---------------- where you are ----------------
const DAY_MS = 86_400_000
/** Whole days from one "2026-12-01" to another. */
export function daysBetween(a: string, b: string): number {
  const t = (s: string) => {
    const [y, m, d] = s.split('-').map(Number)
    return Date.UTC(y, m - 1, d)
  }
  return Math.round((t(b) - t(a)) / DAY_MS)
}

export interface DayReading {
  day: number
  passages: { index: number; passage: Passage; done: boolean }[]
}

export interface PlanState {
  /** Plan days that are due now and not finished, oldest first. Catch up: every missed day; shift: one. */
  due: DayReading[]
  /** The next day's reading when today's is done (to read ahead), or null. */
  ahead: DayReading | null
  /** Passages checked off, of all. */
  read: number
  total: number
  finished: boolean
  /** Days in a row, up to today, with something checked off (yesterday counts until today ends). */
  streak: number
  /** The plan day today is, counting from the start (0 on the first day). */
  today: number
}

export function planState(p: PlanProgress, sched: Passage[][], now: number): PlanState {
  const todayStr = localDay(now)
  const elapsed = Math.max(0, daysBetween(p.start, todayStr))
  const reading = (d: number): DayReading => ({
    day: d,
    passages: sched[d].map((passage, index) => ({ index, passage, done: !!p.done[`${d}:${index}`] }))
  })
  const open = (d: number) => sched[d].some((_, i) => !p.done[`${d}:${i}`])
  const total = sched.reduce((n, d) => n + d.length, 0)
  let read = 0
  sched.forEach((ps, d) => ps.forEach((_, i) => p.done[`${d}:${i}`] && read++))
  const first = sched.findIndex((_, d) => open(d))
  const finished = first < 0
  let due: DayReading[] = []
  if (!finished) {
    if (p.missed === 'shift') {
      // The schedule moves with you: one day's reading, the next unfinished one, once its turn has come.
      if (first <= elapsed) due = [reading(first)]
    } else {
      for (let d = 0; d <= Math.min(elapsed, sched.length - 1); d++) if (open(d)) due.push(reading(d))
    }
  }
  const ahead = !finished && !due.length ? reading(first) : null
  // Streak: calendar days with a check-off, counting back from today (or yesterday).
  const days = new Set(Object.values(p.done))
  let streak = 0
  let day = days.has(todayStr) ? todayStr : shiftDay(todayStr, -1)
  while (days.has(day)) {
    streak++
    day = shiftDay(day, -1)
  }
  return { due, ahead, read, total, finished, streak, today: elapsed }
}

export function shiftDay(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d) + n * DAY_MS)
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`
}
