// Pure helpers for dangerous-site lists and password generation (kept free of Electron so they're testable).
import { getDomain } from 'tldts'
import type { ThreatKind } from './types'

const HOST_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/

/** Hosts-file text ("0.0.0.0 bad.example") → host names. */
export function parseHosts(text: string): string[] {
  const out: string[] = []
  for (const raw of text.split('\n')) {
    const line = raw.replace(/#.*/, '').trim()
    if (!line) continue
    const host = line.split(/\s+/).pop()!.toLowerCase().replace(/\.$/, '')
    if (host !== 'localhost' && HOST_RE.test(host) && !/^\d+(\.\d+){3}$/.test(host)) out.push(host)
  }
  return out
}

/**
 * Which list (if any) a host is on: the host itself or any parent down to its registrable domain
 * (never a bare public suffix like "co.uk" or "github.io").
 */
export function lookupHost(host: string, sets: Record<ThreatKind, Set<string>>): ThreatKind | null {
  host = host.toLowerCase().replace(/\.$/, '')
  if (!host) return null
  const site = getDomain(host, { allowPrivateDomains: true }) ?? host
  for (let h = host; ; ) {
    if (sets.phishing.has(h)) return 'phishing'
    if (sets.malware.has(h)) return 'malware'
    if (h === site || !h.includes('.')) return null
    h = h.slice(h.indexOf('.') + 1)
  }
}

/** Registrable domain ("site") from the Public Suffix List; alice.github.io and bob.github.io differ. */
export function siteOfHost(host: string): string {
  if (!host || /^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(':')) return host
  return getDomain(host, { allowPrivateDomains: true }) ?? host
}

const CHARS = { lower: 'abcdefghijkmnopqrstuvwxyz', upper: 'ABCDEFGHJKLMNPQRSTUVWXYZ', digits: '23456789', symbols: '!#$%&*+-=?@^_' }

/** Unbiased random integer in [0, n) from the OS generator. */
function randomInt(n: number): number {
  const buf = new Uint32Array(1)
  const limit = Math.floor(0x100000000 / n) * n
  do crypto.getRandomValues(buf)
  while (buf[0] >= limit)
  return buf[0] % n
}

/** A strong password with every character class (look-alike characters left out). */
export function generatePassword(length = 20): string {
  const all = CHARS.lower + CHARS.upper + CHARS.digits + CHARS.symbols
  const pick = (set: string) => set[randomInt(set.length)]
  const out = [pick(CHARS.lower), pick(CHARS.upper), pick(CHARS.digits), pick(CHARS.symbols)]
  while (out.length < length) out.push(pick(all))
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out.join('')
}
