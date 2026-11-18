// Temporary site blocks set by the Pomodoro widget while a focus round runs. Kept in main (not in the
// page), so closing the new tab doesn't lift them; each block ends on its own at its end time.
import { JsonStore, dataPath } from '../store'

interface FocusFile {
  until: number
  hosts: string[]
}

let store: JsonStore<FocusFile> | null = null
const file = () =>
  (store ??= new JsonStore<FocusFile>(dataPath('focus-block.json'), (raw) => {
    const r = (raw ?? {}) as Partial<FocusFile>
    return { until: typeof r.until === 'number' ? r.until : 0, hosts: Array.isArray(r.hosts) ? r.hosts.filter((h): h is string => typeof h === 'string').slice(0, 100) : [] }
  }))

const HOST = /^[a-z0-9.-]{1,253}$/

/** Block these sites until `until` (ms). An empty list or a past time clears it. */
export function setFocusBlock(hosts: string[], until: number): void {
  const clean = [...new Set(hosts.map((h) => h.trim().toLowerCase().replace(/^www\./, '')).filter((h) => HOST.test(h)))]
  file().data = { hosts: clean, until: clean.length && until > Date.now() ? Math.min(until, Date.now() + 4 * 3600_000) : 0 }
  file().flush()
}

export function focusBlockState(): FocusFile {
  const d = file().data
  return d.until > Date.now() ? d : { until: 0, hosts: [] }
}

/** Is this host (or a parent domain of it) blocked by a running focus round? */
export function isFocusBlocked(host: string): boolean {
  const d = file().data
  if (!d.until || d.until <= Date.now()) return false
  const h = host.toLowerCase().replace(/^www\./, '')
  return d.hosts.some((b) => h === b || h.endsWith('.' + b))
}
