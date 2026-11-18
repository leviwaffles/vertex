// Time helpers shared by the Time widgets: wall-clock parts in any time zone, offsets, week numbers,
// durations and the time in words. Pure functions (no DOM), unit-tested.

export interface Parts {
  y: number
  mo: number // 1–12
  d: number
  h: number
  m: number
  s: number
  wd: number // 0 = Sunday
}

const fmtCache = new Map<string, Intl.DateTimeFormat>()
const WD: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }

/** Wall-clock parts of `date` in time zone `tz` ('local' = this computer). */
export function partsIn(date: Date, tz: string): Parts {
  if (tz === 'local' || !tz) return { y: date.getFullYear(), mo: date.getMonth() + 1, d: date.getDate(), h: date.getHours(), m: date.getMinutes(), s: date.getSeconds(), wd: date.getDay() }
  let f = fmtCache.get(tz)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', weekday: 'short' })
    fmtCache.set(tz, f)
  }
  const p: Record<string, string> = {}
  for (const x of f.formatToParts(date)) p[x.type] = x.value
  return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour % 24, m: +p.minute, s: +p.second, wd: WD[p.weekday] ?? 0 }
}

/** Minutes `tz` is ahead of UTC at `date`. */
export function offsetMinutes(date: Date, tz: string): number {
  const p = partsIn(date, tz)
  const asUtc = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.m, p.s)
  return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60_000)
}

/** "+5 h", "−3 h 30", "same time" — the difference between `tz` and this computer. */
export function offsetLabel(date: Date, tz: string): string {
  const diff = offsetMinutes(date, tz) - -date.getTimezoneOffset()
  if (diff === 0) return 'Same time'
  const sign = diff > 0 ? '+' : '−'
  const a = Math.abs(diff)
  const h = Math.floor(a / 60)
  const m = a % 60
  return `${sign}${h} h${m ? ` ${m}` : ''}`
}

/** "9:05", "09:05" or "21:05" with an optional AM/PM part. */
export function hm(h: number, m: number, h24: boolean): { text: string; ampm: string } {
  if (h24) return { text: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`, ampm: '' }
  return { text: `${h % 12 || 12}:${String(m).padStart(2, '0')}`, ampm: h < 12 ? 'AM' : 'PM' }
}

/** ISO 8601 week number (weeks start Monday; week 1 has the year's first Thursday). */
export function isoWeek(date: Date): number {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()))
  const day = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() + 4 - day)
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1))
  return Math.ceil(((d.getTime() - yearStart.getTime()) / 86400_000 + 1) / 7)
}

/** Week number: ISO when weeks start Monday; US-style (week 1 contains Jan 1) when they start Sunday. */
export function weekNumber(date: Date, weekStart: 'monday' | 'sunday'): number {
  if (weekStart === 'monday') return isoWeek(date)
  const jan1 = new Date(date.getFullYear(), 0, 1)
  return Math.floor((dayOfYear(date) - 1 + jan1.getDay()) / 7) + 1
}

export function dayOfYear(date: Date): number {
  const start = Date.UTC(date.getFullYear(), 0, 1)
  return Math.floor((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - start) / 86400_000) + 1
}

export const daysInYear = (y: number): number => (new Date(y, 1, 29).getMonth() === 1 ? 366 : 365)

/** "2 h 05 min", "5 min", "42 s". */
export function duration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  if (h) return `${h} h ${String(m).padStart(2, '0')} min`
  if (m) return `${m} min`
  return `${s} s`
}

/** "1:05:09" / "25:00" / "0:42.3" (with tenths). */
export function clockText(ms: number, tenths = false): string {
  const neg = ms < 0
  const t = Math.abs(ms)
  const total = tenths ? Math.floor(t / 100) : Math.ceil(t / 1000 - 1e-9)
  const secs = tenths ? Math.floor(total / 10) : total
  const h = Math.floor(secs / 3600)
  const m = Math.floor((secs % 3600) / 60)
  const s = secs % 60
  const main = h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`
  return (neg ? '−' : '') + main + (tenths ? `.${total % 10}` : '')
}

const ONES = ['twelve', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven']
const MINUTES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'quarter', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty']
function minuteWords(m: number): string {
  if (m <= 20) return MINUTES[m]
  if (m === 30) return 'half'
  const tens = m - (m % 10)
  return `${tens === 20 ? 'twenty' : 'thirty'}${m % 10 ? '-' + MINUTES[m % 10] : ''}`
}

/** "quarter past nine", "twenty-five to ten", "nine o’clock", "midnight", "noon". */
export function timeInWords(h: number, m: number): string {
  if (m === 0 && h === 0) return 'midnight'
  if (m === 0 && h === 12) return 'noon'
  if (m === 0) return `${ONES[h % 12]} o’clock`
  if (m <= 30) return `${minuteWords(m)}${m === 15 || m === 30 ? '' : m === 1 ? ' minute' : m % 5 ? ' minutes' : ''} past ${ONES[h % 12]}`
  const to = 60 - m
  return `${minuteWords(to)}${to === 15 ? '' : to === 1 ? ' minute' : to % 5 ? ' minutes' : ''} to ${ONES[(h + 1) % 12]}`
}

/** Local date key "2026-11-18". */
export const dayKey = (d = new Date()): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** Parse "YYYY-MM-DD" or "YYYY-MM-DDTHH:MM" as local time. */
export function parseLocal(v: string): Date | null {
  const m = /^(\d{4})-(\d\d)-(\d\d)(?:T(\d\d):(\d\d))?$/.exec(v)
  if (!m) return null
  const d = new Date(+m[1], +m[2] - 1, +m[3], m[4] ? +m[4] : 0, m[5] ? +m[5] : 0)
  return Number.isNaN(d.getTime()) ? null : d
}
