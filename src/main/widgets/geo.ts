// City search for the widget location (Settings › New Tab, and later the Weather widget), through
// Open-Meteo's free, keyless geocoding API. Uses the same guarded transport as widget fetches.
import type { GeoPlace } from '@shared/ipc'
import { requestOnce } from './transport'

const cache = new Map<string, GeoPlace[]>()

export async function searchPlaces(q: string): Promise<GeoPlace[]> {
  const query = q.trim()
  if (query.length < 2) return []
  const key = query.toLowerCase()
  const hit = cache.get(key)
  if (hit) return hit
  const u = new URL('https://geocoding-api.open-meteo.com/v1/search')
  u.searchParams.set('name', query)
  u.searchParams.set('count', '8')
  u.searchParams.set('format', 'json')
  const r = await requestOnce(u, { method: 'GET', headers: { accept: 'application/json' }, timeoutMs: 10_000, maxBytes: 300_000, allowLocal: false })
  if (r.status !== 200) throw new Error('City search isn’t answering right now')
  const data = JSON.parse(r.body) as { results?: Record<string, unknown>[] }
  const out: GeoPlace[] = []
  for (const p of data.results ?? []) {
    const lat = Number(p.latitude)
    const lon = Number(p.longitude)
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue
    const parts = [p.name, p.admin1, p.country].filter((x): x is string => typeof x === 'string' && !!x)
    const label = [...new Set(parts)].join(', ').slice(0, 120)
    const tz = typeof p.timezone === 'string' && /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)*$/.test(p.timezone) ? p.timezone : ''
    out.push({ label, lat: Math.round(lat * 1e4) / 1e4, lon: Math.round(lon * 1e4) / 1e4, timezone: tz })
  }
  if (cache.size > 100) cache.clear()
  cache.set(key, out)
  return out
}
