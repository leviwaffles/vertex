// The rules of the widget fetch service, kept free of Electron and sockets so they can be unit-tested:
// which URLs an instance may fetch, the response cache, and the per-host rate limiter with backoff.
import type { WidgetDef } from '@shared/widgets/catalog'
import { settingsUrls } from '@shared/widgets/schema'
import type { WFetchOptions } from '@shared/ipc'

const DEFAULT_TTL = 5 * 60_000
const MAX_TTL = 24 * 60 * 60_000
const HEADER_OK = /^(accept|accept-language|content-type|cache-control|if-none-match|x-[a-z0-9-]{1,40})$/i
/** Headers a key may never be sent as: they change how the request itself works. */
const HEADER_NEVER = /^(host|cookie|origin|referer|user-agent|connection|keep-alive|te|trailer|transfer-encoding|content-.*|upgrade|expect|accept-encoding|proxy-.*|sec-.*)$/i

export type FetchFailure = 'blocked' | 'private' | 'offline' | 'timeout' | 'http' | 'size' | 'rate' | 'type'

export class FetchError extends Error {
  constructor(
    readonly kind: FetchFailure,
    message: string,
    readonly status = 0,
    /** For 'rate': when the host may be tried again (ms since epoch). */
    readonly retryAt = 0
  ) {
    super(message)
  }
}

/** "example.com" matches only itself; "*.example.com" matches example.com and any subdomain. */
export function hostMatches(host: string, pattern: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, '')
  const p = pattern.toLowerCase()
  if (p.startsWith('*.')) {
    const base = p.slice(2)
    return h === base || h.endsWith('.' + base)
  }
  return h === p
}

export interface AllowInput {
  def: WidgetDef | undefined
  settings: Record<string, unknown>
  /** Hosts the user allowed on their local network (Settings › New Tab › Widget permissions). */
  localHosts: string[]
  /** The widget came in an import and you haven't let it load its addresses yet. */
  held?: boolean
}

/**
 * May this instance fetch `raw`? Returns the parsed URL, or throws a FetchError explaining why not.
 * Allowed: https to the type's declared hosts, or to the exact host of a URL the user typed into this
 * instance's settings. Plain http only to a host the user allowed on the local network.
 */
export function checkUrl(raw: string, a: AllowInput): URL {
  if (!a.def) throw new FetchError('blocked', 'Unknown widget')
  if (!a.def.permissions.includes('network')) throw new FetchError('blocked', `${a.def.name} doesn’t use the internet`)
  if (a.held) throw new FetchError('blocked', 'This imported widget is waiting for you to turn it on')
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    throw new FetchError('blocked', 'That isn’t a web address')
  }
  if (u.username || u.password) throw new FetchError('blocked', 'Addresses with a user name or password aren’t allowed')
  const host = u.hostname.replace(/^\[|\]$/g, '')
  const local = a.localHosts.some((p) => hostMatches(host, p))
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) throw new FetchError('blocked', 'Widgets only connect over https')
  const declared = (a.def.hosts ?? []).some((p) => hostMatches(host, p)) && (u.port === '' || u.port === '443')
  // A URL the user typed allows exactly its host and port (https://feeds.example:8443 allows that port only).
  const typed = settingsUrls(a.def.settings, a.settings).some((s) => {
    try {
      const t = new URL(s)
      return t.hostname.toLowerCase() === host.toLowerCase() && t.port === u.port
    } catch {
      return false
    }
  })
  // Being allowed on your network only lifts the address rules: the widget must still name that host.
  if (!declared && !typed) throw new FetchError('blocked', `${a.def.name} isn’t allowed to reach ${u.host}`)
  return u
}

export interface CachedResponse {
  status: number
  contentType: string
  body: string
  fetchedAt: number
}

/** Small LRU of responses. Entries past their TTL are still kept (marked stale) for offline fallback. */
export class ResponseCache {
  private map = new Map<string, { res: CachedResponse; expires: number }>()
  private bytes = 0
  constructor(
    private maxEntries = 300,
    private maxBytes = 24_000_000
  ) {}

  get(key: string, now = Date.now()): { res: CachedResponse; fresh: boolean } | null {
    const e = this.map.get(key)
    if (!e) return null
    this.map.delete(key)
    this.map.set(key, e) // most recently used
    return { res: e.res, fresh: now < e.expires }
  }

  set(key: string, res: CachedResponse, ttlMs: number, now = Date.now()): void {
    this.delete(key)
    this.map.set(key, { res, expires: now + ttlMs })
    this.bytes += res.body.length
    for (const k of this.map.keys()) {
      if (this.map.size <= this.maxEntries && this.bytes <= this.maxBytes) break
      this.delete(k)
    }
  }

  delete(key: string): void {
    const e = this.map.get(key)
    if (!e) return
    this.bytes -= e.res.body.length
    this.map.delete(key)
  }

  /** Forget everything a widget instance fetched (when it's removed). */
  dropPrefix(prefix: string): void {
    for (const k of [...this.map.keys()]) if (k.startsWith(prefix)) this.delete(k)
  }

  get size(): number {
    return this.map.size
  }
}

/**
 * Per-host politeness: at most `limit` requests per `windowMs`, and after a 429/503 or a failure, an
 * exponential backoff (or the server's Retry-After) before the host is tried again.
 */
export class RateLimiter {
  private hits = new Map<string, number[]>()
  private backoff = new Map<string, { until: number; step: number }>()
  constructor(
    private limit = 30,
    private windowMs = 60_000,
    private baseBackoff = 15_000,
    private maxBackoff = 30 * 60_000
  ) {}

  /** Throws a 'rate' FetchError if the host can't be asked right now; otherwise records the request. */
  take(host: string, now = Date.now()): void {
    const b = this.backoff.get(host)
    if (b && now < b.until) throw new FetchError('rate', `${host} asked Vertex to slow down`, 429, b.until)
    const list = (this.hits.get(host) ?? []).filter((t) => now - t < this.windowMs)
    if (list.length >= this.limit) throw new FetchError('rate', `Too many requests to ${host}`, 429, list[0] + this.windowMs)
    list.push(now)
    this.hits.set(host, list)
  }

  /** The server pushed back (429/503) or failed: back off, honouring Retry-After (seconds) if given. */
  fail(host: string, retryAfterSec?: number, now = Date.now()): number {
    const prev = this.backoff.get(host)
    const step = (prev?.step ?? 0) + 1
    const wait = retryAfterSec && retryAfterSec > 0 ? Math.min(this.maxBackoff, retryAfterSec * 1000) : Math.min(this.maxBackoff, this.baseBackoff * 2 ** (step - 1))
    const until = now + wait
    this.backoff.set(host, { until, step })
    return until
  }

  ok(host: string): void {
    this.backoff.delete(host)
  }
}

/** Parse a Retry-After header (seconds or an HTTP date) into seconds. */
export function retryAfterSeconds(v: string | undefined, now = Date.now()): number | undefined {
  if (!v) return undefined
  if (/^\d+$/.test(v.trim())) return Number(v.trim())
  const t = Date.parse(v)
  return Number.isNaN(t) ? undefined : Math.max(0, Math.round((t - now) / 1000))
}

/** Clean what the page sent. Anything odd is dropped rather than passed on. */
export function cleanOptions(raw: unknown): Required<Omit<WFetchOptions, 'body' | 'secret'>> & Pick<WFetchOptions, 'body' | 'secret'> {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const headers: Record<string, string> = {}
  if (o.headers && typeof o.headers === 'object') {
    for (const [k, v] of Object.entries(o.headers as Record<string, unknown>).slice(0, 12)) {
      if (HEADER_OK.test(k) && typeof v === 'string' && v.length <= 512 && !/[\r\n]/.test(v)) headers[k.toLowerCase()] = v
    }
  }
  const sec = o.secret && typeof o.secret === 'object' ? (o.secret as Record<string, unknown>) : null
  const secret =
    sec && typeof sec.name === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(sec.name)
      ? {
          name: sec.name,
          header: typeof sec.header === 'string' && /^[A-Za-z0-9-]{1,40}$/.test(sec.header) && !HEADER_NEVER.test(sec.header) ? sec.header : undefined,
          query: typeof sec.query === 'string' && /^[A-Za-z0-9_.-]{1,40}$/.test(sec.query) ? sec.query : undefined,
          prefix: typeof sec.prefix === 'string' && /^[A-Za-z]{0,20} ?$/.test(sec.prefix) ? sec.prefix : undefined
        }
      : undefined
  const num = (x: unknown, d: number, lo: number, hi: number) => (typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d)
  return {
    method: o.method === 'POST' ? 'POST' : 'GET',
    headers,
    body: typeof o.body === 'string' && o.body.length <= 64_000 ? o.body : undefined,
    ttl: num(o.ttl, DEFAULT_TTL, 0, MAX_TTL),
    timeout: num(o.timeout, 15_000, 1_000, 30_000),
    maxBytes: num(o.maxBytes, 2_000_000, 1_000, 5_000_000),
    fresh: o.fresh === true,
    secret
  }
}

