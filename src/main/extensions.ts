// Chrome extensions, from the Chrome Web Store only. Built on electron-chrome-extensions (chrome.* APIs,
// toolbar actions, popups) and electron-chrome-web-store (installs and updates from Google).
//
// Vertex's rules on top of those libraries:
//  - Extensions run only in the main browser session: never in private windows (their sessions have
//    no extension support) and never in isolated workspaces (they're isolated on purpose).
//  - Installs come only from https://chromewebstore.google.com (exact origin) after a Vertex prompt
//    listing what the extension can access; Manifest V3 only; no unpacked/sideloaded extensions.
//  - What you approved is recorded. An extension that isn't in that record (dropped into the folder by
//    something else), or an update that asks for more access, is not loaded until you approve it.
//  - Every extension API call goes through `policy()` below: the caller must really be that
//    extension, native messaging is blocked, cookies and CSS injection need matching permissions,
//    tab addresses/titles are hidden without the "tabs" or host permission, and extensions can't
//    open vertex://, file:// or other non-web pages.
//  - Extensions can never touch Vertex's own pages (vertex://), the browser UI or the AI panel:
//    Chrome match patterns don't cover the vertex: scheme, and the policy refuses those tabs.
import { app, ipcMain, screen, session as electronSession, webContents as allWebContents, type BaseWindow, type WebContents } from 'electron'
import { onScreenOf, insideArea, type Rect } from './screens'
import fs from 'node:fs'
import path from 'node:path'
import { ElectronChromeExtensions } from 'electron-chrome-extensions'
import { installChromeWebStore, loadAllExtensions, uninstallExtension } from 'electron-chrome-web-store'
import { BLOCKED_PERMISSIONS, describeAccess, extensionCommands, extensionIdOf, grantedAccess, hasHostAccess, isExtensionId, newAccess, type ExtManifest } from '@shared/extensions'
import { normalizeShortcut } from '@shared/shortcuts'
import { ACTIONS } from '@shared/defaults'
import type { ExtensionInfo } from '@shared/types'
import type { MenuItem } from '@shared/ipc'
import { NEWTAB_URL } from '@shared/url'
import { JsonStore, dataPath } from './store'
import { handle, broadcast } from './ipc'
import { settings } from './settings'
import { hooks } from './hooks'
import { openInternal } from './actions'
import { offscreen } from './testmode'
import { setOpenInTab } from './security'
import { BrowserWin } from './window'
import type { Tab } from './tab'

const STORE_ORIGIN = 'https://chromewebstore.google.com'
export const WEB_STORE_URL = 'https://chromewebstore.google.com/category/extensions'
const extensionsDir = () => dataPath('Extensions')
/** Development builds only: a local extension folder to load as if installed (used by tests). */
const testDir = !app.isPackaged ? process.env.VERTEX_TEST_EXTENSION : undefined
let testId = ''
const samePath = (a: string, b: string) => {
  const real = (p: string) => {
    try {
      return fs.realpathSync.native(p).toLowerCase()
    } catch {
      return path.resolve(p).toLowerCase()
    }
  }
  return real(a) === real(b)
}

interface Approval {
  name: string
  version: string
  access: string[] // what you approved (grantedAccess of the manifest you saw)
  enabled: boolean
  installedAt: number
  /** An update or a stray folder asks for access you haven't approved; not loaded until you do. */
  pending?: { version: string; access: string[] }
  /** Your own keyboard shortcuts for its commands ("" turns one off); otherwise its suggested ones. */
  shortcuts?: Record<string, string>
}
let approvals: JsonStore<Record<string, Approval>>
let ext: ElectronChromeExtensions | null = null
const ses = () => electronSession.defaultSession

// ---------- approvals ----------
function changed(): void {
  approvals.save()
  broadcast('extensions', listExtensions())
}

/** Decide whether a just-loaded extension may stay loaded. */
function vet(e: Electron.Extension): void {
  const id = e.id
  const m = e.manifest as ExtManifest
  const access = grantedAccess(m)
  const unload = (): void => void setImmediate(() => ses().extensions.removeExtension(id))
  if ((m.manifest_version ?? 2) < 3) return unload()
  if (testDir && samePath(e.path, testDir)) testId = id
  if (testDir && samePath(e.path, testDir) && !approvals.data[id])
    approvals.data[id] = { name: String(m.name ?? id), version: String(m.version ?? ''), access, enabled: true, installedAt: Date.now() }
  const a = approvals.data[id]
  if (!a) {
    // Not installed through Vertex's prompt (copied into the folder by something else): hold it.
    approvals.data[id] = { name: String(m.name ?? id).slice(0, 100), version: String(m.version ?? ''), access: [], enabled: false, installedAt: Date.now(), pending: { version: String(m.version ?? ''), access } }
    changed()
    return unload()
  }
  const more = newAccess(a.access, access)
  if (more.length) {
    a.pending = { version: String(m.version ?? ''), access }
    changed()
    return unload()
  }
  if (!a.enabled || !settings.value.extensions.enabled) return unload()
  if (a.version !== m.version) {
    a.version = String(m.version ?? '')
    changed()
  }
}

// ---------- policy in front of every extension API call ----------
type Router = {
  onExtensionMessage: (event: RouterEvent, extensionId: string | undefined, handler: string, ...args: unknown[]) => Promise<unknown>
  sendEvent: (target: string | undefined, name: string, ...args: unknown[]) => void
  listeners: Map<string, { extensionId: string }[]>
}
type RouterEvent = { type: 'frame' | 'service-worker'; sender?: WebContents; senderFrame?: Electron.WebFrameMain | null; serviceWorker?: { scope: string } }

const originOf = (u: string | undefined) => {
  try {
    return u ? new URL(u).origin : ''
  } catch {
    return ''
  }
}

function accessOf(id: string | undefined): string[] {
  const e = id ? ses().extensions.getExtension(id) : null
  return e ? grantedAccess(e.manifest as ExtManifest) : []
}

const webUrl = (u: unknown) => typeof u === 'string' && /^https?:\/\//i.test(u)

/** Hide a tab's address and title from extensions without the "tabs" or a matching host permission. */
function redactTabs(x: unknown, access: string[]): unknown {
  if (Array.isArray(x)) return x.map((t) => redactTabs(t, access))
  if (!x || typeof x !== 'object') return x
  const o = { ...(x as Record<string, unknown>) }
  if (Array.isArray(o.tabs)) o.tabs = redactTabs(o.tabs, access)
  if ('url' in o || 'title' in o) {
    const url = String(o.url ?? o.pendingUrl ?? '')
    if (!access.includes('tabs') && !hasHostAccess(access, url)) {
      delete o.url
      delete o.pendingUrl
      delete o.title
      delete o.favIconUrl
    }
  }
  return o
}

/**
 * What an extension may receive in an event. The library broadcasts events to every listening extension
 * with no permission check, which would hand cookie values (cookies.onChanged) and every tab's address
 * and title (tabs., windows., webNavigation.) to extensions that never asked for them.
 */
function eventFor(id: string, name: string, args: unknown[]): unknown[] | null {
  const access = accessOf(id)
  if (name === 'cookies.onChanged') {
    const domain = String((args[0] as { cookie?: { domain?: string } })?.cookie?.domain ?? '').replace(/^\./, '')
    if (!access.includes('cookies') || !domain || !hasHostAccess(access, `https://${domain}/`)) return null
    return args
  }
  if (/^(tabs|windows|webNavigation)\./.test(name)) return args.map((a) => redactTabs(a, access))
  // Events from a click or shortcut on the extension itself: activeTab grants that tab, like Chrome.
  if (/^(browserAction\.onClicked|contextMenus\.onClicked|commands\.onCommand)$/.test(name))
    return access.includes('activeTab') ? args : args.map((a) => redactTabs(a, access))
  return args
}

function guardRouter(instance: ElectronChromeExtensions): void {
  const router = (instance as unknown as { ctx: { router: Router } }).ctx.router
  const send = router.sendEvent.bind(router)
  router.sendEvent = (target, name, ...args) => {
    const ids = target ? [target] : [...new Set((router.listeners.get(name) ?? []).map((l) => l.extensionId))]
    for (const id of ids) {
      const safe = eventFor(id, name, args)
      if (safe) send(id, name, ...safe)
    }
  }
  const original = router.onExtensionMessage.bind(router)
  router.onExtensionMessage = async (event, extensionId, name, ...args) => {
    // 1. Who's calling? Extensions must be who they say; the only other caller is Vertex's toolbar.
    if (extensionId !== undefined) {
      const from = event.type === 'service-worker' ? extensionIdOf(event.serviceWorker?.scope) : extensionIdOf(event.senderFrame?.url)
      if (!isExtensionId(extensionId) || from !== extensionId) throw new Error('Vertex: extension identity mismatch')
    } else {
      const url = event.senderFrame?.url ?? ''
      if (!url.startsWith('vertex://chrome/') || !name.startsWith('browserAction.')) throw new Error('Vertex: not allowed')
      const w = event.sender ? BrowserWin.fromWebContents(event.sender) : undefined
      if (!w || w.isPrivate) throw new Error('Vertex: extensions are off in private windows')
    }
    const access = accessOf(extensionId)
    const tabUrl = (tabId: unknown) => (typeof tabId === 'number' ? allWebContents.fromId(tabId)?.getURL() ?? '' : '')

    // 2. What may it do?
    if (/^runtime\.(connectNative|sendNativeMessage|disconnectNative)$/.test(name)) throw new Error(BLOCKED_PERMISSIONS.nativeMessaging)
    if (name.startsWith('cookies.') && name !== 'cookies.getAllCookieStores') {
      const details = (args[0] ?? {}) as { url?: string }
      if (!access.includes('cookies') || !webUrl(details.url) || !hasHostAccess(access, details.url!)) throw new Error('Vertex: no cookie access for that site')
    }
    if (name === 'tabs.insertCSS') {
      const url = tabUrl(args[0])
      if (!webUrl(url) || !hasHostAccess(access, url)) throw new Error('Vertex: no access to that page')
    }
    if (name === 'tabs.create' || name === 'tabs.update' || name === 'windows.create') {
      const d = (name === 'tabs.update' ? args[1] : args[0]) as { url?: string | string[] } | undefined
      const urls = d?.url === undefined ? [] : Array.isArray(d.url) ? d.url : [d.url]
      const ok = (u: string) => webUrl(u) || u === 'about:blank' || u.startsWith(`chrome-extension://${extensionId}/`) || (!/^[a-z][a-z0-9+.-]*:/i.test(u) && !!extensionId)
      if (!urls.every((u) => typeof u === 'string' && ok(u))) throw new Error('Vertex: extensions can only open web pages')
      if (name === 'tabs.update' && !webUrl(tabUrl(args[0])) && args[0] !== undefined) throw new Error('Vertex: no access to that page')
    }
    const result = await original(event, extensionId, name, ...args)
    // 3. What may it see?
    if (/^(tabs|windows)\./.test(name)) return redactTabs(result, access)
    return result
  }
}

// ---------- tabs ----------
/** Open a URL as a tab in a normal (non-private) Vertex window. */
function openInTab(url: string): void {
  const last = BrowserWin.lastFocused
  const w = last && !last.isPrivate ? last : [...BrowserWin.all].find((x) => !x.isPrivate)
  if (w) w.newTab(url)
  else new BrowserWin({ url })
}

function findTab(wc: WebContents): { win: BrowserWin; tab: Tab } | null {
  for (const w of BrowserWin.all) {
    const tab = w.tabs.find((t) => t.wc === wc)
    if (tab) return { win: w, tab }
  }
  return null
}

function track(tab: Tab): void {
  const wc = tab.wc
  if (!ext || !wc || wc.session !== ses()) return
  const found = BrowserWin.findTab(tab.id)
  if (!found || found.win.isPrivate) return
  ext.addTab(wc, found.win.win)
  // A tab that moved to another window: keep the library's window record in step.
  ;(ext as unknown as { ctx: { store: { tabToWindow: WeakMap<WebContents, Electron.BaseWindow> } } }).ctx.store.tabToWindow.set(wc, found.win.win)
}

/** Every screen's work area (the desktop without the taskbar). */
const displayRects = (): Rect[] => screen.getAllDisplays().map((d) => d.workArea)

/** A popup stays inside the work area of its browser window's screen. */
function keepPopupOnScreen(bw: Electron.BrowserWindow, parent: BaseWindow): void {
  if (bw.isDestroyed()) return
  const area = screen.getDisplayMatching(parent.getBounds()).workArea
  const b = bw.getBounds()
  const want = insideArea(b, area)
  if (want.x === b.x && want.y === b.y && screen.getDisplayMatching(b).id === screen.getDisplayMatching(parent.getBounds()).id) return
  // Twice: when it crosses to a screen with other scaling, Windows changes its size on the first move.
  bw.setBounds(want)
  bw.setBounds(want)
}

function windowFor(id: number | undefined): BrowserWin | null {
  for (const w of BrowserWin.all) if (!w.isPrivate && w.win.id === id) return w
  const last = BrowserWin.lastFocused
  return last && !last.isPrivate ? last : [...BrowserWin.all].find((w) => !w.isPrivate) ?? null
}

// ---------- install prompt ----------
async function beforeInstall(d: { id: string; localizedName: string; manifest: ExtManifest; icon: Electron.NativeImage; frame: Electron.WebFrameMain; browserWindow?: Electron.BrowserWindow }): Promise<{ action: 'allow' | 'deny' }> {
  // Only the real Chrome Web Store may ask (the library would also accept look-alike domains).
  if (originOf(d.frame?.url) !== STORE_ORIGIN || !isExtensionId(d.id)) return { action: 'deny' }
  if (!settings.value.extensions.enabled) return { action: 'deny' }
  const win = (d.browserWindow && BrowserWin.all.size ? [...BrowserWin.all].find((w) => w.win === d.browserWindow) : null) ?? BrowserWin.lastFocused
  if (!win || win.isPrivate) return { action: 'deny' }
  const access = grantedAccess(d.manifest)
  const { lines } = describeAccess(access)
  const name = String(d.localizedName || d.manifest.name || d.id).slice(0, 80)
  const yes = await win.ask({
    kind: 'confirm',
    payload: {
      title: `Add “${name}” to Vertex?`,
      message: (lines.length ? `It will be able to:\n• ${lines.join('\n• ')}` : 'It doesn’t ask for access to your data or websites.') + '\n\nOnly add extensions you trust. You can turn it off or remove it in Settings → Extensions.',
      confirm: 'Add extension',
      cancel: 'Cancel'
    }
  })
  if (yes !== true) return { action: 'deny' }
  approvals.data[d.id] = { name, version: String(d.manifest.version ?? ''), access, enabled: true, installedAt: Date.now() }
  changed()
  return { action: 'allow' }
}

// ---------- management ----------
// ---------- keyboard shortcuts (chrome.commands) ----------
// The library reads an extension's commands but never binds keys. Vertex does: each command gets
// your shortcut or the extension's suggested one; Vertex's own shortcuts always win (as in Chrome),
// and a press sends the extension the same commands.onCommand event Chrome would.
type Binding = { id: string; name: string }
let bindings = new Map<string, Binding>()

/** The Vertex action already using a shortcut, if any. */
function vertexActionFor(key: string): string | undefined {
  const map = settings.value.shortcuts
  const id = Object.keys(map).find((a) => map[a] && normalizeShortcut(map[a]) === key)
  return id ? ACTIONS.find((a) => a.id === id)?.label ?? id : undefined
}

function commandsOf(id: string, e: Electron.Extension | undefined): NonNullable<ExtensionInfo['commands']> {
  if (!e) return []
  const own = approvals.data[id]?.shortcuts ?? {}
  return extensionCommands(e.manifest).map((c) => {
    const shortcut = c.name in own ? own[c.name] : c.suggested
    const taken = shortcut ? vertexActionFor(shortcut) : undefined
    const other = !taken && shortcut ? bindings.get(shortcut) : undefined
    return {
      name: c.name,
      description: c.description,
      shortcut,
      conflict: taken ? `Used by Vertex: ${taken}` : other && other.id !== id ? 'Used by another extension' : undefined
    }
  })
}

function rebuildBindings(): void {
  const next = new Map<string, Binding>()
  if (settings.value.extensions.enabled)
    for (const e of ses().extensions.getAllExtensions()) {
      const own = approvals.data[e.id]?.shortcuts ?? {}
      for (const c of extensionCommands(e.manifest)) {
        const key = c.name in own ? own[c.name] : c.suggested
        if (key && !vertexActionFor(key) && !next.has(key)) next.set(key, { id: e.id, name: c.name })
      }
    }
  bindings = next
}

/** A key press Vertex didn't use: run an extension command bound to it. True if one ran. */
function runShortcut(win: BrowserWin, key: string): boolean {
  const b = bindings.get(key)
  if (!b || !ext || win.isPrivate) return false
  const wc = win.active?.wc
  if (!wc || wc.session !== ses()) return false
  const inner = ext as unknown as {
    api: { browserAction: { activateClick(d: unknown): void } }
    ctx: { router: { sendEvent(id: string, name: string, ...args: unknown[]): void }; store: { tabDetailsCache: Map<number, unknown> } }
  }
  if (b.name === '_execute_action' || b.name === '_execute_browser_action') {
    // Open its popup under its toolbar button (or the top-right corner if the button isn't shown).
    void win.win.webContents
      .executeJavaScript(`(() => { const el = document.querySelector('browser-action-list')?.shadowRoot?.getElementById(${JSON.stringify(b.id)}); const r = el?.getBoundingClientRect(); return r ? { x: r.left, y: r.top, width: r.width, height: r.height } : null })()`)
      .catch(() => null)
      .then((rect) => {
        const [w] = win.win.getContentSize()
        try {
          inner.api.browserAction.activateClick({ eventType: 'click', extensionId: b.id, tabId: wc.id, anchorRect: rect ?? { x: w - 120, y: 40, width: 30, height: 30 }, alignment: 'bottom left' })
        } catch {
          /* the extension has no popup */
        }
      })
    return true
  }
  // Tab details are filtered per extension in the router (eventFor), like every other event.
  const details = inner.ctx.store.tabDetailsCache.get(wc.id) ?? { id: wc.id }
  inner.ctx.router.sendEvent(b.id, 'commands.onCommand', b.name, details)
  return true
}

async function setShortcut(id: string, name: string, raw: string): Promise<void> {
  const a = approvals.data[id]
  const e = ses().extensions.getExtension(id)
  if (!a || !e || !extensionCommands(e.manifest).some((c) => c.name === name)) return
  const key = raw === '' ? '' : normalizeShortcut(raw)
  if (key && (!/^(Ctrl|Alt)\+/.test(key) || key.length > 40)) throw new Error('Extension shortcuts need Ctrl or Alt.')
  a.shortcuts = { ...(a.shortcuts ?? {}), [name]: key }
  rebuildBindings()
  changed()
}

export function listExtensions(): ExtensionInfo[] {
  const loaded = new Map(ses().extensions.getAllExtensions().map((e) => [e.id, e]))
  return Object.entries(approvals?.data ?? {})
    .map(([id, a]) => {
      const e = loaded.get(id)
      const m = (e?.manifest ?? {}) as ExtManifest & { description?: string; options_page?: string; options_ui?: { page?: string } }
      const access = a.pending?.access ?? a.access
      return {
        id,
        name: a.name,
        version: e?.version ?? a.version,
        description: typeof m.description === 'string' && !m.description.startsWith('__MSG_') ? m.description.slice(0, 200) : '',
        enabled: a.enabled && !a.pending,
        loaded: !!e,
        access: describeAccess(access).lines,
        pending: a.pending ? describeAccess(newAccess(a.access, a.pending.access)).lines : undefined,
        hasOptions: !!(m.options_page || m.options_ui?.page),
        commands: commandsOf(id, e)
      }
    })
    .sort((x, y) => x.name.localeCompare(y.name))
}

async function loadById(id: string): Promise<boolean> {
  if (ses().extensions.getExtension(id)) return true
  const root = path.join(extensionsDir(), id)
  if (!fs.existsSync(root)) {
    // Development test hook: the test extension lives outside the Extensions folder.
    if (testDir && testId === id) return !!(await ses().extensions.loadExtension(testDir).catch(() => null))
    return false
  }
  // Web Store installs live in <Extensions>/<id>/<version>; load the newest.
  const versions = fs.readdirSync(root).filter((d) => fs.existsSync(path.join(root, d, 'manifest.json'))).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
  if (!versions[0]) return false
  await ses().extensions.loadExtension(path.join(root, versions[0]))
  return true
}

async function setEnabled(id: string, on: boolean): Promise<void> {
  const a = approvals.data[id]
  if (!a || a.pending) return
  a.enabled = on
  changed()
  if (on && settings.value.extensions.enabled) await loadById(id).catch(() => false)
  else if (ses().extensions.getExtension(id)) ses().extensions.removeExtension(id)
  broadcast('extensions', listExtensions())
}

async function approvePending(id: string): Promise<void> {
  const a = approvals.data[id]
  if (!a?.pending) return
  a.access = a.pending.access
  a.version = a.pending.version
  a.pending = undefined
  a.enabled = true
  changed()
  if (settings.value.extensions.enabled) await loadById(id).catch(() => false)
  broadcast('extensions', listExtensions())
}

async function remove(id: string): Promise<void> {
  if (!approvals.data[id]) return
  try {
    await uninstallExtension(id, { session: ses(), extensionsPath: extensionsDir() })
  } catch {
    if (ses().extensions.getExtension(id)) ses().extensions.removeExtension(id)
  }
  fs.rmSync(path.join(extensionsDir(), id), { recursive: true, force: true })
  delete approvals.data[id]
  changed()
}

function openOptions(win: BrowserWin, id: string): void {
  const e = ses().extensions.getExtension(id)
  const m = (e?.manifest ?? {}) as { options_page?: string; options_ui?: { page?: string } }
  const page = m.options_ui?.page ?? m.options_page
  if (e && page) win.newTab(`chrome-extension://${id}/${page.replace(/^\//, '')}`)
}

/** Items for the toolbar's extensions menu. */
export function extensionsMenu(): MenuItem[] {
  const list = listExtensions()
  const items: MenuItem[] = list.map((e) => ({ id: `ext.toggle:${e.id}`, label: e.pending ? `${e.name} (needs review)` : e.name, checked: e.enabled, disabled: !!e.pending }))
  if (items.length) items.push({ id: 'sep1', label: '', separator: true })
  items.push({ id: 'ext.store', label: 'Get extensions (Chrome Web Store)' }, { id: 'ext.manage', label: 'Manage extensions…' })
  return items
}

export function runExtensionsMenu(win: BrowserWin, id: string): void {
  if (id === 'ext.store') win.newTab(WEB_STORE_URL)
  else if (id === 'ext.manage') openInternal(win, 'settings', 'extensions')
  else if (id.startsWith('ext.toggle:')) {
    const extId = id.slice(11)
    if (isExtensionId(extId)) void setEnabled(extId, !approvals.data[extId]?.enabled)
  }
}

/** Context-menu entries added by extensions (chrome.contextMenus) for a web page. */
export function extensionContextItems(wc: WebContents, params: Electron.ContextMenuParams): Electron.MenuItem[] {
  if (!ext || wc.session !== ses() || !/^https?:/.test(wc.getURL())) return []
  try {
    return ext.getContextMenuItems(wc, params)
  } catch {
    return []
  }
}

// ---------- startup ----------
export async function initExtensions(): Promise<void> {
  approvals = new JsonStore(dataPath('extensions.json'), (raw) => {
    const out: Record<string, Approval> = {}
    if (raw && typeof raw === 'object' && !Array.isArray(raw))
      for (const [id, a] of Object.entries(raw as Record<string, Approval>)) if (isExtensionId(id) && a && Array.isArray(a.access)) out[id] = a
    return out
  })
  const s = ses()
  s.extensions.on('extension-loaded', (_e, e) => {
    vet(e)
    setImmediate(rebuildBindings)
  })
  s.extensions.on('extension-unloaded', () => setImmediate(rebuildBindings))
  hooks.onExtensionShortcut = runShortcut

  ext = new ElectronChromeExtensions({
    session: s,
    async createTab(details) {
      const win = windowFor(details.windowId)
      if (!win) throw new Error('No window')
      const tab = win.newTab(details.url && webUrl(details.url) ? details.url : details.url ?? NEWTAB_URL, { background: details.active === false })
      return [tab.wc!, win.win]
    },
    selectTab(wc) {
      const f = findTab(wc)
      if (f) f.win.activate(f.tab.id)
    },
    removeTab(wc) {
      if (wc.isDestroyed()) return // the tab is already gone (closed or asleep)
      const f = findTab(wc)
      if (f) f.win.closeTab(f.tab)
    },
    async createWindow(details) {
      const url = Array.isArray(details.url) ? details.url[0] : details.url
      // On the screen of the window the extension is working in (an exact spot if it asks for one).
      const from = windowFor(undefined)
      const asked = { x: details.left, y: details.top, width: details.width, height: details.height }
      const bounds = from ? onScreenOf(displayRects(), from.win.getBounds(), asked) : undefined
      const w = new BrowserWin({ url: url && webUrl(url) ? url : NEWTAB_URL, bounds })
      return w.win
    },
    removeWindow(win) {
      const w = [...BrowserWin.all].find((x) => x.win === win)
      if (w && !w.isPrivate) w.win.close()
    },
    async requestPermissions(extension, perms) {
      // chrome.permissions.request: ask, like the install prompt.
      const asked = [...(perms.permissions ?? []), ...(perms.origins ?? [])]
      const win = BrowserWin.lastFocused
      const a = approvals.data[extension.id]
      if (!win || win.isPrivate || !a || asked.some((p) => p in BLOCKED_PERMISSIONS)) return false
      const { lines } = describeAccess(asked)
      const yes = await win.ask({
        kind: 'confirm',
        payload: { title: `“${a.name}” wants more access`, message: `It asks to:\n• ${(lines.length ? lines : asked).join('\n• ')}`, confirm: 'Allow', cancel: 'Deny' }
      })
      if (yes !== true) return false
      a.access = [...new Set([...a.access, ...asked])].sort()
      changed()
      return true
    }
  })
  guardRouter(ext)
  ElectronChromeExtensions.handleCRXProtocol(s)
  setOpenInTab(openInTab)

  // Toolbar popups: the library shows a popup once Chromium reports the page's preferred size, but
  // under Electron 45 that event doesn't arrive for the (still hidden) popup window, so it stayed
  // invisible. If it's still hidden shortly after loading, measure the page and show it ourselves.
  type Popup = { extensionId: string; hidden: boolean; parent?: BaseWindow; on(e: 'moved', f: () => void): void; isDestroyed(): boolean; whenReady(): Promise<void>; setSize(s: { width: number; height: number }): void; updatePosition(): void; show(): void; browserWindow?: Electron.BrowserWindow }
  ext.on('browser-action-popup-created', (popup: Popup) => {
    // Windows would first put the (hidden) popup on the main monitor, and moving it to another monitor
    // with different scaling can leave it the wrong size or on the wrong screen: start it on the browser
    // window's screen, and keep it inside that screen once it's placed under its button.
    const bw = popup.browserWindow
    if (bw && popup.parent && !offscreen) {
      const pb = popup.parent.getBounds()
      bw.setPosition(pb.x + 40, pb.y + 40)
      popup.on('moved', () => keepPopupOnScreen(bw, popup.parent!))
    }
    if (offscreen) popup.show = () => ((popup.hidden = false), popup.browserWindow?.showInactive())
    // A popup stays on its own extension's pages; web links open as normal Vertex tabs.
    const pwc = popup.browserWindow?.webContents
    if (pwc) {
      const own = (u: string) => extensionIdOf(u) === popup.extensionId
      pwc.on('will-navigate', (e) => {
        if (own(e.url)) return
        e.preventDefault()
        if (webUrl(e.url)) openInTab(e.url)
      })
      pwc.setWindowOpenHandler(({ url }) => {
        if (webUrl(url) || own(url)) openInTab(url)
        return { action: 'deny' }
      })
    }
    void popup.whenReady().then(async () => {
      await new Promise((r) => setTimeout(r, 200))
      const wc = popup.browserWindow?.webContents
      if (popup.isDestroyed() || !popup.hidden || !wc || wc.isDestroyed()) return
      const size = (await wc
        .executeJavaScript('(() => { const d = document.documentElement, b = document.body, r = b ? b.getBoundingClientRect() : { width: 0, height: 0 }; return { width: Math.ceil(Math.max(r.width, d.scrollWidth, b ? b.scrollWidth : 0)), height: Math.ceil(Math.max(r.height, d.scrollHeight, b ? b.scrollHeight : 0)) } })()')
        .catch(() => null)) as { width: number; height: number } | null
      if (popup.isDestroyed() || !popup.hidden) return
      popup.setSize(size && size.width > 0 ? size : { width: 320, height: 400 })
      popup.updatePosition()
      popup.show()
    })
  })

  hooks.onTabView = (tab) => track(tab)
  hooks.onTabActivated = (tab) => {
    const wc = tab.wc
    if (ext && wc && wc.session === ses() && !wc.isDestroyed()) {
      track(tab)
      ext.selectTab(wc)
    }
  }
  for (const w of BrowserWin.all) for (const t of w.tabs) track(t)

  settings.onChange((now, prev) => {
    if (now.shortcuts !== prev.shortcuts) rebuildBindings()
    if (now.extensions.enabled === prev.extensions.enabled) return
    if (!now.extensions.enabled) for (const e of s.extensions.getAllExtensions()) s.extensions.removeExtension(e.id)
    else void loadAllExtensions(s, extensionsDir(), { allowUnpacked: false })
    setTimeout(() => broadcast('extensions', listExtensions()), 500)
  })

  // Installs from the Web Store (with our prompt), loads installed extensions, checks for updates.
  // The library exposes more than "install" to the store page (list every extension, uninstall without
  // asking) and accepts any origin that merely *starts with* the store's, so look-alike domains pass.
  // While it registers those handlers, put Vertex's check in front of each one.
  const realHandle = ipcMain.handle.bind(ipcMain)
  ipcMain.handle = (channel: string, fn: (event: Electron.IpcMainInvokeEvent, ...args: unknown[]) => unknown) =>
    realHandle(channel, async (event, ...args) => {
      if (event.senderFrame?.origin !== STORE_ORIGIN || !settings.value.extensions.enabled) return undefined
      const w = BrowserWin.fromWebContents(event.sender)
      if (!w || w.isPrivate) return undefined
      if (channel === 'chrome.management.getAll') {
        // Only what the store needs to show "Remove from Vertex": ids and versions, nothing else.
        return ((await fn(event, ...args)) as { id: string; version: string; enabled: boolean }[] | undefined)?.map(({ id, version, enabled }) => ({ id, version, enabled, name: '', type: 'extension' }))
      }
      if (channel === 'chrome.management.uninstall') {
        const id = args[0]
        if (!isExtensionId(id) || !approvals.data[id]) return 'unknown_error'
        const yes = await w.ask({ kind: 'confirm', payload: { title: `Remove “${approvals.data[id].name}”?`, message: 'The Chrome Web Store page asked to remove this extension. Its data will be deleted from Vertex.', confirm: 'Remove', cancel: 'Keep it' } })
        if (yes !== true) return 'user_cancelled'
        await remove(id)
        return 'success'
      }
      return fn(event, ...args)
    })
  // The library registers its handlers synchronously, before its first await; restore right after so
  // nothing else registered later is wrapped.
  let started: Promise<void>
  try {
    started = installChromeWebStore({
      session: s,
      extensionsPath: extensionsDir(),
      loadExtensions: settings.value.extensions.enabled,
      allowUnpackedExtensions: false,
      minimumManifestVersion: 3,
      autoUpdate: true,
      beforeInstall: beforeInstall as never
    })
  } finally {
    ipcMain.handle = realHandle
  }
  await started

  // Test hook (development builds only): load a local extension folder as if installed and approved.
  if (testDir) await s.extensions.loadExtension(testDir).catch((err) => console.error('[extensions] test load failed', err))
  broadcast('extensions', listExtensions())
}

export function initExtensionIpc(): void {
  handle('extensions.list', () => listExtensions())
  handle('extensions.menu', (c) => (BrowserWin.fromWebContents(c.sender)?.isPrivate ? [] : extensionsMenu()))
  handle('extensions.setEnabled', (_c, id, on) => {
    if (isExtensionId(id)) return setEnabled(id, !!on)
  })
  handle('extensions.approve', (_c, id) => {
    if (isExtensionId(id)) return approvePending(id)
  })
  handle('extensions.remove', (_c, id) => {
    if (isExtensionId(id)) return remove(id)
  })
  handle('extensions.options', (c, id) => {
    const w = BrowserWin.fromWebContents(c.sender)
    if (w && isExtensionId(id)) openOptions(w, id)
  })
  handle('extensions.setShortcut', (_c, id, name, key) => {
    if (isExtensionId(id) && typeof name === 'string' && typeof key === 'string') return setShortcut(id, name, key)
  })
  handle('extensions.openStore', (c) => {
    const w = BrowserWin.fromWebContents(c.sender) ?? BrowserWin.lastFocused
    w?.newTab(WEB_STORE_URL)
  })
}
