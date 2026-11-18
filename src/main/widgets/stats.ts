// Local counters and logs for browser widgets, all kept only on this device:
//  - blocked ads and trackers per day (Privacy stats);
//  - foreground time per site per day (Browsing receipt, Usage chart). Recorded only while a widget
//    that uses it has the "tracking" permission and Settings › Privacy allows it; never in private
//    windows, never while the computer is idle or Vertex isn't focused.
import { powerMonitor } from 'electron'
import { JsonStore, dataPath } from '../store'

const dayKey = (t = Date.now()) => {
  const d = new Date(t)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const KEEP_DAYS = 90

// ---------------- blocked requests ----------------
interface BlockFile {
  total: number
  days: Record<string, number>
}
let blocks: JsonStore<BlockFile> | null = null
const blockFile = () =>
  (blocks ??= new JsonStore<BlockFile>(dataPath('privacy-stats.json'), (raw) => {
    const r = (raw ?? {}) as Partial<BlockFile>
    const days: Record<string, number> = {}
    if (r.days && typeof r.days === 'object') for (const [k, v] of Object.entries(r.days)) if (/^\d{4}-\d\d-\d\d$/.test(k) && typeof v === 'number' && v >= 0) days[k] = v
    return { total: typeof r.total === 'number' && r.total >= 0 ? r.total : 0, days }
  }))

/** One request blocked (called by the ad blocker). Saved in batches. */
export function countBlocked(): void {
  const f = blockFile()
  const k = dayKey()
  f.data.total++
  f.data.days[k] = (f.data.days[k] ?? 0) + 1
  f.save(5000)
}

export function blockedStats(): { today: number; week: number; total: number; days: { date: string; n: number }[] } {
  const f = blockFile().data
  const days = lastDays(14).map((date) => ({ date, n: f.days[date] ?? 0 }))
  return { today: days[days.length - 1].n, week: days.slice(-7).reduce((s, d) => s + d.n, 0), total: f.total, days }
}

function lastDays(n: number): string[] {
  const out: string[] = []
  const now = new Date()
  for (let i = n - 1; i >= 0; i--) out.push(dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - i, 12).getTime()))
  return out
}

// ---------------- site time ----------------
interface TimeFile {
  days: Record<string, Record<string, number>>
}
let times: JsonStore<TimeFile> | null = null
const timeFile = () =>
  (times ??= new JsonStore<TimeFile>(dataPath('site-time.json'), (raw) => {
    const r = (raw ?? {}) as Partial<TimeFile>
    const days: TimeFile['days'] = {}
    if (r.days && typeof r.days === 'object') {
      for (const [k, v] of Object.entries(r.days)) {
        if (!/^\d{4}-\d\d-\d\d$/.test(k) || !v || typeof v !== 'object') continue
        const m: Record<string, number> = {}
        for (const [host, ms] of Object.entries(v as Record<string, unknown>)) if (typeof ms === 'number' && ms > 0 && host.length <= 253) m[host] = ms
        days[k] = m
      }
    }
    return { days }
  }))

const SAMPLE = 5000
const IDLE_SECONDS = 120
let sampler: NodeJS.Timeout | null = null

export interface Foreground {
  /** The focused, non-private window's active web page, or null. */
  current(): string | null
  /** Whether recording is allowed right now (permission granted to a widget type, Settings switch on). */
  enabled(): boolean
}

/** Start sampling: every 5 s, add 5 s to the site in front (if any). Cheap and robust to missed events. */
export function startSiteTime(fg: Foreground): void {
  if (sampler) return
  sampler = setInterval(() => {
    if (!fg.enabled()) return
    try {
      if (powerMonitor.getSystemIdleTime() > IDLE_SECONDS) return
    } catch {
      /* not available */
    }
    const url = fg.current()
    if (!url) return
    let host: string
    try {
      const u = new URL(url)
      if (u.protocol !== 'https:' && u.protocol !== 'http:') return
      host = u.hostname.replace(/^www\./, '')
    } catch {
      return
    }
    const f = timeFile()
    const k = dayKey()
    const day = (f.data.days[k] ??= {})
    day[host] = (day[host] ?? 0) + SAMPLE
    f.save(30_000)
  }, SAMPLE)
  sampler.unref?.()
  // Old days fall off.
  const cutoff = lastDays(KEEP_DAYS)[0]
  const f = timeFile()
  for (const k of Object.keys(f.data.days)) if (k < cutoff) delete f.data.days[k]
}

export function siteTime(): { today: { host: string; ms: number }[]; days: { date: string; ms: number }[]; since: string | null } {
  const f = timeFile().data
  const today = Object.entries(f.days[dayKey()] ?? {})
    .map(([host, ms]) => ({ host, ms }))
    .sort((a, b) => b.ms - a.ms)
  const days = lastDays(7).map((date) => ({ date, ms: Object.values(f.days[date] ?? {}).reduce((s, n) => s + n, 0) }))
  const keys = Object.keys(f.days).sort()
  return { today, days, since: keys[0] ?? null }
}

export function clearSiteTime(): void {
  const f = timeFile()
  f.data = { days: {} }
  f.flush()
}

export function flushStats(): void {
  blocks?.flush()
  times?.flush()
}
