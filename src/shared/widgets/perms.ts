// The saved widget permission answers (userData/widget-permissions.json), validated on load.
import { PERMISSION_LABELS, type WidgetPermission } from './catalog'

export type Grant = 'allow' | 'deny'
export interface PermFile {
  grants: Record<string, Partial<Record<WidgetPermission, Grant>>>
  /** Hosts on your own network widgets may reach (a home server, a NAS dashboard…). */
  localHosts: string[]
}

const PERMS = Object.keys(PERMISSION_LABELS) as WidgetPermission[]
const HOST = /^(\*\.)?[a-z0-9]([a-z0-9-]{0,62})(\.[a-z0-9]([a-z0-9-]{0,62}))*$|^\d{1,3}(\.\d{1,3}){3}$/i

export function cleanPermFile(raw: unknown): PermFile {
  const out: PermFile = { grants: {}, localHosts: [] }
  if (!raw || typeof raw !== 'object') return out
  const r = raw as Record<string, unknown>
  if (r.grants && typeof r.grants === 'object') {
    for (const [type, g] of Object.entries(r.grants as Record<string, unknown>)) {
      if (!/^[a-z0-9-]{1,40}$/.test(type) || !g || typeof g !== 'object') continue
      const clean: Partial<Record<WidgetPermission, Grant>> = {}
      for (const p of PERMS) {
        const v = (g as Record<string, unknown>)[p]
        if (v === 'allow' || v === 'deny') clean[p] = v
      }
      if (Object.keys(clean).length) out.grants[type] = clean
    }
  }
  if (Array.isArray(r.localHosts)) out.localHosts = [...new Set(r.localHosts.filter((h): h is string => typeof h === 'string' && HOST.test(h)).map((h) => h.toLowerCase()))].slice(0, 50)
  return out
}

