// Pure helpers for Chrome extensions (no Electron), so they can be unit-tested:
// match patterns, what an extension may access, and plain-English permission warnings.

export interface ExtManifest {
  manifest_version?: number
  name?: string
  version?: string
  permissions?: unknown[]
  host_permissions?: unknown[]
  optional_permissions?: unknown[]
  content_scripts?: { matches?: unknown[] }[]
}

const strings = (x: unknown): string[] => (Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string') : [])

/** Looks like a host/match pattern rather than an API permission name. */
export const isPattern = (p: string) => p === '<all_urls>' || p.includes('://')

/**
 * Everything an extension can use, as one sorted list: API permissions, host permissions and the
 * sites its content scripts run on. Used to show the install prompt and to spot updates that ask for more.
 */
export function grantedAccess(m: ExtManifest): string[] {
  const set = new Set<string>([...strings(m.permissions), ...strings(m.host_permissions)])
  for (const cs of Array.isArray(m.content_scripts) ? m.content_scripts : []) for (const p of strings(cs?.matches)) set.add(p)
  return [...set].sort()
}

/** Access in `next` that wasn't approved before (an update asking for more). */
export function newAccess(approved: string[], next: string[]): string[] {
  const ok = new Set(approved)
  return next.filter((p) => !ok.has(p))
}

/**
 * Chrome match pattern test (https://developer.chrome.com/docs/extensions/develop/concepts/match-patterns).
 * Only http(s) pages can ever match: Vertex's own vertex:// pages, files and other schemes never do.
 */
export function matchesPattern(pattern: string, url: string): boolean {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return false
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false
  if (pattern === '<all_urls>') return true
  const m = /^(\*|https?):\/\/(\*|\*\.[^/*]+|[^/*]+)(\/.*)$/.exec(pattern)
  if (!m) return false
  const [, scheme, host, path] = m
  if (scheme !== '*' && scheme + ':' !== u.protocol) return false
  const h = u.hostname.toLowerCase()
  if (host !== '*') {
    if (host.startsWith('*.')) {
      const base = host.slice(2).toLowerCase()
      if (h !== base && !h.endsWith('.' + base)) return false
    } else if (h !== host.toLowerCase()) return false
  }
  const re = new RegExp('^' + path.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$')
  return re.test(u.pathname + u.search)
}

/** Whether the extension was granted access to this page (host permissions or content-script sites). */
export function hasHostAccess(access: string[], url: string): boolean {
  return access.some((p) => isPattern(p) && matchesPattern(p, url))
}

/** API permissions Vertex never grants, with the reason shown in the install prompt. */
export const BLOCKED_PERMISSIONS: Record<string, string> = {
  nativeMessaging: 'Talk to programs installed on your computer (blocked in Vertex)',
  debugger: 'Debug and control pages (blocked in Vertex)'
}

const WARNINGS: Record<string, string> = {
  tabs: 'Read your browsing history (the addresses of your open tabs)',
  history: 'Read and change your browsing history',
  bookmarks: 'Read and change your bookmarks',
  cookies: 'Read and change cookies on the sites it can access',
  clipboardRead: 'Read things you copy',
  clipboardWrite: 'Change what’s on your clipboard',
  downloads: 'Manage your downloads',
  notifications: 'Show notifications',
  webRequest: 'Watch requests on the sites it can access',
  declarativeNetRequest: 'Block or change content on pages',
  declarativeNetRequestWithHostAccess: 'Block or change content on the sites it can access',
  scripting: 'Run code on the sites it can access',
  management: 'See and manage your other extensions',
  geolocation: 'Know your location',
  proxy: 'Change your proxy settings',
  privacy: 'Change privacy settings',
  topSites: 'Read your most visited sites',
  ...BLOCKED_PERMISSIONS
}

/** Plain-English list of what an extension can do, most serious first. */
export function describeAccess(access: string[]): { lines: string[]; allSites: boolean } {
  const hosts = access.filter(isPattern)
  const allSites = hosts.some((p) => p === '<all_urls>' || /^(\*|https?):\/\/\*\//.test(p))
  const lines: string[] = []
  if (allSites) lines.push('Read and change everything on every website you visit')
  else if (hosts.length) {
    const names = [...new Set(hosts.map((p) => /^[^:]+:\/\/([^/]+)/.exec(p)?.[1] ?? p))]
    lines.push(`Read and change your data on ${names.slice(0, 4).join(', ')}${names.length > 4 ? ` and ${names.length - 4} more sites` : ''}`)
  }
  for (const p of access) if (!isPattern(p) && WARNINGS[p]) lines.push(WARNINGS[p])
  return { lines, allSites }
}

/** Chrome Web Store extension ids are 32 letters a–p. */
export const isExtensionId = (id: unknown): id is string => typeof id === 'string' && /^[a-p]{32}$/.test(id)

/**
 * The extension id of a chrome-extension:// URL, or null. (Don't use URL.origin for these: for
 * non-web schemes it is the string "null", so every extension would look like the same origin.)
 */
export function extensionIdOf(url: string | undefined): string | null {
  const m = /^chrome-extension:\/\/([a-p]{32})(?:[/?#]|$)/.exec(url ?? '')
  return m ? m[1] : null
}

/** Both URLs are pages of the same extension. */
export const sameExtension = (a: string, b: string) => {
  const x = extensionIdOf(a)
  return !!x && x === extensionIdOf(b)
}

export interface ExtCommand {
  name: string
  description: string
  /** The extension's suggested shortcut for Windows, normalized ("" if none). */
  suggested: string
}

/** Commands an extension declares (manifest "commands"), e.g. Dark Reader's "Toggle current site". */
export function extensionCommands(manifest: unknown): ExtCommand[] {
  const cmds = (manifest as { commands?: unknown })?.commands
  if (!cmds || typeof cmds !== 'object') return []
  const out: ExtCommand[] = []
  for (const [name, d] of Object.entries(cmds as Record<string, unknown>)) {
    if (!/^[\w.-]{1,64}$/.test(name)) continue
    const det = (d && typeof d === 'object' ? d : {}) as { description?: unknown; suggested_key?: unknown }
    const keys = (det.suggested_key && typeof det.suggested_key === 'object' ? det.suggested_key : {}) as Record<string, unknown>
    const raw = typeof keys.windows === 'string' ? keys.windows : typeof keys.default === 'string' ? keys.default : ''
    const isAction = name === '_execute_action' || name === '_execute_browser_action'
    const description = typeof det.description === 'string' && det.description && !det.description.startsWith('__MSG_') ? det.description : isAction ? 'Open the extension' : name
    out.push({ name, description: description.slice(0, 120), suggested: normalizeExtShortcut(raw) })
  }
  return out
}

/** Chrome writes shortcuts like "Alt+Shift+D" or "Ctrl+Shift+Comma"; turn them into Vertex's form. */
export function normalizeExtShortcut(s: string): string {
  if (!s || typeof s !== 'string' || s.length > 40) return ''
  const named: Record<string, string> = { comma: ',', period: '.', space: 'Space', home: 'Home', end: 'End', pageup: 'PageUp', pagedown: 'PageDown', insert: 'Insert', delete: 'Delete', up: 'Up', down: 'Down', left: 'Left', right: 'Right' }
  const parts = s.split('+').map((p) => p.trim()).filter(Boolean)
  const key = parts.pop() ?? ''
  if (!key) return ''
  const mods = new Set(parts.map((p) => p.toLowerCase()))
  if (!mods.size) return '' // Chrome requires Ctrl or Alt; a bare key would hijack typing
  const out: string[] = []
  if (mods.has('ctrl') || mods.has('command') || mods.has('macctrl')) out.push('Ctrl')
  if (mods.has('alt')) out.push('Alt')
  if (mods.has('shift')) out.push('Shift')
  const k = named[key.toLowerCase()] ?? (key.length === 1 ? key.toUpperCase() : key[0].toUpperCase() + key.slice(1))
  out.push(k)
  return out.join('+')
}
