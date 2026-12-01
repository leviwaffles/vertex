import { describe, expect, it, vi } from 'vitest'
import http from 'node:http'
import zlib from 'node:zlib'
import type { AddressInfo } from 'node:net'
import { isLocalName, isPrivateAddress } from '../../src/main/widgets/netguard'
import { checkUrl, cleanOptions, FetchError, hostMatches, RateLimiter, ResponseCache, retryAfterSeconds } from '../../src/main/widgets/fetchcore'
import { settingsUrls } from '../../src/shared/widgets/schema'
import { guardedLookup, requestOnce } from '../../src/main/widgets/transport'
import { cleanPermFile } from '../../src/shared/widgets/perms'
import { cleanTheme, parseFromBox, parseToBox } from '../../src/shared/widgets/boxproto'
import { coerceField, validateSettings } from '../../src/shared/widgets/schema'
import type { WidgetDef } from '../../src/shared/widgets/catalog'

const def = (over: Partial<WidgetDef> = {}): WidgetDef => ({
  type: 'weather',
  name: 'Weather',
  description: '',
  category: 'info',
  icon: 'sun',
  size: { default: { w: 2, h: 2 }, min: { w: 1, h: 1 }, max: { w: 4, h: 4 } },
  settings: [
    { key: 'feed', label: 'Feed', type: 'url', default: '' },
    { key: 'extra', label: 'Extra', type: 'list', default: [], item: [{ key: 'url', label: 'URL', type: 'url', default: '' }] }
  ],
  permissions: ['network'],
  hosts: ['api.open-meteo.com', '*.example.org'],
  refresh: 0,
  multi: true,
  ...over
})

const kind = (fn: () => unknown): string => {
  try {
    fn()
    return 'ok'
  } catch (e) {
    return e instanceof FetchError ? e.kind : 'other'
  }
}

describe('private address guard', () => {
  it('blocks loopback, private, link-local and reserved IPv4', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '192.0.2.5', '198.18.0.1'])
      expect(isPrivateAddress(ip), ip).toBe(true)
  })
  it('allows public IPv4', () => {
    for (const ip of ['1.1.1.1', '8.8.8.8', '172.32.0.1', '100.128.0.1', '93.184.216.34']) expect(isPrivateAddress(ip), ip).toBe(false)
  })
  it('handles IPv6, including mapped and translated IPv4', () => {
    for (const ip of ['::1', '::', 'fe80::1', 'fc00::1', 'fd12:3456::1', 'ff02::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '64:ff9b::a00:1', '2002:c0a8:0101::1', '2001:db8::1'])
      expect(isPrivateAddress(ip), ip).toBe(true)
    for (const ip of ['2606:4700:4700::1111', '::ffff:8.8.8.8', '2a00:1450:4001::200e']) expect(isPrivateAddress(ip), ip).toBe(false)
  })
  it('treats garbage as private', () => {
    expect(isPrivateAddress('not-an-ip')).toBe(true)
    expect(isPrivateAddress('1.2.3')).toBe(true)
  })
  it('knows local names', () => {
    for (const n of ['localhost', 'printer.local', 'nas', 'x.localhost', 'router.lan', 'box.home.arpa']) expect(isLocalName(n), n).toBe(true)
    expect(isLocalName('example.com')).toBe(false)
  })
})

describe('which URLs a widget may fetch', () => {
  const allow = (url: string, settings: Record<string, unknown> = {}, localHosts: string[] = [], d = def()) => kind(() => checkUrl(url, { def: d, settings, localHosts }))
  it('allows the declared hosts over https', () => {
    expect(allow('https://api.open-meteo.com/v1/forecast?x=1')).toBe('ok')
    expect(allow('https://example.org/a')).toBe('ok')
    expect(allow('https://cdn.example.org/a')).toBe('ok')
  })
  it('blocks other hosts, look-alikes and plain http', () => {
    expect(allow('https://evil.com/')).toBe('blocked')
    expect(allow('https://api.open-meteo.com.evil.com/')).toBe('blocked')
    expect(allow('https://notexample.org/')).toBe('blocked')
    expect(allow('http://api.open-meteo.com/')).toBe('blocked')
    expect(allow('https://user:pw@api.open-meteo.com/')).toBe('blocked')
    expect(allow('https://api.open-meteo.com:8443/')).toBe('blocked')
    expect(allow('file:///c:/windows/win.ini')).toBe('blocked')
    expect(allow('javascript:alert(1)')).toBe('blocked')
  })
  it('allows the exact host of a URL typed into the widget, including inside lists', () => {
    expect(allow('https://news.site/feed.xml', { feed: 'https://news.site/rss' })).toBe('ok')
    expect(allow('https://other.site/', { feed: 'https://news.site/rss' })).toBe('blocked')
    expect(allow('https://b.site/x', { extra: [{ url: 'https://b.site/' }] })).toBe('ok')
    expect(allow('https://news.site:8443/x', { feed: 'https://news.site:8443/rss' })).toBe('ok')
    expect(allow('https://news.site:9000/x', { feed: 'https://news.site:8443/rss' })).toBe('blocked')
    expect(allow('https://news.site:8443/x', { feed: 'https://news.site/rss' })).toBe('blocked')
  })
  it('allows a local host (even over http) only when the user listed it', () => {
    expect(allow('http://homeassistant.local:8123/api')).toBe('blocked')
    const typed = { feed: 'http://homeassistant.local:8123/' }
    expect(allow('http://homeassistant.local:8123/api', typed)).toBe('blocked')
    expect(allow('http://homeassistant.local:8123/api', typed, ['homeassistant.local'])).toBe('ok')
    // Allowing a host doesn't hand it to widgets that don't name it, nor its other ports.
    expect(allow('http://homeassistant.local:8123/api', {}, ['homeassistant.local'])).toBe('blocked')
    expect(allow('http://homeassistant.local:80/', typed, ['homeassistant.local'])).toBe('blocked')
  })
  it('refuses widgets that don’t declare network', () => {
    expect(allow('https://api.open-meteo.com/', {}, [], def({ permissions: [] }))).toBe('blocked')
    expect(kind(() => checkUrl('https://x.com', { def: undefined, settings: {}, localHosts: [] }))).toBe('blocked')
  })
  it('matches hosts exactly or by wildcard', () => {
    expect(hostMatches('a.b.com', '*.b.com')).toBe(true)
    expect(hostMatches('b.com', '*.b.com')).toBe(true)
    expect(hostMatches('ab.com', '*.b.com')).toBe(false)
    expect(hostMatches('A.COM.', 'a.com')).toBe(true)
  })
  it('collects typed URLs', () => {
    expect(settingsUrls(def().settings, { feed: 'https://a/', extra: [{ url: 'https://b/' }, { url: '' }] })).toEqual(['https://a/', 'https://b/'])
  })
})

describe('fetch options from the page', () => {
  it('keeps only safe headers and clamps numbers', () => {
    const o = cleanOptions({ headers: { Accept: 'application/json', Cookie: 'a=b', Authorization: 'x', 'X-Api': 'v', Host: 'evil', Bad: 'a\r\nb' }, ttl: 1e12, timeout: 1, maxBytes: 1e10, method: 'DELETE' })
    expect(o.headers).toEqual({ accept: 'application/json', 'x-api': 'v' })
    expect(o.ttl).toBe(24 * 60 * 60_000)
    expect(o.timeout).toBe(1000)
    expect(o.maxBytes).toBe(5_000_000)
    expect(o.method).toBe('GET')
  })
  it('validates the key placement', () => {
    expect(cleanOptions({ secret: { name: 'apiKey', query: 'key' } }).secret).toEqual({ name: 'apiKey', header: undefined, query: 'key', prefix: undefined })
    expect(cleanOptions({ secret: { name: '../x' } }).secret).toBeUndefined()
    expect(cleanOptions({ secret: { name: 'k', header: 'Bad Header\n' } }).secret?.header).toBeUndefined()
  })
})

describe('response cache', () => {
  const res = (body: string) => ({ status: 200, contentType: 'text/plain', body, fetchedAt: 1 })
  it('serves fresh, then stale, entries', () => {
    const c = new ResponseCache()
    c.set('a', res('x'), 1000, 0)
    expect(c.get('a', 500)?.fresh).toBe(true)
    expect(c.get('a', 1500)?.fresh).toBe(false)
    expect(c.get('a', 1500)?.res.body).toBe('x')
  })
  it('evicts least recently used by count and bytes', () => {
    const c = new ResponseCache(2, 1000)
    c.set('a', res('1'), 1000, 0)
    c.set('b', res('2'), 1000, 0)
    c.get('a', 0)
    c.set('c', res('3'), 1000, 0)
    expect(c.get('b', 0)).toBeNull()
    expect(c.get('a', 0)).not.toBeNull()
    c.set('big', res('x'.repeat(999)), 1000, 0)
    expect(c.size).toBeLessThanOrEqual(2)
  })
  it('drops an instance’s entries', () => {
    const c = new ResponseCache()
    c.set('w1|GET|a', res('1'), 1000, 0)
    c.set('w2|GET|a', res('1'), 1000, 0)
    c.dropPrefix('w1|')
    expect(c.size).toBe(1)
  })
})

describe('rate limiter', () => {
  it('limits requests per window', () => {
    const r = new RateLimiter(3, 1000)
    r.take('h', 0)
    r.take('h', 1)
    r.take('h', 2)
    expect(kind(() => r.take('h', 3))).toBe('rate')
    expect(kind(() => r.take('other', 3))).toBe('ok')
    expect(kind(() => r.take('h', 1001))).toBe('ok')
  })
  it('backs off exponentially and honours Retry-After', () => {
    const r = new RateLimiter(100, 1000, 1000, 60_000)
    expect(r.fail('h', undefined, 0)).toBe(1000)
    expect(r.fail('h', undefined, 0)).toBe(2000)
    expect(kind(() => r.take('h', 1500))).toBe('rate')
    expect(r.fail('h', 30, 0)).toBe(30_000)
    r.ok('h')
    expect(kind(() => r.take('h', 1))).toBe('ok')
  })
  it('parses Retry-After', () => {
    expect(retryAfterSeconds('120')).toBe(120)
    expect(retryAfterSeconds(new Date(10_000).toUTCString(), 0)).toBe(10)
    expect(retryAfterSeconds('soon')).toBeUndefined()
  })
})

describe('transport (local test server)', () => {
  const serve = (handler: http.RequestListener) =>
    new Promise<{ url: string; close: () => void }>((resolve) => {
      const s = http.createServer(handler).listen(0, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${(s.address() as AddressInfo).port}`, close: () => s.close() }))
    })
  const base = { method: 'GET' as const, headers: {}, timeoutMs: 2000, maxBytes: 1000, allowLocal: true }

  it('refuses this computer unless the host was allowed', async () => {
    const s = await serve((_q, r) => r.end('hi'))
    try {
      await expect(requestOnce(new URL(s.url), { ...base, allowLocal: false })).rejects.toMatchObject({ kind: 'private' })
      await expect(requestOnce(new URL(s.url.replace('127.0.0.1', 'localhost')), { ...base, allowLocal: false })).rejects.toMatchObject({ kind: 'private' })
      const ok = await requestOnce(new URL(s.url), base)
      expect(ok.body).toBe('hi')
    } finally {
      s.close()
    }
  })
  it('checks resolved addresses at connect time (a name that resolves to loopback)', async () => {
    const err = await new Promise((resolve) => guardedLookup(false)('localhost', {}, (e: unknown) => resolve(e)))
    expect(err).toBeInstanceOf(FetchError)
    expect((err as FetchError).kind).toBe('private')
  })
  it('sends no cookies and caps the size after decompression', async () => {
    let cookie: string | undefined = 'unset'
    const s = await serve((q, r) => {
      cookie = q.headers.cookie
      r.setHeader('content-encoding', 'gzip')
      r.end(zlib.gzipSync('x'.repeat(5000)))
    })
    try {
      await expect(requestOnce(new URL(s.url), base)).rejects.toMatchObject({ kind: 'size' })
      expect(cookie).toBeUndefined()
      const small = await requestOnce(new URL(s.url), { ...base, maxBytes: 10_000 })
      expect(small.body.length).toBe(5000)
    } finally {
      s.close()
    }
  })
  it('times out', async () => {
    const s = await serve(() => {
      /* never answers */
    })
    try {
      await expect(requestOnce(new URL(s.url), { ...base, timeoutMs: 200 })).rejects.toMatchObject({ kind: 'timeout' })
    } finally {
      s.close()
    }
  })
})

describe('permission file', () => {
  it('keeps only known answers and valid hosts', () => {
    const f = cleanPermFile({ grants: { weather: { network: 'allow', tabs: 'deny', bogus: 'allow' }, 'BAD TYPE': { tabs: 'allow' }, x: { tabs: 'maybe' } }, localHosts: ['NAS.local', 'bad host', '192.168.1.2', '*.lan', 5] })
    expect(f.grants).toEqual({ weather: { network: 'allow', tabs: 'deny' } })
    expect(f.localHosts).toEqual(['nas.local', '192.168.1.2', '*.lan'])
    expect(cleanPermFile(null)).toEqual({ grants: {}, localHosts: [] })
  })
})

describe('key fields', () => {
  it('never keep a value in settings', () => {
    const f = { key: 'apiKey', label: 'Key', type: 'secret' as const, default: '' as const }
    expect(coerceField(f, 'sk-123')).toBe('')
    expect(validateSettings([f], { apiKey: 'sk-123' })).toEqual({ apiKey: '' })
  })
})

describe('widget box protocol', () => {
  it('accepts well-formed calls and rejects the rest', () => {
    expect(parseFromBox({ vx: 1, t: 'ready' })).toEqual({ vx: 1, t: 'ready' })
    expect(parseFromBox({ vx: 1, t: 'call', id: 1, method: 'fetch', args: ['https://a.com'] })).not.toBeNull()
    expect(parseFromBox({ vx: 1, t: 'call', id: 1, method: 'eval', args: [] })).toBeNull()
    expect(parseFromBox({ vx: 1, t: 'call', id: 1, method: 'open', args: ['javascript:alert(1)'] })).toBeNull()
    expect(parseFromBox({ vx: 1, t: 'call', id: -1, method: 'storage.get', args: [] })).toBeNull()
    expect(parseFromBox({ vx: 1, t: 'call', id: 2, method: 'storage.set', args: ['x'.repeat(300_000)] })).toBeNull()
    expect(parseFromBox({ vx: 2, t: 'ready' })).toBeNull()
    expect(parseFromBox('ready')).toBeNull()
    expect(parseFromBox({ vx: 1, t: 'height', h: 1e9 })).toEqual({ vx: 1, t: 'height', h: 4000 })
  })
  it('validates board messages inside the box', () => {
    expect(parseToBox({ vx: 1, t: 'init', code: 'x', settings: {}, theme: {}, size: { w: 1, h: 1 } })).not.toBeNull()
    expect(parseToBox({ vx: 1, t: 'init', code: 'x'.repeat(300_000), settings: {}, theme: {}, size: {} })).toBeNull()
    expect(parseToBox({ vx: 1, t: 'reply', id: 1.5, ok: true })).toBeNull()
  })
  it('passes only plain theme tokens', () => {
    expect(cleanTheme({ '--text': '#111', '--bg': 'url(https://evil/x.png)', '--surface': 'red; } body { x', '--evil': 'red' })).toEqual({ '--text': '#111' })
  })
})

describe('refresh loop', () => {
  // A fake scheduler: `tick()` fires every subscription; the loop decides itself whether a run is due.
  const fakeScheduler = () => {
    const subs: (() => void)[] = []
    return {
      every: (_ms: number, fn: () => void, _active: () => boolean, _err: (e: unknown) => void, opts: { immediate?: boolean }) => {
        subs.push(fn)
        if (opts.immediate !== false) fn()
        return () => subs.splice(subs.indexOf(fn), 1)
      },
      tick: () => subs.forEach((f) => f())
    }
  }
  const flush = () => new Promise((r) => setTimeout(r, 0))

  it('runs now, then only when due; backs off after failures; stops when cancelled', async () => {
    const listeners = new Map<string, () => void>()
    vi.stubGlobal('navigator', { onLine: true })
    vi.stubGlobal('addEventListener', (t: string, f: () => void) => listeners.set(t, f))
    vi.stubGlobal('removeEventListener', (t: string) => listeners.delete(t))
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(0)
    const { refreshLoop } = await import('../../src/renderer/pages/newtab/runtime/net')
    const s = fakeScheduler()
    let runs = 0
    let fail = false
    const fails: unknown[] = []
    const cancel = refreshLoop(s as never, () => true, 60_000, () => {
      runs++
      if (fail) throw new Error('down')
    }, (e) => fails.push(e), () => {})
    await flush()
    expect(runs).toBe(1)
    vi.setSystemTime(30_000)
    s.tick()
    await flush()
    expect(runs).toBe(1) // not due yet
    vi.setSystemTime(61_000)
    fail = true
    s.tick()
    await flush()
    expect(runs).toBe(2)
    expect(fails.length).toBe(1)
    vi.setSystemTime(70_000)
    s.tick()
    await flush()
    expect(runs).toBe(2) // backing off (30 s after the first failure)
    vi.setSystemTime(92_000)
    fail = false
    s.tick()
    await flush()
    expect(runs).toBe(3)
    // Offline: nothing runs; back online runs at once.
    ;(globalThis.navigator as { onLine: boolean }).onLine = false
    vi.setSystemTime(200_000)
    s.tick()
    await flush()
    expect(runs).toBe(3)
    ;(globalThis.navigator as { onLine: boolean }).onLine = true
    listeners.get('online')?.()
    await flush()
    expect(runs).toBe(4)
    cancel()
    expect(listeners.has('online')).toBe(false)
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })
})
