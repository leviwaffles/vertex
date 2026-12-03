// Session hardening: permission handling, request filtering and navigation guards.
import { app, session, shell, webContents, type Session, type WebContents } from 'electron'
import { classifyUrl, hostOf } from '@shared/url'
import { siteOfHost } from '@shared/safety'
import { firefoxUserAgent, isGoogleSignIn, mobileUserAgent, MOBILE_FRAME } from '@shared/useragent'
import { sameExtension } from '@shared/extensions'
import type { PermissionKind } from '@shared/types'
import { settings } from './settings'
import { handleProtocol } from './protocol'

const hardened = new WeakSet<Session>()

type RequestFilter = (
  details: Electron.OnBeforeRequestListenerDetails,
  cb: (r: Electron.CallbackResponse) => void
) => void
let requestFilter: RequestFilter | null = null
/** The ad blocker plugs in here. */
export function setRequestFilter(fn: RequestFilter | null): void {
  requestFilter = fn
}

/** May the new tab use the microphone? (A Tuner widget the user allowed to; see widgets/permissions.ts.) */
let newTabMic: () => boolean = () => false
export function setNewTabMicGate(fn: () => boolean): void {
  newTabMic = fn
}

/** Dangerous-site check (threats.ts). Returns true to block; main-frame blocks also show a warning. */
type ThreatGate = (details: Electron.OnBeforeRequestListenerDetails) => boolean
let threatGate: ThreatGate | null = null
export function setThreatGate(fn: ThreatGate): void {
  threatGate = fn
}

/** Permissions a site can ask for (each prompts the user). Everything else is denied outright. */
const PROMPTABLE: Record<string, { kind: PermissionKind; label: string }> = {
  media: { kind: 'media', label: 'use your camera and/or microphone' },
  geolocation: { kind: 'geolocation', label: 'know your location' },
  notifications: { kind: 'notifications', label: 'show notifications' },
  'clipboard-read': { kind: 'clipboard-read', label: 'see text and images copied to your clipboard' },
  'display-capture': { kind: 'display-capture', label: 'see your screen' }
}
/** Harmless permissions granted without asking. */
const ALWAYS_ALLOW = new Set(['fullscreen', 'clipboard-sanitized-write', 'pointerLock', 'window-management', 'idle-detection-off'])
// openExternal (apps) is asked about by Vertex itself, see openExternalSafely.
// Notably absent (always denied): fileSystem, hid, serial, usb, midiSysex, keyboardLock,
// speaker-selection, storage-access, top-level-storage-access.

export type PermissionAsker = (wc: WebContents, host: string, kind: PermissionKind, label: string) => Promise<boolean>
let asker: PermissionAsker = async () => false
export function setPermissionAsker(fn: PermissionAsker): void {
  asker = fn
}

function originOf(wc: WebContents | null, requestingUrl?: string): string {
  return hostOf(requestingUrl || wc?.getURL() || '')
}

/**
 * Registrable domain ("site") from the Public Suffix List, used to tell first- from third-party.
 * Private suffixes count too, so alice.github.io and bob.github.io are different sites.
 */
export function siteOf(url: string): string {
  return siteOfHost(hostOf(url))
}

function isThirdParty(details: { url: string; webContentsId?: number; resourceType: string }): boolean {
  if (details.resourceType === 'mainFrame' || !details.webContentsId) return false
  const wc = webContents.fromId(details.webContentsId)
  const top = wc && !wc.isDestroyed() ? wc.getURL() : ''
  return !!top && /^https?:/.test(top) && siteOf(top) !== siteOf(details.url)
}

/** Is this frame (or one it sits in) an Embed widget's frame set to Mobile, on a new tab? */
function inMobileEmbed(frame: Electron.WebFrameMain | null | undefined): boolean {
  try {
    for (let f = frame, i = 0; f && i < 8; f = f.parent, i++) {
      if (f.name === MOBILE_FRAME && f.parent?.url.startsWith('vertex://newtab')) return true
    }
  } catch {
    /* the frame is gone */
  }
  return false
}

export function hardenSession(ses: Session): void {
  if (hardened.has(ses)) return
  hardened.add(ses)
  handleProtocol(ses)

  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    const url = details.requestingUrl || wc.getURL()
    // A page or frame launching an app (Roblox, Zoom, Steam…): Vertex asks and opens it itself.
    if (permission === 'openExternal') {
      const ext = (details as { externalURL?: string }).externalURL
      if (ext && /^https?:/i.test(url)) externalAsker?.(wc, ext, url)
      return callback(false)
    }
    const verdict = classifyUrl(url)
    if (verdict === 'internal') {
      // The new tab may use the microphone (audio only) when a widget holds Vertex's own microphone grant.
      const micOnly = permission === 'media' && (details as { mediaTypes?: string[] }).mediaTypes?.every((t) => t === 'audio') === true
      if (micOnly && url.startsWith('vertex://newtab') && newTabMic()) return callback(true)
      return callback(permission === 'clipboard-sanitized-write' || permission === 'fullscreen')
    }
    const secureOrigin = url.startsWith('https:') || url.startsWith('http://localhost')
    if (verdict !== 'web' || !secureOrigin) {
      // Insecure origins and anything non-web only get the harmless permissions.
      return callback(ALWAYS_ALLOW.has(permission) && verdict === 'web')
    }
    if (ALWAYS_ALLOW.has(permission)) return callback(true)
    const p = PROMPTABLE[permission]
    if (!p) return callback(false)
    const host = originOf(wc, url)
    const saved = settings.value.sites[host]?.permissions?.[p.kind]
    if (saved === 'allow') return callback(true)
    if (saved === 'deny') return callback(false)
    asker(wc, host, p.kind, p.label)
      .then(callback)
      .catch(() => callback(false))
  })

  ses.setPermissionCheckHandler((wc, permission, requestingOrigin) => {
    if (ALWAYS_ALLOW.has(permission)) return true
    if (permission === 'media' && requestingOrigin.startsWith('vertex://newtab')) return newTabMic()
    const p = PROMPTABLE[permission]
    if (!p) return false
    const host = hostOf(requestingOrigin) || originOf(wc)
    return settings.value.sites[host]?.permissions?.[p.kind] === 'allow'
  })

  // One onBeforeRequest listener per session (Electron allows only one): security checks first, then ad blocking.
  ses.webRequest.onBeforeRequest((details, cb) => {
    const u = details.url
    if (u.startsWith('file:') || u.startsWith('vertex:')) {
      const initiator = details.frame?.url ?? details.referrer ?? ''
      if (details.resourceType === 'mainFrame') return cb({})
      // A widget box loading in a frame of the new tab (the frame itself is still blank at this point).
      if (details.resourceType === 'subFrame' && /^vertex:\/\/widgetbox\/(\?|$)/.test(u)) return cb({ cancel: !details.frame?.parent?.url.startsWith('vertex://newtab') })
      // Web content may never pull in local files or Vertex internals as subresources.
      if (u.startsWith('vertex:')) return cb({ cancel: !initiator.startsWith('vertex:') })
      return cb({ cancel: !initiator.startsWith('file:') })
    }
    const web = u.startsWith('http:') || u.startsWith('https:') || u.startsWith('ws')
    if (web && threatGate?.(details)) return cb({ cancel: true })
    if (web && requestFilter) return requestFilter(details, cb)
    cb({})
  })

  ses.webRequest.onBeforeSendHeaders((details, cb) => {
    const p = settings.value.privacy
    const headers = details.requestHeaders
    if (p.doNotTrack) headers['DNT'] = '1'
    if (p.globalPrivacyControl) headers['Sec-GPC'] = '1'
    if (p.blockThirdPartyCookies && isThirdParty(details)) {
      delete headers['Cookie']
      delete headers['cookie']
    }
    // Embed widgets set to "Mobile": the page (and everything it loads) is asked for as a phone would.
    if (inMobileEmbed(details.frame)) {
      for (const k of Object.keys(headers)) if (/^(user-agent|sec-ch-ua-mobile|sec-ch-ua-platform)$/i.test(k)) delete headers[k]
      headers['User-Agent'] = mobileUserAgent(app.userAgentFallback)
      headers['Sec-CH-UA-Mobile'] = '?1'
      headers['Sec-CH-UA-Platform'] = '"Android"'
    }
    // Google's sign-in page only: present as Firefox without Chromium client hints (see useragent.ts).
    if (isGoogleSignIn(details.url)) {
      for (const k of Object.keys(headers)) if (/^(user-agent|sec-ch-ua.*)$/i.test(k)) delete headers[k]
      headers['User-Agent'] = firefoxUserAgent()
    }
    cb({ requestHeaders: headers })
  })

  ses.webRequest.onHeadersReceived((details, cb) => {
    if (!settings.value.privacy.blockThirdPartyCookies || !details.responseHeaders || !isThirdParty(details)) return cb({})
    const headers = { ...details.responseHeaders }
    for (const k of Object.keys(headers)) if (k.toLowerCase() === 'set-cookie') delete headers[k]
    cb({ responseHeaders: headers })
  })

  // Electron allows devices / USB / HID / serial selection only through these handlers: refuse all.
  ses.on('select-hid-device', (e, _d, cb) => {
    e.preventDefault()
    cb('')
  })
  ses.on('select-serial-port', (e, _p, _wc, cb) => {
    e.preventDefault()
    cb('')
  })
  ses.on('select-usb-device', (e, _d, cb) => {
    e.preventDefault()
    cb()
  })
  ses.setDevicePermissionHandler(() => false)
  ses.setUSBProtectedClassesHandler(() => [])
  ses.setSpellCheckerLanguages(settings.value.advanced.spellcheckLanguages)
}

export function hardenDefaultSessions(): void {
  hardenSession(session.defaultSession)
}

/**
 * Guard renderer-initiated navigation in a tab. Returns true if allowed.
 * Web pages may only go to http(s)/about:blank; internal pages may go anywhere a user could type.
 */
export function guardNavigation(from: string, to: string, isMainFrame: boolean, userInitiated: boolean): boolean {
  const target = classifyUrl(to)
  const source = classifyUrl(from || 'about:blank')
  if (target === 'blocked') return false
  if (target === 'internal') return source === 'internal' && isMainFrame
  if (target === 'file') return source === 'file' || (userInitiated && isMainFrame && source !== 'web')
  if (target === 'external') return false // handled by openExternalSafely after confirming
  // An extension's pages may navigate within that extension; web and Vertex pages can't send a tab there
  // (Vertex itself opens them with Tab.load, e.g. an extension's options page).
  if (target === 'extension') return source === 'extension' && sameExtension(from, to)
  if (source === 'extension' && target !== 'web') return false
  return true
}

/** Schemes that have been used to attack Windows; never opened from a page. */
const ABUSED_SCHEMES = /^(file|ms-msdt|search-ms|ms-officecmd|ms-word|ms-excel|ms-powerpoint|ms-cxh|ms-cxh-full|shell|vbscript|javascript):/i

/** What to ask before an app opens: the app's name (as Windows knows it), the site asking, the scheme. */
export interface AppAsk {
  url: string
  scheme: string
  app: string
  site: string
}
/** The answer: open it, and (from a normal window) stop asking for this site and scheme. */
export type AppAsker = (info: AppAsk) => Promise<{ open: boolean; always: boolean } | null>

const asking = new Set<string>()
/** The same launch often arrives twice (as a navigation and as Chromium's request): one answer covers both. */
const answered = new Map<string, number>()

/**
 * Open a link meant for another app (roblox-player:, zoommtg:, mailto:, ms-settings:…), like Chrome:
 * ask first, naming the app; "always allow" skips the question for that site and scheme next time.
 * A page that keeps trying while the question is open gets no second one.
 */
export async function openExternalSafely(url: string, ask: AppAsker, fromUrl = '', canRemember = true): Promise<void> {
  if (classifyUrl(url) !== 'external' || ABUSED_SCHEMES.test(url) || url.length > 8000) return
  const scheme = url.slice(0, url.indexOf(':')).toLowerCase()
  const site = /^https?:/i.test(fromUrl) ? hostOf(fromUrl) : ''
  let appName = ''
  try {
    appName = app.getApplicationNameForProtocol(url)
  } catch {
    /* unknown */
  }
  if (site && appName && settings.value.sites[site]?.apps?.includes(scheme)) return void shell.openExternal(url).catch(() => undefined)
  const key = `${site}|${scheme}`
  if (asking.has(key) || Date.now() - (answered.get(url) ?? 0) < 2000) return
  asking.add(key)
  try {
    const r = await ask({ url, scheme, app: appName.replace(/\.exe$/i, ''), site })
    if (!r?.open || !appName) return
    if (r.always && site && canRemember) {
      const cur = settings.value.sites[site] ?? {}
      settings.set('sites', { ...settings.value.sites, [site]: { ...cur, apps: [...new Set([...(cur.apps ?? []), scheme])].slice(0, 50) } })
    }
    await shell.openExternal(url).catch(() => undefined)
  } finally {
    asking.delete(key)
    answered.set(url, Date.now())
    if (answered.size > 50) answered.delete(answered.keys().next().value!)
  }
}

/** Who asks about app links that come through Chromium (pages and frames launching apps). */
let externalAsker: ((wc: WebContents, url: string, fromUrl: string) => void) | null = null
export function setExternalAsker(fn: (wc: WebContents, url: string, fromUrl: string) => void): void {
  externalAsker = fn
}

export function webPrefs(ses: Session, preload: string) {
  return {
    session: ses,
    preload,
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false,
    nodeIntegrationInSubFrames: false,
    nodeIntegrationInWorker: false,
    webSecurity: true,
    allowRunningInsecureContent: false,
    webviewTag: false,
    safeDialogs: true,
    spellcheck: true,
    navigateOnDragDrop: false,
    plugins: true, // Chromium's built-in PDF viewer (the only plugin Electron ships)
    enableWebSQL: false,
    experimentalFeatures: false
  } as const
}

/** Where links from windows Vertex doesn't manage itself (extension popups, stray windows) open. */
let openInTab: ((url: string) => void) | null = null
export function setOpenInTab(fn: (url: string) => void): void {
  openInTab = fn
}

app.on('web-contents-created', (_e, wc) => {
  wc.on('will-attach-webview', (ev) => ev.preventDefault())
  // Default for every new page: no raw new windows. Vertex's own windows, tabs and popups set their
  // own handler right after this (replacing it); anything else opens web links as normal tabs.
  wc.setWindowOpenHandler(({ url }) => {
    if (classifyUrl(url) === 'web' && openInTab) openInTab(url)
    return { action: 'deny' }
  })
})
