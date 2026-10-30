// Dangerous-site protection: blocks known phishing and malware hosts.
// Lists: malware-filter's phishing-filter (OpenPhish, PhishTank, IPThreat; CC BY-SA 4.0) and
// urlhaus-filter (abuse.ch URLhaus; CC0). Both refresh twice a day upstream; Vertex checks every 12 hours.
// Only the lists are downloaded: the sites you visit are checked locally and never sent anywhere.
import fs from 'node:fs'
import { hostOf } from '@shared/url'
import { lookupHost, parseHosts } from '@shared/safety'
import type { ThreatKind } from '@shared/types'
import { dataPath, writeFileAtomic } from './store'
import { settings } from './settings'

const SOURCES: Record<ThreatKind, string[]> = {
  phishing: [
    'https://malware-filter.gitlab.io/malware-filter/phishing-filter-hosts.txt',
    'https://curbengh.github.io/malware-filter/phishing-filter-hosts.txt',
    'https://malware-filter.pages.dev/phishing-filter-hosts.txt'
  ],
  malware: [
    'https://malware-filter.gitlab.io/malware-filter/urlhaus-filter-hosts-online.txt',
    'https://curbengh.github.io/malware-filter/urlhaus-filter-hosts-online.txt',
    'https://malware-filter.pages.dev/urlhaus-filter-hosts-online.txt'
  ]
}
const REFRESH = 12 * 3600 * 1000

interface Cache {
  updatedAt: number
  phishing: string[]
  malware: string[]
}

const lists: Record<ThreatKind, Set<string>> = { phishing: new Set(), malware: new Set() }
let updatedAt = 0
let updating: Promise<boolean> | null = null
/** Hosts you chose to visit anyway, for this run of Vertex only. */
const allowed = new Set<string>()

const lookup = (host: string) => lookupHost(host, lists)

export function threatFor(url: string): ThreatKind | null {
  if (!settings.value.privacy.safeBrowsing || !/^(https?|wss?):/i.test(url)) return null
  const host = hostOf(url)
  if (allowed.has(host)) return null
  return lookup(host)
}

export function allowHostForSession(host: string): void {
  allowed.add(host.toLowerCase())
}

export function threatStatus(): { updatedAt: number; phishing: number; malware: number; updating: boolean } {
  return { updatedAt, phishing: lists.phishing.size, malware: lists.malware.size, updating: !!updating }
}

async function fetchList(urls: string[]): Promise<string[]> {
  let lastErr: unknown
  for (const url of urls) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const hosts = parseHosts(await res.text())
      if (hosts.length < 50) throw new Error('list looks empty') // don't replace a good list with a broken one
      return hosts
    } catch (e) {
      lastErr = e
    }
  }
  throw lastErr
}

/** Download fresh lists. Keeps the old ones if anything fails. */
export function updateThreatLists(): Promise<boolean> {
  if (updating) return updating
  updating = (async () => {
    try {
      const [phishing, malware] = await Promise.all([fetchList(SOURCES.phishing), fetchList(SOURCES.malware)])
      lists.phishing = new Set(phishing)
      lists.malware = new Set(malware)
      updatedAt = Date.now()
      const cache: Cache = { updatedAt, phishing, malware }
      writeFileAtomic(dataPath('threat-lists.json'), JSON.stringify(cache))
      return true
    } catch (e) {
      console.warn('Dangerous-site lists not updated:', e)
      return false
    } finally {
      updating = null
    }
  })()
  return updating
}

export function initThreats(): void {
  try {
    const c = JSON.parse(fs.readFileSync(dataPath('threat-lists.json'), 'utf8')) as Cache
    if (Array.isArray(c.phishing) && Array.isArray(c.malware)) {
      lists.phishing = new Set(c.phishing)
      lists.malware = new Set(c.malware)
      updatedAt = Number(c.updatedAt) || 0
    }
  } catch {
    /* first run or unreadable cache: download below */
  }
  const tick = () => {
    if (settings.value.privacy.safeBrowsing && Date.now() - updatedAt > REFRESH) void updateThreatLists()
  }
  setTimeout(tick, 3000)
  setInterval(tick, 3600 * 1000).unref?.()
}
