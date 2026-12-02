// URL parsing and validation used by the address bar, navigation guards and new-window handling.
import { SEARCH_ENGINES } from './defaults'
import type { Settings } from './types'

export const INTERNAL_PAGES = ['newtab', 'settings', 'history', 'bookmarks', 'downloads', 'about', 'reader'] as const
export type InternalPage = (typeof INTERNAL_PAGES)[number]

export const NEWTAB_URL = 'vertex://newtab/'

export function isInternalUrl(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'vertex:' && (INTERNAL_PAGES as readonly string[]).includes(u.hostname)
  } catch {
    return false
  }
}

export type UrlVerdict = 'web' | 'internal' | 'file' | 'safe-data' | 'external' | 'extension' | 'blocked'

const SAFE_SCHEMES = new Set(['http:', 'https:'])
const BLOCKED_SCHEMES = new Set(['javascript:', 'vbscript:', 'chrome:', 'devtools:', 'view-source:'])

/** Classify a URL for navigation decisions. */
export function classifyUrl(url: string): UrlVerdict {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return 'blocked'
  }
  if (SAFE_SCHEMES.has(u.protocol)) return 'web'
  if (u.protocol === 'vertex:') return isInternalUrl(url) ? 'internal' : 'blocked'
  if (u.protocol === 'file:') return 'file'
  if (u.protocol === 'about:') return u.href === 'about:blank' ? 'web' : 'blocked'
  if (u.protocol === 'blob:') return 'safe-data'
  // Pages of installed extensions (options, onboarding). Web pages can't navigate to them (guardNavigation).
  if (u.protocol === 'chrome-extension:') return /^[a-p]{32}$/.test(u.hostname) ? 'extension' : 'blocked'
  if (u.protocol === 'data:') return /^data:(image|video|audio|application\/pdf|text\/plain)/i.test(url) ? 'safe-data' : 'blocked'
  if (BLOCKED_SCHEMES.has(u.protocol)) return 'blocked'
  // Anything else (mailto:, ms-settings:, zoommtg:, ...) is handed to the OS after confirmation.
  return /^[a-z][a-z0-9+.-]*:$/i.test(u.protocol) ? 'external' : 'blocked'
}

export function searchUrl(s: Settings, query: string): string {
  const tpl = s.search.engine === 'custom' && s.search.customUrl.includes('%s') ? s.search.customUrl : SEARCH_ENGINES[s.search.engine]?.url ?? SEARCH_ENGINES.google.url
  return tpl.replace('%s', encodeURIComponent(query))
}

const TLD_LIKE = /^[^\s/]+\.[a-z]{2,}(:\d+)?(\/.*)?$/i
const HOST_PORT = /^(localhost|\d{1,3}(\.\d{1,3}){3}|\[[0-9a-f:]+\])(:\d+)?(\/.*)?$/i

/** The new tab's address that hands a query to Scripture Search. */
export const BIBLE_QUERY_HASH = '#bible='

/** "b john 3:16" → "john 3:16" when the Bible keyword is on (Settings › Bible); otherwise null. */
export function bibleKeyword(input: string, s: Settings): string | null {
  const m = /^b\s+(\S.*)$/is.exec(input.trim())
  return m && s.bible?.keyword ? m[1].trim().slice(0, 200) : null
}

/** Turn address bar input into a URL to load (a URL, an internal page, a search, or a Bible search). */
export function resolveInput(input: string, s: Settings): string {
  const text = input.trim()
  if (!text) return NEWTAB_URL
  const bible = bibleKeyword(text, s)
  if (bible !== null) return NEWTAB_URL + BIBLE_QUERY_HASH + encodeURIComponent(bible)
  if (/^vertex:\/\//i.test(text)) return text.toLowerCase().endsWith('/') || text.includes('?') || text.includes('#') ? text : text + '/'
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text) || /^(about|data|mailto|file):/i.test(text)) {
    try {
      return new URL(text).href
    } catch {
      return searchUrl(s, text)
    }
  }
  if (!/\s/.test(text) && (TLD_LIKE.test(text) || HOST_PORT.test(text))) {
    const proto = HOST_PORT.test(text) ? 'http://' : 'https://'
    try {
      return new URL(proto + text).href
    } catch {
      /* fall through */
    }
  }
  return searchUrl(s, text)
}

/** Text to show in the address bar when not focused. */
export function displayUrl(url: string): string {
  if (url === NEWTAB_URL || url === 'vertex://newtab') return ''
  try {
    const u = new URL(url)
    if (u.protocol === 'vertex:') return `vertex://${u.hostname}`
    if (u.protocol === 'http:' || u.protocol === 'https:') {
      const host = u.hostname.replace(/^www\./, '')
      const rest = (u.pathname === '/' ? '' : u.pathname) + u.search + u.hash
      return host + rest
    }
  } catch {
    /* ignore */
  }
  return url
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

export function faviconFallback(url: string): string {
  const h = hostOf(url)
  return h ? h[0].toUpperCase() : '•'
}
