// Wires everything together: IPC handlers, hooks, session save/restore, tab sleeping, theme sync.
import { app, dialog, nativeImage, nativeTheme, session, systemPreferences, webContents, type NativeImage } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { isDark } from '@shared/theme'
import { NEWTAB_URL, hostOf, resolveInput } from '@shared/url'
import { uid } from '@shared/random'
import { normalizeSettings } from '@shared/settings'
import type { MenuItem, OverlayRequest, PaletteItem } from '@shared/ipc'
import type { SettingsSection, SiteSettings, TabSearchItem, ThreatKind } from '@shared/types'
import { handle, v, broadcast, send } from './ipc'
import { settings } from './settings'
import { BrowserWin, type SavedWindow } from './window'
import { hooks } from './hooks'
import { glassSys, glassSysReady, initGlassSys } from './glasssys'
import { closedTabs } from './state'
import { setExternalAsker, setNewTabMicGate, setPermissionAsker, setThreatGate } from './security'
import { hasPermission as widgetHas } from './widgets/permissions'
import { allowHostForSession, initThreats, threatFor, threatStatus, updateThreatLists } from './threats'
import { getArticle } from './reader'
import { extensionContextItems, runExtensionsMenu } from './extensions'
import { copyPassword, detectLogin, fillLogin, generateForPage, listLogins, pageLogins, removeLogin, saveFromPage } from './passwords'
import type { Tab } from './tab'
import { backupPayload, boardFilesText, isBoardEditing, restoreBackup } from './widgets/boards'
import { initWidgetDataIpc } from './widgets/dataipc'
import { initReadingIpc, sweepPhotoSets } from './widgets/reading'
import { initCustomIpc } from './widgets/custom'
import { initBoardOps } from './widgets/boardops'
import { initDue } from './widgets/due'
import { permissionState, setWidgetPrompter } from './widgets/permissions'
import { captureThumb, clearThumbs } from './widgets/thumbs'
import { clearSiteTime, startSiteTime } from './widgets/stats'
import { foregroundUrl } from './widgets/system'
import { initNotify } from './widgets/notify'
import { handleShortcut, setShortcutCapture, openInternal, openUrl, pageMenu, runAction, runPageMenu, currentWindow, type PageMenuContext } from './actions'
import { paletteQuery, suggest } from './palette'
import * as history from './history'
import * as bookmarks from './bookmarks'
import { downloadAction, listDownloads, clearDownloadList, setDownloadAsker } from './downloads'
import { findSources, runImport } from './importer'
import { checkForUpdates, installUpdate, updateStatus } from './updater'
import { isDefaultBrowser, openDefaultAppsSettings } from './defaultBrowser'
import { readJson, writeFileAtomic, dataPath } from './store'

async function warnThreat(wcId: number, url: string, kind: ThreatKind): Promise<void> {
  const wc = webContents.fromId(wcId)
  const win = wc && BrowserWin.fromWebContents(wc)
  if (!wc || !win) return
  const tab = win.tabs.find((t) => t.wc === wc)
  const host = hostOf(url)
  if (tab && tab !== win.active) win.activate(tab.id)
  const choice = await win.ask({ kind: 'threat', payload: { url: url.slice(0, 2000), host, kind } })
  if (wc.isDestroyed()) return
  if (choice === 'proceed') {
    allowHostForSession(host)
    if (tab) tab.load(url)
    else void wc.loadURL(url)
    return
  }
  // Leave the blocked page: back to where you were, or a new tab page if there's nowhere to go.
  if (wc.getURL() !== url) return
  if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack()
  else if (tab) tab.load(NEWTAB_URL)
}

let quitting = false
let currentIcon: NativeImage | undefined
const pendingImports = new Map<string, unknown>()

const SESSION_FILE = () => dataPath('session.json')

export function restoreOrOpen(initialUrl: string | null): void {
  const mode = settings.value.privacy.sessionRestore
  const saved = readJson(SESSION_FILE()) as { windows?: SavedWindow[] } | null
  const wins = Array.isArray(saved?.windows) ? saved!.windows.filter((w) => w && Array.isArray(w.tabs) && w.tabs.length) : []
  if (mode === 'last' && wins.length) {
    for (const w of wins) new BrowserWin({ saved: w })
    if (initialUrl) openUrl(initialUrl)
    return
  }
  const win = new BrowserWin({ url: initialUrl ?? NEWTAB_URL })
  if (mode === 'ask' && wins.length) {
    win.win.webContents.once('did-finish-load', async () => {
      const yes = await win.ask({ kind: 'confirm', payload: { title: 'Restore your last session?', message: `${wins.reduce((n, w) => n + w.tabs.length, 0)} tabs in ${wins.length} window(s).`, confirm: 'Restore', cancel: 'Start fresh' } })
      if (yes === true) {
        for (const w of wins) new BrowserWin({ saved: w })
        win.win.close()
      }
    })
  }
}

function saveSession(): void {
  const windows = [...BrowserWin.all].map((w) => w.serialize()).filter((w): w is SavedWindow => !!w)
  try {
    writeFileAtomic(SESSION_FILE(), JSON.stringify({ savedAt: Date.now(), windows }))
  } catch (err) {
    console.error('session save failed', err)
  }
}

function systemState() {
  return { systemDark: nativeTheme.shouldUseDarkColors, reduceMotion: !systemPreferences.getAnimationSettings().shouldRenderRichAnimation, ...glassSys }
}

/** Web pages see prefers-color-scheme matching Vertex's own mode. */
function syncNativeTheme(): void {
  const s = settings.value
  const want = s.appearance.mode === 'auto' ? 'system' : isDark(s, false) ? 'dark' : 'light'
  if (nativeTheme.themeSource !== want) nativeTheme.themeSource = want
}

function themeAll(): void {
  syncNativeTheme()
  for (const w of BrowserWin.all) w.applyTheme()
}

function allSessions() {
  const list = new Set([session.defaultSession])
  for (const ws of settings.value.workspaces) if (ws.isolated) list.add(session.fromPartition(`persist:ws-${ws.id}`))
  return [...list]
}

function winFor(sender: Electron.WebContents): BrowserWin {
  const w = BrowserWin.fromWebContents(sender) ?? currentWindow()
  if (!w) throw new Error('No window')
  return w
}

/** Local files that open in a tab when dropped on the tab strip. */
const DROPPABLE = /\.(html?|xhtml|pdf|svg|png|jpe?g|gif|webp|avif|txt|json)$/i

export function initBrowser(): void {
  // ---- hooks ----
  hooks.onInput = (win, tab, input) => {
    if (win.zen && input.type === 'mouseMove') return false
    // A new tab in edit mode handles its own copy / paste / duplicate / undo / select-all keys.
    if (tab?.wc && input.type === 'keyDown' && (input.control || input.meta) && !input.alt && /^[acdvxyz]$/i.test(input.key) && isBoardEditing(tab.wc.id)) return false
    return handleShortcut(win, input)
  }
  hooks.onContextMenu = (win, tab, p) => {
    const items = pageMenu(tab, p)
    const view = tab.view?.getBounds() ?? { x: 0, y: 0 }
    // Extension items (chrome.contextMenus), flattened one level: "Extension › item".
    const ext: Electron.MenuItem[] = []
    if (tab.wc) {
      for (const it of extensionContextItems(tab.wc, p)) {
        const subs = it.submenu?.items.filter((s) => s.type !== "separator") ?? []
        if (subs.length) for (const s of subs) ext.push(Object.assign(s, { label: `${it.label} › ${s.label}` }))
        else if (it.type !== "separator") ext.push(it)
      }
    }
    if (ext.length) {
      if (items.length) items.push({ id: "sep-ext", label: "", separator: true })
      ext.slice(0, 20).forEach((it, i) => items.push({ id: `ext:${i}`, label: String(it.label).slice(0, 80), disabled: !it.enabled }))
    }
    const ctx: PageMenuContext = { tabId: tab.id, x: p.x, y: p.y, linkURL: p.linkURL, linkText: p.linkText, srcURL: p.srcURL, selectionText: p.selectionText, misspelledWord: p.misspelledWord, ext }
    win.menuContext = ctx
    void win.openOverlay({ kind: 'menu', anchor: { x: view.x + p.x, y: view.y + p.y, width: 0, height: 0 }, payload: { menu: 'page', items } })
  }
  hooks.onTabClosed = (tab) => closedTabs.push({ url: tab.url, title: tab.title, closedAt: Date.now(), favicon: tab.favicon })
  hooks.onWindowClosing = () => {
    if (!quitting) saveSession()
  }
  hooks.onWindowClosed = () => {
    if (!BrowserWin.all.size && !quitting) app.quit()
  }
  hooks.closeWhenEmpty = () => true
  hooks.currentIcon = () => currentIcon
  hooks.reduceMotion = () => systemState().reduceMotion

  // Widget permissions use the same popup, next to the widget that asked.
  initWidgetDataIpc((wc) => BrowserWin.fromWebContents(wc)?.isPrivate ?? false)
  // The Tuner's microphone: only after you allowed it in Vertex's widget permission prompt.
  setNewTabMicGate(() => widgetHas('tuner', 'microphone'))
  initReadingIpc((wc) => BrowserWin.fromWebContents(wc)?.isPrivate ?? false)
  // Copies of photo folders no board (or board backup) names any more; a minute in, when things are quiet.
  setTimeout(() => {
    const refs = boardFilesText()
    if (refs !== null) sweepPhotoSets(refs)
  }, 60_000)
  initCustomIpc()
  initBoardOps()
  initDue()
  setWidgetPrompter(async ({ wc, widgetName, label, anchor, isPrivate }) => {
    const win = BrowserWin.fromWebContents(wc)
    if (!win) return null
    const r = win.contentRect
    const a = anchor ? { x: r.x + anchor.x, y: r.y + anchor.y, width: anchor.width, height: anchor.height } : { x: r.x + 12, y: r.y + 4, width: 0, height: 0 }
    return (await win.ask({
      kind: 'permission',
      anchor: a,
      payload: { host: widgetName, label, kind: 'widget', widget: true, remember: isPrivate ? null : 'Remember for this widget', width: 380, height: 168 }
    })) as { allow: boolean; remember: boolean } | null
  })

  // Pages and frames that launch apps (Roblox, Zoom…) get the same question as app links you click.
  setExternalAsker((wc, url, fromUrl) => {
    const win = BrowserWin.fromWebContents(wc)
    if (win && !win.win.isDestroyed()) win.openApp(url, fromUrl)
  })
  setPermissionAsker(async (wc, host, kind, label) => {
    const win = BrowserWin.fromWebContents(wc)
    if (!win) return false
    const r = win.contentRect
    const res = (await win.ask({
      kind: 'permission',
      anchor: { x: r.x + 12, y: r.y + 4, width: 0, height: 0 },
      payload: { host, label, kind, width: 380, height: 168 }
    })) as { allow: boolean; remember: boolean } | null
    if (!res) return false
    if (res.remember) {
      const cur = settings.value.sites[host] ?? {}
      settings.set('sites', { ...settings.value.sites, [host]: { ...cur, permissions: { ...cur.permissions, [kind]: res.allow ? 'allow' : 'deny' } } })
    }
    return res.allow
  })

  // Dangerous sites: block the request, then explain and offer a way back (or through).
  const warning = new Set<string>()
  setThreatGate((d) => {
    const kind = threatFor(d.url)
    if (!kind) return false
    if (d.resourceType === 'mainFrame' && d.webContentsId) {
      const key = `${d.webContentsId} ${d.url}`
      if (!warning.has(key)) {
        warning.add(key)
        setTimeout(() => void warnThreat(d.webContentsId!, d.url, kind).finally(() => warning.delete(key)), 0)
      }
    }
    return true
  })
  initThreats()

  const downloadWin = (wc: Electron.WebContents | null) => (wc && BrowserWin.fromWebContents(wc)) || currentWindow()
  setDownloadAsker(
    async (wc, info) => {
      const win = downloadWin(wc)
      if (!win) return null
      if (win.win.isMinimized()) win.win.restore()
      const res = await win.ask({ kind: 'download', payload: info })
      return res === 'save' || res === 'saveAs' ? res : null
    },
    async (wc, defaultPath) => {
      const win = downloadWin(wc)
      const opts = { defaultPath }
      const r = win ? await dialog.showSaveDialog(win.win, opts) : await dialog.showSaveDialog(opts)
      return r.canceled || !r.filePath ? null : r.filePath
    }
  )

  // ---- settings & theme sync ----
  settings.onChange((s, prev) => {
    broadcast('settings', s)
    themeAll()
    if (s.appearance.titleBarButtons !== prev.appearance.titleBarButtons) {
      for (const w of [...BrowserWin.all]) new BrowserWin({ from: w })
    }
    if (s.advanced.spellcheckLanguages.join() !== prev.advanced.spellcheckLanguages.join()) {
      for (const ses of allSessions()) ses.setSpellCheckerLanguages(s.advanced.spellcheckLanguages)
    }
    if (JSON.stringify(s.sites) !== JSON.stringify(prev.sites)) {
      for (const w of BrowserWin.all) for (const t of w.tabs) void t.applySiteSettings()
    }
  })
  nativeTheme.on('updated', () => {
    broadcast('system', systemState())
    themeAll()
  })
  // Windows transparency and battery, for glass.
  initGlassSys(() => broadcast('system', systemState()))
  syncNativeTheme()
  let lastDark = isDark(settings.value, nativeTheme.shouldUseDarkColors)
  setInterval(() => {
    // Scheduled dark mode: re-check every minute.
    const d = isDark(settings.value, nativeTheme.shouldUseDarkColors)
    if (d !== lastDark) {
      lastDark = d
      broadcast('system', systemState())
      themeAll()
    }
  }, 60_000)

  // ---- tab sleeping + periodic session save ----
  setInterval(() => {
    const mins = settings.value.privacy.tabSleepMinutes
    if (mins > 0) {
      const cutoff = Date.now() - mins * 60_000
      for (const w of BrowserWin.all) {
        for (const t of w.tabs) {
          const inSplit = w.split && (w.split.leftId === t.id || w.split.rightId === t.id)
          if (!t.sleeping && t.id !== w.activeId && !inSplit && !t.audible && t.lastActive < cutoff) t.sleep()
        }
      }
    }
    if (!quitting) saveSession()
  }, 30_000)

  app.on('before-quit', () => {
    if (!quitting) saveSession()
    quitting = true
    settings.flush()
  })

  registerHandlers()
}

function registerHandlers(): void {
  // ---- settings & system ----
  handle('settings.get', () => settings.value)
  handle('settings.set', (_c, path, value) => settings.set(v.str(path, 200), value))
  handle('settings.reset', (_c, section) => settings.reset(v.str(section, 40) as SettingsSection | 'all'))
  handle('settings.export', async (c) => {
    const w = BrowserWin.fromWebContents(c.sender)
    const r = await dialog.showSaveDialog(w?.win as Electron.BaseWindow, { defaultPath: `vertex-backup-${new Date().toISOString().slice(0, 10)}.json`, filters: [{ name: 'Vertex backup', extensions: ['json'] }] })
    if (r.canceled || !r.filePath) return false
    // Boards and their widget data come along; API keys never do (they live in safeStorage).
    writeFileAtomic(r.filePath, JSON.stringify({ vertexBackup: 1, exportedAt: new Date().toISOString(), settings: settings.value, ...backupPayload() }, null, 2))
    return true
  })
  handle('settings.importPick', async (c) => {
    const w = BrowserWin.fromWebContents(c.sender)
    const r = await dialog.showOpenDialog(w?.win as Electron.BaseWindow, { properties: ['openFile'], filters: [{ name: 'Vertex backup', extensions: ['json'] }] })
    if (r.canceled || !r.filePaths[0]) return null
    const stat = fs.statSync(r.filePaths[0])
    if (stat.size > 30_000_000) throw new Error('That file is too large to be a Vertex backup.')
    const raw = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'))
    const data = raw?.vertexBackup ? raw.settings : raw
    if (!data || typeof data !== 'object') throw new Error('That file isn’t a Vertex backup.')
    const token = uid('imp')
    pendingImports.set(token, { settings: data, boards: raw?.vertexBackup ? raw.boards : undefined, widgetData: raw?.vertexBackup ? raw.widgetData : undefined })
    const sections = Object.keys(data).filter((k) => k !== 'version' && k in settings.value)
    if (raw?.vertexBackup && raw.boards) sections.push('boards')
    return { token, sections }
  })
  handle('settings.importApply', (_c, token) => {
    const pending = pendingImports.get(v.str(token, 64)) as { settings: unknown; boards?: unknown; widgetData?: unknown } | undefined
    if (!pending) return false
    pendingImports.delete(token)
    settings.replaceAll(normalizeSettings(pending.settings))
    if (pending.boards) restoreBackup(pending.boards, pending.widgetData)
    return true
  })
  handle('system.info', async () => ({
    ...(await Promise.race([glassSysReady, new Promise((r) => setTimeout(r, 1500))]).then(() => systemState())),
    appVersion: app.getVersion(),
    versions: { electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node, v8: process.versions.v8 },
    platform: `${process.platform} ${process.arch}`,
    userData: app.getPath('userData'),
    isDefaultBrowser: await isDefaultBrowser(),
    builtAt: __BUILD_TIME__
  }))
  handle('action.run', (c, id, arg) => runAction(BrowserWin.fromWebContents(c.sender) ?? null, v.str(id, 80), arg === undefined ? undefined : v.str(arg, 2000)))
  handle('tab.open', (c, url, opts) => {
    const u = v.str(url, 8192)
    const o = (opts ?? {}) as { background?: boolean; window?: 'new' | 'private' }
    if (o.window) return openUrl(u, { window: o.window === 'private' ? 'private' : 'new' })
    const w = winFor(c.sender)
    const tab = w.tabs.find((t) => t.wc === c.sender)
    if (!o.background && tab && tab.url === NEWTAB_URL) tab.load(u)
    else w.newTab(u, { background: !!o.background })
  })
  handle('tab.drop', (c, urls, paths, index) => {
    const w = winFor(c.sender)
    const list: string[] = []
    // Web addresses only, and local pages, PDFs and pictures (that exist); at most 20 at once.
    for (const raw of Array.isArray(urls) ? urls.slice(0, 20) : []) {
      try {
        const u = new URL(v.str(raw, 8192).trim())
        if (u.protocol === 'http:' || u.protocol === 'https:') list.push(u.href)
      } catch {
        /* not an address */
      }
    }
    for (const raw of Array.isArray(paths) ? paths.slice(0, 20) : []) {
      const p = v.str(raw, 4096)
      if (path.isAbsolute(p) && DROPPABLE.test(p) && fs.existsSync(p)) list.push(pathToFileURL(p).href)
    }
    const at = Math.max(0, Math.min(w.tabs.length, Math.round(Number(index) || 0)))
    list.slice(0, 20).forEach((u, i) => w.newTab(u, { index: at + i, background: i > 0 }))
  })
  handle('site.set', (_c, host, value) => {
    const h = v.str(host, 300).toLowerCase()
    const sites = { ...settings.value.sites }
    if (value === null) delete sites[h]
    else sites[h] = v.obj(value) as SiteSettings
    settings.set('sites', sites)
  })
  handle('file.saveJson', async (c, name, json) => {
    const w = BrowserWin.fromWebContents(c.sender)
    const r = await dialog.showSaveDialog(w?.win as Electron.BaseWindow, { defaultPath: v.str(name, 120).replace(/[<>:"/\\|?*]/g, '_'), filters: [{ name: 'JSON', extensions: ['json'] }] })
    if (r.canceled || !r.filePath) return false
    writeFileAtomic(r.filePath, v.str(json, 5_000_000))
    return true
  })
  handle('file.openJson', async (c) => {
    const w = BrowserWin.fromWebContents(c.sender)
    const r = await dialog.showOpenDialog(w?.win as Electron.BaseWindow, { properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] })
    if (r.canceled || !r.filePaths[0] || fs.statSync(r.filePaths[0]).size > 5_000_000) return null
    return fs.readFileSync(r.filePaths[0], 'utf8')
  })

  handle('shortcuts.capture', (_c, on) => setShortcutCapture(on === true))

  // ---- window chrome ----
  handle('window.control', (c, op) => {
    const w = winFor(c.sender).win
    if (op === 'minimize') w.minimize()
    else if (op === 'maximize') {
      if (w.isMaximized()) w.unmaximize()
      else w.maximize()
    } else if (op === 'close') w.close()
  })
  handle('window.state', (c) => winFor(c.sender).state())
  handle('page.context', (c) => {
    const w = winFor(c.sender)
    const tab = w.tabs.find((t) => t.wc === c.sender)
    return { workspaceId: tab?.workspaceId ?? w.workspaceId, private: w.isPrivate, pageWidth: w.pageWidth() }
  })
  handle('layout.content', (c, rect, visible, tbh, aiRect) => winFor(c.sender).setContentRect(v.rect(rect), !!visible, v.num(tbh), aiRect ? v.rect(aiRect) : null))
  handle('tab.activate', (c, id) => {
    const found = BrowserWin.findTab(v.int(id))
    if (!found) return
    found.win.activate(found.tab.id)
    if (found.win !== winFor(c.sender)) found.win.win.focus()
  })
  handle('tab.close', (_c, id) => {
    const f = BrowserWin.findTab(v.int(id))
    if (f) f.win.closeTab(f.tab)
  })
  handle('tab.move', (c, id, to) => winFor(c.sender).moveTab(v.int(id), v.int(to)))
  handle('tab.toNewWindow', (c, id) => runAction(winFor(c.sender), 'tab.toNewWindow', undefined, v.int(id)))
  handle('tab.navigate', (c, id, input) => {
    const w = winFor(c.sender)
    const tab = w.tabs.find((t) => t.id === v.int(id))
    if (!tab) return
    tab.load(resolveInput(v.str(input, 8192), settings.value))
    tab.wc?.focus()
  })
  handle('tab.nav', (c, id, op) => {
    const w = winFor(c.sender)
    const map = { back: 'nav.back', forward: 'nav.forward', reload: 'nav.reload', stop: 'nav.stop', hardReload: 'nav.hardReload' } as const
    runAction(w, map[v.oneOf(op, ['back', 'forward', 'reload', 'stop', 'hardReload'] as const)], undefined, v.int(id))
  })
  handle('tab.set', (c, id, patch) => {
    const w = winFor(c.sender)
    const tab = w.tabs.find((t) => t.id === v.int(id))
    const p = v.obj(patch)
    if (!tab) return
    if (typeof p.pinned === 'boolean' && p.pinned !== tab.pinned) runAction(w, 'tab.pin', undefined, tab.id)
    if (typeof p.muted === 'boolean') tab.setMuted(p.muted)
    if (p.groupId === null) tab.groupId = undefined
    else if (typeof p.groupId === 'string' && w.groups.some((g) => g.id === p.groupId)) tab.groupId = p.groupId
    w.pushState()
  })
  handle('tab.preview', async (_c, id) => {
    const f = BrowserWin.findTab(v.int(id))
    if (!f) return null
    if (f.tab.id === f.win.activeId) await f.tab.captureThumbnail()
    return f.tab.thumbnail ?? null
  })
  handle('group.create', (c, ids) => winFor(c.sender).newGroup((Array.isArray(ids) ? ids : []).filter(Number.isInteger)))
  handle('group.update', (c, id, patch) => {
    const w = winFor(c.sender)
    const g = w.groups.find((x) => x.id === id)
    const p = v.obj(patch)
    if (!g) return
    if (typeof p.name === 'string') g.name = p.name.slice(0, 60)
    if (p.accent === 1 || p.accent === 2 || p.accent === 3) g.accent = p.accent
    if (typeof p.collapsed === 'boolean') g.collapsed = p.collapsed
    w.pushState()
  })
  handle('group.remove', (c, id, closeTabs) => {
    const w = winFor(c.sender)
    for (const t of [...w.tabs]) {
      if (t.groupId !== id) continue
      if (closeTabs) w.closeTab(t)
      else t.groupId = undefined
    }
    w.groups = w.groups.filter((g) => g.id !== id)
    w.pushState()
  })
  handle('split.set', (c, patch) => {
    const p = v.obj(patch)
    winFor(c.sender).updateSplit({
      ratio: typeof p.ratio === 'number' ? p.ratio : undefined,
      swap: p.swap === true,
      close: p.close === 'left' || p.close === 'right' ? p.close : undefined
    })
  })
  handle('address.suggest', (c, text) => suggest(v.str(text, 2000), BrowserWin.fromWebContents(c.sender)))
  handle('find.run', (c, text, opts) => {
    const t = winFor(c.sender).active
    const o = v.obj(opts ?? {})
    const q = v.str(text, 500)
    if (!t?.wc) return
    if (!q) return t.wc.stopFindInPage('clearSelection')
    t.wc.findInPage(q, { forward: o.forward !== false, findNext: o.findNext === true })
  })
  handle('find.stop', (c) => winFor(c.sender).active?.wc?.stopFindInPage('clearSelection'))
  handle('icon.set', (c, dataUrl) => {
    const s = v.str(dataUrl, 500_000)
    if (!s.startsWith('data:image/png;base64,')) return
    winFor(c.sender).setIcon(s)
    const img = nativeImage.createFromDataURL(s)
    if (!img.isEmpty()) currentIcon = img
  })
  handle('overlay.open', (c, req) => {
    const r = v.obj(req) as unknown as OverlayRequest
    void winFor(c.sender).openOverlay({ kind: r.kind, anchor: r.anchor ? v.rect(r.anchor) : undefined, payload: r.payload })
  })

  // ---- overlay ----
  // Menus, suggestions and previews close on request; a question waiting for an answer
  // (download approval, confirm) only closes when answered or dismissed with Esc.
  handle('overlay.close', (c) => winFor(c.sender).closeTransientOverlay())
  handle('overlay.ready', (c) => winFor(c.sender).overlayIsReady())
  handle('overlay.shown', (c) => winFor(c.sender).overlayDrawn())
  handle('overlay.cleared', (c) => winFor(c.sender).overlayCleared())
  handle('overlay.size', (c, w, h) => winFor(c.sender).resizeOverlay(v.num(w), v.num(h)))
  handle('overlay.resolve', (c, id, value) => {
    const w = winFor(c.sender)
    w.resolveOverlay(v.int(id), value)
    w.closeOverlay()
  })
  handle('palette.query', (c, text) => paletteQuery(v.str(text, 500), BrowserWin.fromWebContents(c.sender)))
  handle('palette.run', (c, item) => {
    const w = winFor(c.sender)
    w.closeOverlay()
    const run = (v.obj(item) as unknown as PaletteItem).run
    if (!run) return
    if (run.type === 'action') runAction(w, v.str(run.action, 80), run.arg)
    else if (run.type === 'url') {
      const a = w.active
      if (a && a.url === NEWTAB_URL) a.load(v.str(run.url, 8192))
      else w.newTab(v.str(run.url, 8192))
    } else if (run.type === 'tab') {
      const f = BrowserWin.findTab(v.int(run.tabId))
      if (f) {
        f.win.activate(f.tab.id)
        f.win.win.focus()
      }
    } else if (run.type === 'setting') openInternal(w, 'settings', `${v.str(run.section, 40)}${run.key ? '/' + v.str(run.key, 60) : ''}`)
  })
  handle('menu.pick', (c, menu, itemId, context) => {
    const w = winFor(c.sender)
    const ctx = (context && typeof context === 'object' ? context : {}) as { tabId?: number; arg?: string; newTab?: boolean }
    const id = v.str(itemId, 8192)
    w.closeOverlay()
    if (menu === 'page') return runPageMenu(w, id, w.menuContext as PageMenuContext)
    if (menu === 'extensions') return runExtensionsMenu(w, id)
    if (id.startsWith('url:')) {
      const url = id.slice(4)
      const a = w.active
      if (!ctx.newTab && a) a.load(url)
      else w.newTab(url)
      return
    }
    if (id.startsWith('tab:')) {
      w.activate(Number(id.slice(4)))
      return
    }
    if (id === 'site.adblockToggle' || id === 'site.forceDark') {
      const host = hostOf(w.active?.url ?? '')
      if (!host) return
      const cur = settings.value.sites[host] ?? {}
      const patch: SiteSettings = id === 'site.adblockToggle' ? { ...cur, adblock: cur.adblock === false ? undefined : false } : { ...cur, forceDark: !cur.forceDark }
      settings.set('sites', { ...settings.value.sites, [host]: patch })
      if (id === 'site.adblockToggle') w.active?.wc?.reload()
      return
    }
    if (id === 'site.settings') return openInternal(w, 'settings', `advanced/sites`)
    const colon = id.indexOf(':')
    const act = colon > 0 ? id.slice(0, colon) : id
    const arg = colon > 0 ? id.slice(colon + 1) : ctx.arg
    const g = ctx as { groupId?: string; name?: string }
    switch (act) {
      case 'bm.newtab':
        if (arg) w.newTab(arg, { background: true })
        return
      case 'bm.remove':
        if (arg) bookmarks.removeBookmark(arg)
        return
      case 'group.rename':
        void w.ask({ kind: 'confirm', payload: { title: 'Rename group', input: g.name ?? '', confirm: 'Save', cancel: 'Cancel' } }).then((name) => {
          const grp = w.groups.find((x) => x.id === g.groupId)
          if (grp && typeof name === 'string') {
            grp.name = name.slice(0, 60)
            w.pushState()
          }
        })
        return
      case 'group.accent': {
        const grp = w.groups.find((x) => x.id === g.groupId)
        const n = Number(arg)
        if (grp && (n === 1 || n === 2 || n === 3)) {
          grp.accent = n
          w.pushState()
        }
        return
      }
      case 'group.ungroup':
      case 'group.close':
        for (const t of [...w.tabs]) {
          if (t.groupId !== g.groupId) continue
          if (act === 'group.close') w.closeTab(t)
          else t.groupId = undefined
        }
        w.groups = w.groups.filter((x) => x.id !== g.groupId)
        w.pushState()
        return
    }
    runAction(w, act, arg, typeof ctx.tabId === 'number' ? ctx.tabId : undefined)
  })

  // ---- internal pages ----
  handle('history.query', (_c, text, before) => history.searchHistory(v.str(text ?? '', 500), before === undefined ? undefined : v.num(before)))
  handle('history.delete', (_c, ids) => history.deleteVisits((Array.isArray(ids) ? ids : []).filter(Number.isInteger)))
  handle('history.clear', (_c, since) => history.clearHistory(v.num(since)))
  handle('bookmarks.tree', () => bookmarks.tree())
  handle('bookmarks.add', (_c, parent, node) => {
    const n = v.obj(node)
    return bookmarks.addBookmark(v.str(parent, 64), { type: n.type === 'folder' ? 'folder' : 'bookmark', title: v.str(n.title ?? '', 300), url: n.url === undefined ? undefined : v.str(n.url, 8192) })
  })
  handle('bookmarks.update', (_c, id, patch) => {
    const p = v.obj(patch)
    bookmarks.updateBookmark(v.str(id, 64), { title: typeof p.title === 'string' ? p.title : undefined, url: typeof p.url === 'string' ? p.url : undefined })
  })
  handle('bookmarks.remove', (_c, id) => bookmarks.removeBookmark(v.str(id, 64)))
  handle('bookmarks.move', (_c, id, parent, index) => bookmarks.moveBookmark(v.str(id, 64), v.str(parent, 64), v.int(index)))
  handle('bookmarks.isBookmarked', (_c, url) => bookmarks.findByUrl(v.str(url, 8192)))
  handle('downloads.list', () => listDownloads())
  handle('downloads.act', (_c, id, op) => downloadAction(v.str(id, 64), v.oneOf(op, ['pause', 'resume', 'cancel', 'open', 'show', 'remove', 'clear'] as const)))
  handle('newtab.data', () => {
    const urls = settings.value.workspaces.flatMap((w) => w.pinned.map((p) => p.url))
    const recent = closedTabs.recent(8)
    const favicons: Record<string, string> = {}
    for (const u of [...urls, ...recent.map((r) => r.url)]) {
      const f = history.faviconFor(u)
      if (f) favicons[u] = f
    }
    return { recentlyClosed: recent, favicons }
  })
  handle('background.pickImage', async (c) => {
    const w = BrowserWin.fromWebContents(c.sender)
    const r = await dialog.showOpenDialog(w?.win as Electron.BaseWindow, { properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif'] }] })
    if (r.canceled || !r.filePaths[0]) return null
    const src = r.filePaths[0]
    if (fs.statSync(src).size > 40_000_000) throw new Error('That image is too large (40 MB max).')
    const dir = dataPath('backgrounds')
    fs.mkdirSync(dir, { recursive: true })
    const name = uid('bg') + path.extname(src).toLowerCase()
    fs.copyFileSync(src, path.join(dir, name))
    return name
  })
  handle('import.sources', () => findSources())
  handle('import.run', (_c, src, what) => {
    const w = v.obj(what)
    return runImport(v.obj(src) as never, { bookmarks: w.bookmarks === true, history: w.history === true })
  })
  handle('defaultBrowser.open', () => openDefaultAppsSettings())
  handle('updates.status', () => updateStatus())
  handle('updates.check', () => checkForUpdates())
  handle('updates.install', () => installUpdate())
  handle('privacy.clear', async (_c, kinds, since) => {
    const k = new Set(Array.isArray(kinds) ? kinds : [])
    const s = v.num(since)
    if (k.has('history')) {
      history.clearHistory(s)
      clearThumbs()
      clearSiteTime()
    }
    if (k.has('downloads')) clearDownloadList()
    for (const ses of allSessions()) {
      if (k.has('cookies')) await ses.clearStorageData({ storages: ['cookies', 'localstorage', 'indexdb', 'serviceworkers', 'cachestorage', 'filesystem', 'shadercache'] })
      if (k.has('cache')) await ses.clearCache()
    }
  })
  handle('favicon.get', (_c, urls) => {
    const out: Record<string, string> = {}
    for (const u of (Array.isArray(urls) ? urls : []).slice(0, 500)) {
      if (typeof u !== 'string') continue
      const f = history.faviconFor(u)
      if (f) out[u] = f
    }
    return out
  })

  // ---- dangerous sites ----
  handle('threats.status', () => threatStatus())
  handle('threats.update', () => updateThreatLists())

  // ---- tab search: every tab in every window (private windows only show their own) ----
  handle('tabs.search', (c) => {
    const me = winFor(c.sender)
    const wins = [...BrowserWin.all].filter((w) => !w.isPrivate || w === me)
    const items: TabSearchItem[] = []
    wins.forEach((w, i) => {
      const label = w === me ? 'This window' : w.isPrivate ? 'Private window' : `Window ${i + 1}`
      for (const t of w.tabs) {
        items.push({
          id: t.id,
          title: t.title,
          url: t.url,
          favicon: t.favicon,
          active: w === me && t.id === w.activeId,
          windowLabel: label,
          workspace: settings.value.workspaces.length > 1 ? settings.value.workspaces.find((x) => x.id === t.workspaceId)?.name : undefined,
          audible: t.audible,
          sleeping: t.sleeping
        })
      }
    })
    return items
  })

  // ---- reader ----
  handle('reader.get', (_c, id) => getArticle(v.str(id, 100)))

  // ---- passwords ----
  const tabWc = (id: unknown) => {
    const f = BrowserWin.findTab(v.int(id))
    if (!f?.tab.wc) throw new Error('No such tab')
    return { wc: f.tab.wc, win: f.win, tab: f.tab }
  }
  const refreshLogin = async (tab: Tab) => {
    if (!tab.wc) return
    tab.login = await detectLogin(tab.wc)
    BrowserWin.findTab(tab.id)?.win.pushState()
  }
  hooks.onPageLoaded = (tab) => {
    void refreshLogin(tab)
    // Thumbnails for Jump back in (never in private windows).
    const w = tab.wc ? BrowserWin.fromWebContents(tab.wc) : undefined
    if (tab.wc && w && !w.isPrivate) captureThumb(tab.wc, tab.url)
  }
  startSiteTime({
    current: foregroundUrl,
    enabled: () => settings.value.privacy.siteTime && Object.values(permissionState().grants).some((g) => g.tracking === 'allow')
  })
  initNotify(() => {
    const w = BrowserWin.lastFocused ?? [...BrowserWin.all][0]
    if (w) {
      if (w.win.isMinimized()) w.win.restore()
      w.win.focus()
    }
  })
  handle('passwords.list', () => listLogins())
  handle('passwords.remove', (_c, id) => {
    removeLogin(id === 'all' ? 'all' : v.str(id, 100))
    for (const w of BrowserWin.all) for (const t of w.tabs) if (t.login) void refreshLogin(t)
  })
  handle('passwords.copy', (_c, id) => copyPassword(v.str(id, 100)))
  handle('passwords.forTab', (_c, id) => {
    const { wc, win } = tabWc(id)
    return pageLogins(wc, win.isPrivate)
  })
  handle('passwords.fill', (_c, id, loginId) => fillLogin(tabWc(id).wc, v.str(loginId, 100)))
  handle('passwords.save', async (_c, id) => {
    const { wc, win, tab } = tabWc(id)
    const r = await saveFromPage(wc, win.isPrivate)
    void refreshLogin(tab)
    return r
  })
  handle('passwords.generate', async (_c, id) => {
    const { wc, win, tab } = tabWc(id)
    const r = await generateForPage(wc, win.isPrivate)
    void refreshLogin(tab)
    return r
  })
}

export function sendToChrome(win: BrowserWin, name: 'focus', what: 'address' | 'find' | 'passwords'): void {
  send(win.win.webContents, name, what)
}

export type { MenuItem }
