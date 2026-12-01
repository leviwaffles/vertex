// The widget fetch service: the ONLY way a widget reaches the network. Checks the widget type's
// permission and allowed hosts (fetchcore.checkUrl), enforces the address rules at connect time
// (transport.ts), caches responses (keeping a stale copy for offline use), merges identical requests in
// flight, and keeps each host's request rate polite with backoff.
import { net as electronNet } from 'electron'
import { widgetDef } from '@shared/widgets/catalog'
import type { WFetchResult } from '@shared/ipc'
import { checkUrl, cleanOptions, FetchError, ResponseCache, RateLimiter, retryAfterSeconds, type CachedResponse } from './fetchcore'
import { requestOnce } from './transport'
import { findInstance, onInstanceGone } from './boards'
import { isLocalAllowed, localHosts } from './permissions'
import { getSecret } from './secrets'

const cache = new ResponseCache()
let limiter = new RateLimiter()
const inflight = new Map<string, Promise<WFetchResult>>()
const MAX_REDIRECTS = 4

onInstanceGone((id) => cache.dropPrefix(`${id}|`))

/** For tests: forget cached responses and backoff. */
export function resetFetchState(): void {
  for (const k of [...inflight.keys()]) inflight.delete(k)
  cache.dropPrefix('')
  limiter = new RateLimiter()
}

/** Testing only: a certificate to trust (a local https test server). */
let testCa: string | undefined
export function setTestCa(ca: string | undefined): void {
  testCa = ca
}

const asResult = (r: CachedResponse, stale: boolean, fromCache: boolean): Extract<WFetchResult, { ok: true }> => ({ ok: true, status: r.status, contentType: r.contentType, body: r.body, fetchedAt: r.fetchedAt, stale, fromCache })
const asError = (e: unknown): WFetchResult =>
  e instanceof FetchError ? { ok: false, kind: e.kind, message: e.message, status: e.status, retryAt: e.retryAt } : { ok: false, kind: 'offline', message: 'Couldn’t connect', status: 0, retryAt: 0 }

export async function widgetFetch(instanceId: string, url: string, rawOpts: unknown): Promise<WFetchResult> {
  const inst = findInstance(instanceId)
  if (!inst) return asError(new FetchError('blocked', 'Unknown widget'))
  const def = widgetDef(inst.type)
  const o = cleanOptions(rawOpts)
  let u: URL
  try {
    u = checkUrl(url, { def, settings: inst.settings, localHosts: localHosts(), held: inst.held })
  } catch (e) {
    return asError(e)
  }
  const key = `${instanceId}|${o.method}|${u.href}|${o.body ?? ''}|${o.secret?.name ?? ''}|${JSON.stringify(o.headers)}`
  const hit = cache.get(key)
  if (hit?.fresh && !o.fresh) return asResult(hit.res, false, true)
  const running = inflight.get(key)
  if (running) return running
  const p = (async (): Promise<WFetchResult> => {
    try {
      if (!electronNet.isOnline()) throw new FetchError('offline', 'You’re offline')
      const res = await follow(u, o, instanceId, def!.type, inst.settings)
      cache.set(key, res, o.ttl)
      return asResult(res, false, false)
    } catch (e) {
      // Anything that went wrong on the way: the last good copy is better than nothing.
      const old = cache.get(key)
      if (old && e instanceof FetchError && ['offline', 'timeout', 'rate', 'http'].includes(e.kind)) return { ...asResult(old.res, true, true), staleReason: e.message }
      return asError(e)
    } finally {
      inflight.delete(key)
    }
  })()
  inflight.set(key, p)
  return p
}

async function follow(start: URL, o: ReturnType<typeof cleanOptions>, instanceId: string, type: string, instSettings: Record<string, unknown>): Promise<CachedResponse> {
  let u = start
  let method = o.method
  let body = o.body
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const host = u.hostname.replace(/^\[|\]$/g, '')
    limiter.take(host)
    const headers = { accept: 'application/json, text/plain, application/xml, text/xml, */*;q=0.5', ...o.headers }
    let target = u
    // The key goes only to the host the request started at; a redirect elsewhere loses it.
    if (o.secret && host === start.hostname.replace(/^\[|\]$/g, '')) {
      const key = getSecret(instanceId, o.secret.name)
      if (!key) throw new FetchError('blocked', 'This widget’s key isn’t set. Add it in the widget’s settings.')
      if (o.secret.query) {
        target = new URL(u.href)
        target.searchParams.set(o.secret.query, key)
      } else headers[(o.secret.header ?? 'authorization').toLowerCase() as 'accept'] = `${o.secret.prefix ?? (o.secret.header ? '' : 'Bearer ')}${key}`
    }
    const r = await requestOnce(target, { method, headers, body, timeoutMs: o.timeout, maxBytes: o.maxBytes, allowLocal: isLocalAllowed(host), ca: testCa })
    if ([301, 302, 303, 307, 308].includes(r.status) && r.headers.location) {
      const next = new URL(r.headers.location, u)
      // Every hop must pass the same rules as the first.
      checkUrl(next.href, { def: widgetDef(type), settings: instSettings, localHosts: localHosts() })
      if (r.status === 303 || ((r.status === 301 || r.status === 302) && method === 'POST')) {
        method = 'GET'
        body = undefined
      }
      u = next
      continue
    }
    if (r.status === 429 || r.status === 503) {
      const until = limiter.fail(host, retryAfterSeconds(r.headers['retry-after'] as string | undefined))
      throw new FetchError('rate', `${host} is busy; Vertex will try again later`, r.status, until)
    }
    if (r.status >= 500) {
      limiter.fail(host)
      throw new FetchError('http', `${host} had a problem (${r.status})`, r.status)
    }
    limiter.ok(host)
    if (r.status >= 400) throw new FetchError('http', r.status === 401 || r.status === 403 ? `${host} refused the request (${r.status}). Check the widget’s key or address.` : `${host} answered ${r.status}`, r.status)
    return { status: r.status, contentType: String(r.headers['content-type'] ?? ''), body: r.body, fetchedAt: Date.now() }
  }
  throw new FetchError('http', 'Too many redirects')
}
