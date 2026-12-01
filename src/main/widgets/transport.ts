// One HTTP(S) request for a widget, with the network rules enforced at the socket level:
//  - the hostname is resolved by us and every candidate address is checked; the connection is made to
//    the checked address only (so DNS rebinding can't swap in 127.0.0.1 after the check);
//  - IP literals and local names (localhost, *.local…) are checked too;
//  - no cookies, no credentials, no system proxy; a timeout; a size cap applied after decompression;
//  - redirects are followed by the caller (each hop is re-checked against the allow rules).
// No Electron imports, so it runs in unit tests.
import dns from 'node:dns'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import zlib from 'node:zlib'
import type { LookupFunction } from 'node:net'
import { FetchError } from './fetchcore'
import { isLocalName, isPrivateAddress } from './netguard'

export interface OnceOptions {
  method: 'GET' | 'POST'
  headers: Record<string, string>
  body?: string
  timeoutMs: number
  maxBytes: number
  /** The user allowed this host on their own network. */
  allowLocal: boolean
  /** Tests only: trust this certificate. */
  ca?: string | Buffer
}

export interface OnceResult {
  status: number
  headers: http.IncomingHttpHeaders
  body: string
}

/** Resolve and vet a hostname; hands the socket only an address that passed the check. */
export function guardedLookup(allowLocal: boolean): LookupFunction {
  return ((hostname: string, options: dns.LookupOptions, cb: (...a: unknown[]) => void) => {
    dns.lookup(hostname, { all: true, family: options.family ?? 0 }, (err, addrs) => {
      if (err) return cb(err)
      const ok = (addrs as dns.LookupAddress[]).filter((a) => allowLocal || !isPrivateAddress(a.address))
      if (!ok.length) return cb(new FetchError('private', `${hostname} is on your own network or this computer. Allow it in Settings › New Tab › Widget permissions to use it.`))
      if (options.all) cb(null, ok)
      else cb(null, ok[0].address, ok[0].family)
    })
  }) as LookupFunction
}

const NET_ERRORS = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ECONNRESET', 'ENETUNREACH', 'EHOSTUNREACH', 'ETIMEDOUT', 'EPIPE', 'ENETDOWN'])

export function requestOnce(u: URL, o: OnceOptions): Promise<OnceResult> {
  const host = u.hostname.replace(/^\[|\]$/g, '')
  if (!o.allowLocal) {
    if (net.isIP(host) ? isPrivateAddress(host) : isLocalName(host)) {
      return Promise.reject(new FetchError('private', `${host} is on your own network or this computer. Allow it in Settings › New Tab › Widget permissions to use it.`))
    }
  }
  const mod = u.protocol === 'https:' ? https : http
  return new Promise((resolve, reject) => {
    let done = false
    // The socket timeout below only notices silence; this one bounds the whole request (a slow drip too).
    const deadline = setTimeout(() => late(), o.timeoutMs * 2)
    const fail = (e: unknown) => {
      if (done) return
      done = true
      clearTimeout(deadline)
      reject(e)
    }
    const req = mod.request(
      u,
      {
        method: o.method,
        headers: { 'user-agent': 'Vertex-Widgets/1', 'accept-encoding': 'gzip, deflate, br', ...o.headers },
        lookup: guardedLookup(o.allowLocal),
        agent: false,
        ca: o.ca,
        timeout: o.timeoutMs
      },
      (res) => {
        const enc = String(res.headers['content-encoding'] ?? '').toLowerCase()
        const stream =
          enc === 'gzip' ? res.pipe(zlib.createGunzip()) : enc === 'deflate' ? res.pipe(zlib.createInflate()) : enc === 'br' ? res.pipe(zlib.createBrotliDecompress()) : res
        // A connection cut half way never ends the decompressor by itself.
        res.on('error', (e) => fail(new FetchError('offline', `Couldn’t read the response (${e.message})`)))
        res.on('aborted', () => fail(new FetchError('offline', `${host} stopped part way`)))
        const chunks: Buffer[] = []
        let size = 0
        stream.on('data', (c: Buffer) => {
          size += c.length
          if (size > o.maxBytes) {
            fail(new FetchError('size', `The response was larger than ${Math.round(o.maxBytes / 1_000_000)} MB`))
            req.destroy()
            res.destroy()
            return
          }
          chunks.push(c)
        })
        stream.on('end', () => {
          if (done) return
          done = true
          clearTimeout(deadline)
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') })
        })
        stream.on('error', (e) => fail(new FetchError('offline', `Couldn’t read the response (${(e as Error).message})`)))
      }
    )
    const late = () => {
      fail(new FetchError('timeout', `${host} took too long to answer`))
      req.destroy()
    }
    req.on('timeout', late)
    req.on('error', (e: NodeJS.ErrnoException) => {
      if (e instanceof FetchError) return fail(e)
      if (e.code && NET_ERRORS.has(e.code)) return fail(new FetchError('offline', e.code === 'ENOTFOUND' ? `Couldn’t find ${host}` : `Couldn’t reach ${host}`))
      fail(new FetchError('offline', `Couldn’t reach ${host} (${e.code ?? e.message})`))
    })
    if (o.body) req.write(o.body)
    req.end()
  })
}
