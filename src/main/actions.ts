// Every user-facing command (shortcuts, menus, command palette) runs through runAction().
import { app, clipboard, shell, type WebContents } from 'electron'
import { NEWTAB_URL, hostOf, resolveInput, searchUrl } from '@shared/url'
import { extractArticle, originalUrl, storeArticle } from './reader'
import { eventToShortcut, normalizeShortcut } from '@shared/shortcuts'
import type { MenuItem } from '@shared/ipc'
import { settings } from './settings'
import { BrowserWin } from './window'
import { hooks } from './hooks'
import type { Tab } from './tab'
import * as bookmarks from './bookmarks'
import { closedTabs } from './state'
import { allPalettes, allThemes } from '@shared/theme'
import { addToReading } from './widgets/reading'
import { boardOp } from './widgets/boardops'
import { installUpdate } from './updater'
import { runCapture } from './widgets/capture'
import { parseCapture } from '@shared/widgets/capture'

export function openWindow(opts: { isPrivate?: boolean; url?: string } = {}): BrowserWin {
  const w = new BrowserWin({ isPrivate: opts.isPrivate, url: opts.url })
  return w
}

export function currentWindow(): BrowserWin | null {
  return BrowserWin.lastFocused && !BrowserWin.lastFocused.win.isDestroyed() ? BrowserWin.lastFocused : [...BrowserWin.all][0] ?? null
}

export function openInternal(win: BrowserWin, page: string, hash = ''): void {
  const url = `vertex://${page}/${hash ? '#' + hash : ''}`
  const existing = win.visibleTabs().find((t) => t.url.startsWith(`vertex://${page}/`))
  if (existing) {
    if (hash) existing.load(url)
    win.activate(existing.id)
    return
  }
  const a = win.active
  if (a && a.url === NEWTAB_URL && !a.loading) a.load(url)
  else win.newTab(url)
}

export function openUrl(url: string, opts: { background?: boolean; window?: 'new' | 'private' } = {}): void {
  if (opts.window) {
    openWindow({ isPrivate: opts.window === 'private', url })
    return
  }
  const win = currentWindow() ?? openWindow()
  win.newTab(url, { background: opts.background })
}

function zoom(tab: Tab | null, delta: number | 'reset'): void {
  if (!tab?.wc) return
  tab.setZoom(delta === 'reset' ? 1 : tab.wc.getZoomFactor() + delta)
}

async function pictureInPicture(wc: WebContents): Promise<void> {
  await wc
    .executeJavaScript(
      `(async () => { const v = [...document.querySelectorAll('video')].sort((a,b)=> (b.clientWidth*b.clientHeight)-(a.clientWidth*a.clientHeight))[0];
        if (!v) return false; if (document.pictureInPictureElement) { await document.exitPictureInPicture(); return true }
        await v.requestPictureInPicture(); return true })()`,
      true
    )
    .catch(() => {})
}

/** A short message near the top of the page that fades on its own. */
export function notice(w: BrowserWin, text: string): void {
  const r = w.contentRect
  const width = Math.min(440, Math.max(200, text.length * 7.5 + 48))
  void w.openOverlay({ kind: 'notice', anchor: { x: r.x + (r.width - width) / 2, y: r.y + 10, width: 0, height: 0 }, payload: { text, width, height: 44 } })
}

async function toggleReader(w: BrowserWin, tab: Tab): Promise<void> {
  const wc = tab.wc
  if (!wc) return
  if (tab.url.startsWith('vertex://reader')) {
    const orig = originalUrl(tab.url)
    if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack()
    else if (orig) tab.load(orig)
    return
  }
  if (!/^https?:/.test(tab.url)) return notice(w, 'Reader mode works on web pages.')
  const article = await extractArticle(wc)
  if (!article) return notice(w, 'Reader mode isn’t available on this page.')
  tab.load(storeArticle(article))
}

export function runAction(win: BrowserWin | null, id: string, arg?: string, tabId?: number): void {
  const w = win ?? currentWindow()
  if (!w && !['window.new', 'window.private'].includes(id)) {
    openWindow()
    return
  }
  const tab = (tabId ? w?.tabs.find((t) => t.id === tabId) : w?.active) ?? null
  const vis = w?.visibleTabs() ?? []
  const s = settings.value
  if (id.startsWith('tab.goto')) {
    const n = Number(id.slice(8)) - 1
    if (vis[n]) w!.activate(vis[n].id)
    return
  }
  if (id.startsWith('workspace.goto')) {
    const ws = s.workspaces[Number(id.slice(14)) - 1]
    if (ws) w!.switchWorkspaceAnimated(ws.id)
    return
  }
  switch (id) {
    case 'tab.new':
      w!.newTab(arg || NEWTAB_URL)
      w!.focusChrome('address')
      break
    case 'tab.close':
      if (tab) w!.closeTab(tab)
      break
    case 'tab.reopen': {
      const c = closedTabs.pop()
      if (c) w!.newTab(c.url)
      break
    }
    case 'tab.next':
    case 'tab.prev': {
      if (!tab || vis.length < 2) break
      const i = vis.indexOf(tab)
      const next = vis[(i + (id === 'tab.next' ? 1 : -1) + vis.length) % vis.length]
      w!.activate(next.id)
      break
    }
    case 'tab.last':
      if (vis.length) w!.activate(vis[vis.length - 1].id)
      break
    case 'tab.duplicate':
      if (tab) w!.newTab(tab.url, { opener: tab })
      break
    case 'tab.pin':
      if (tab) {
        tab.pinned = !tab.pinned
        w!.moveTab(tab.id, tab.pinned ? 0 : vis.filter((t) => t.pinned).length)
      }
      break
    case 'tab.mute':
      if (tab) tab.setMuted(!tab.muted)
      break
    case 'tab.reload':
      tab?.wc?.reload()
      break
    case 'tab.sleep':
      if (tab && tab !== w!.active) tab.sleep()
      break
    case 'tab.closeOthers':
      for (const t of vis) if (t !== tab && !t.pinned) w!.closeTab(t)
      break
    case 'tab.closeRight': {
      const i = tab ? vis.indexOf(tab) : -1
      for (const t of vis.slice(i + 1)) if (!t.pinned) w!.closeTab(t)
      break
    }
    case 'tab.group':
      if (tab) w!.newGroup([tab.id])
      break
    case 'tab.addToGroup':
      if (tab && arg) {
        tab.groupId = arg
        w!.pushState()
      }
      break
    case 'tab.ungroup':
      if (tab) {
        tab.groupId = undefined
        w!.pushState()
      }
      break
    case 'tab.toNewWindow':
      if (tab) {
        w!.releaseTab(tab)
        new BrowserWin({ adopt: tab })
      }
      break
    case 'tab.split':
      if (tab) {
        if (tab !== w!.active) w!.activate(tab.id)
        w!.toggleSplit()
      }
      break
    case 'window.new':
      openWindow()
      break
    case 'window.private':
      openWindow({ isPrivate: true })
      break
    case 'window.close':
      w?.win.close()
      break
    case 'workspace.switch':
      if (arg) w!.switchWorkspaceAnimated(arg)
      break
    case 'nav.back':
      if (tab?.wc?.navigationHistory.canGoBack()) tab.wc.navigationHistory.goBack()
      break
    case 'nav.forward':
      if (tab?.wc?.navigationHistory.canGoForward()) tab.wc.navigationHistory.goForward()
      break
    case 'nav.reload':
    case 'nav.reload2':
      if (tab?.crashed || tab?.error) tab.load(tab.url)
      else tab?.wc?.reload()
      break
    case 'nav.hardReload':
      tab?.wc?.reloadIgnoringCache()
      break
    case 'nav.stop':
      tab?.wc?.stop()
      break
    case 'nav.home':
      tab?.load(resolveInput(s.advanced.homePage || NEWTAB_URL, s))
      break
    case 'nav.focusAddress':
    case 'nav.focusAddress2':
      w!.focusChrome('address')
      break
    case 'palette.open':
      void w!.openOverlay({ kind: 'palette', payload: { query: arg ?? '' } })
      break
    case 'page.find':
      w!.focusChrome('find')
      break
    case 'page.zoomIn':
    case 'page.zoomIn2':
      zoom(tab, 0.1)
      break
    case 'page.zoomOut':
      zoom(tab, -0.1)
      break
    case 'page.zoomReset':
      zoom(tab, 'reset')
      break
    case 'page.print':
      tab?.wc?.print({ silent: false, printBackground: true }, () => {})
      break
    case 'page.devtools':
    case 'page.devtools2':
      if (tab?.wc) {
        if (tab.wc.isDevToolsOpened()) tab.wc.closeDevTools()
        else tab.wc.openDevTools({ mode: 'right' })
      }
      break
    case 'page.bookmark':
      if (tab && /^(https?|file):/.test(tab.url)) {
        const existing = bookmarks.findByUrl(tab.url)
        const bid = existing ?? bookmarks.addBookmark('bar', { type: 'bookmark', title: tab.title, url: tab.url })
        void w!.openOverlay({ kind: 'bookmark', payload: { id: bid, title: tab.title, url: tab.url, isNew: !existing } })
      }
      break
    case 'page.readLater':
      if (!tab || !/^https?:/.test(tab.url)) break
      if (tab.isPrivate) notice(w!, 'Private windows don’t save to the reading list.')
      else if (addToReading(tab.url, tab.title)) notice(w!, 'Saved to your reading list')
      break
    case 'page.pip':
      if (tab?.wc) void pictureInPicture(tab.wc)
      break
    case 'page.reader':
      if (tab) void toggleReader(w!, tab)
      break
    case 'page.darkMode': {
      const host = tab && /^https?:/.test(tab.url) ? hostOf(tab.url) : ''
      if (!host) return notice(w!, 'Dark mode can be set for websites only.')
      const cur = s.sites[host] ?? {}
      settings.set('sites', { ...s.sites, [host]: { ...cur, forceDark: cur.forceDark ? undefined : true } })
      notice(w!, cur.forceDark ? `Dark mode off for ${host}` : `Dark mode on for ${host}`)
      break
    }
    case 'page.passwords':
      w!.focusChrome('passwords')
      break
    case 'tab.search':
      void w!.openOverlay({ kind: 'tabsearch' })
      break
    case 'open.passwords':
      openInternal(w!, 'settings', 'passwords')
      break
    case 'open.ai':
      openInternal(w!, 'settings', 'ai')
      break
    case 'view.board':
      if (!w!.boardOpen && w!.active?.url === NEWTAB_URL && !w!.split) notice(w!, 'You’re already on your board.')
      else w!.toggleBoard()
      break
    case 'board.edit':
    case 'board.gallery':
    case 'board.add':
      if (w!.isPrivate) notice(w!, 'Customize boards from a normal window.')
      else boardOp(w!, id === 'board.edit' ? { op: 'edit' } : id === 'board.gallery' ? { op: 'gallery' } : { op: 'add', type: arg ?? '' })
      break
    case 'board.switch':
      if (arg) boardOp(w!, { op: 'switch', id: arg })
      break
    case 'board.capture': {
      const c = parseCapture(arg ?? '')
      if (c) notice(w!, runCapture(w!, c))
      break
    }
    case 'ai.panel':
      if (!w!.aiAvailable()) return notice(w!, s.ai.enabled ? 'The AI panel is off in private windows (Settings → AI).' : 'AI features are turned off (Settings → AI).')
      w!.toggleAi()
      break
    case 'view.bookmarksBar':
      settings.set('layout.bookmarksBar', !s.layout.bookmarksBar)
      break
    case 'view.fullscreen':
      w!.win.setFullScreen(!w!.win.isFullScreen())
      break
    case 'view.zen':
      w!.setZen(!w!.zen)
      break
    case 'view.split':
      w!.toggleSplit()
      break
    case 'view.sidebar':
      settings.set('layout.tabPosition', s.layout.tabPosition === 'top' ? 'left' : 'top')
      break
    case 'open.history':
      openInternal(w!, 'history')
      break
    case 'open.downloads':
      openInternal(w!, 'downloads')
      break
    case 'open.bookmarks':
      openInternal(w!, 'bookmarks')
      break
    case 'open.settings':
      openInternal(w!, 'settings', arg)
      break
    case 'app.update':
      return installUpdate()
    case 'open.about':
      openInternal(w!, 'about')
      break
    case 'theme.apply':
      if (arg) applyThemeById(arg)
      break
    case 'palette.apply':
      if (arg && allPalettes(s).some((p) => p.id === arg)) settings.set('accents.activePaletteId', arg)
      break
    case 'app.quit':
      app.quit()
      break
  }
}

/** A theme = color tokens + accent palette + background settings, so applying one sets all three. */
export function applyThemeById(id: string): void {
  const s = settings.value
  const t = allThemes(s).find((x) => x.id === id)
  if (!t) return
  let next = { ...s, appearance: { ...s.appearance, themeId: t.id } }
  if (t.paletteId && allPalettes(s).some((p) => p.id === t.paletteId)) next = { ...next, accents: { ...next.accents, activePaletteId: t.paletteId } }
  if (t.background) next = { ...next, background: { ...next.background, ...t.background } }
  settings.replaceAll(next)
}

/** Context-menu items for a right-click inside a web page. */
export function pageMenu(tab: Tab, p: Electron.ContextMenuParams): MenuItem[] {
  const items: MenuItem[] = []
  const sep = () => items.length && !items[items.length - 1].separator && items.push({ id: 'sep' + items.length, label: '', separator: true })
  if (p.misspelledWord) {
    for (const s of p.dictionarySuggestions.slice(0, 5)) items.push({ id: 'ctx.spell:' + s, label: s })
    items.push({ id: 'ctx.addWord', label: 'Add to dictionary' })
    sep()
  }
  if (p.linkURL) {
    items.push({ id: 'ctx.linkTab', label: 'Open link in new tab' }, { id: 'ctx.linkWindow', label: 'Open link in new window' }, { id: 'ctx.linkPrivate', label: 'Open link in private window' }, { id: 'ctx.copyLink', label: 'Copy link address' })
    if (!tab.isPrivate && /^https?:/i.test(p.linkURL)) items.push({ id: 'ctx.linkReadLater', label: 'Save link to reading list' })
    sep()
  }
  if (p.mediaType === 'image' && p.srcURL) {
    items.push({ id: 'ctx.imageTab', label: 'Open image in new tab' }, { id: 'ctx.saveImage', label: 'Save image as…' }, { id: 'ctx.copyImage', label: 'Copy image' }, { id: 'ctx.copyImageUrl', label: 'Copy image address' })
    sep()
  }
  if (p.mediaType === 'video') {
    items.push({ id: 'ctx.pip', label: 'Picture-in-picture' })
    sep()
  }
  if (p.isEditable) {
    const f = p.editFlags
    items.push(
      { id: 'ctx.undo', label: 'Undo', shortcut: 'Ctrl+Z', disabled: !f.canUndo },
      { id: 'ctx.redo', label: 'Redo', shortcut: 'Ctrl+Y', disabled: !f.canRedo },
      { id: 'ctx.cut', label: 'Cut', shortcut: 'Ctrl+X', disabled: !f.canCut },
      { id: 'ctx.copy', label: 'Copy', shortcut: 'Ctrl+C', disabled: !f.canCopy },
      { id: 'ctx.paste', label: 'Paste', shortcut: 'Ctrl+V', disabled: !f.canPaste },
      { id: 'ctx.pastePlain', label: 'Paste as plain text', shortcut: 'Ctrl+Shift+V', disabled: !f.canPaste },
      { id: 'ctx.selectAll', label: 'Select all', shortcut: 'Ctrl+A' }
    )
    sep()
  } else if (p.selectionText.trim()) {
    const q = p.selectionText.trim().slice(0, 30)
    items.push({ id: 'ctx.copy', label: 'Copy', shortcut: 'Ctrl+C' }, { id: 'ctx.search', label: `Search for “${q}${p.selectionText.length > 30 ? '…' : ''}”` })
    sep()
  }
  if (!p.linkURL && !p.isEditable && !p.selectionText && p.mediaType === 'none') {
    items.push(
      { id: 'nav.back', label: 'Back', shortcut: 'Alt+Left', disabled: !tab.wc?.navigationHistory.canGoBack() },
      { id: 'nav.forward', label: 'Forward', shortcut: 'Alt+Right', disabled: !tab.wc?.navigationHistory.canGoForward() },
      { id: 'nav.reload', label: 'Reload', shortcut: 'Ctrl+R' },
      { id: 'page.bookmark', label: 'Bookmark this page', shortcut: 'Ctrl+D' },
      ...(!tab.isPrivate && /^https?:/.test(tab.url) ? [{ id: 'page.readLater', label: 'Save to reading list' }] : []),
      { id: 'page.print', label: 'Print…', shortcut: 'Ctrl+P' }
    )
    sep()
  }
  items.push({ id: 'ctx.inspect', label: 'Inspect', shortcut: 'F12' })
  return items
}

export interface PageMenuContext {
  tabId: number
  x: number
  y: number
  linkURL: string
  linkText?: string
  srcURL: string
  selectionText: string
  misspelledWord: string
  /** Items extensions added with chrome.contextMenus (run in main when picked). */
  ext?: Electron.MenuItem[]
}

export function runPageMenu(win: BrowserWin, id: string, ctx: PageMenuContext): void {
  const tab = win.tabs.find((t) => t.id === ctx.tabId)
  const wc = tab?.wc
  if (!tab || !wc) return
  if (id.startsWith('ext:')) {
    const item = ctx.ext?.[Number(id.slice(4))]
    if (item?.click) (item.click as () => void)()
    return
  }
  if (id.startsWith('ctx.spell:')) return wc.replaceMisspelling(id.slice(10))
  switch (id) {
    case 'ctx.addWord':
      wc.session.addWordToSpellCheckerDictionary(ctx.misspelledWord)
      break
    case 'ctx.linkTab':
      win.newTab(ctx.linkURL, { background: true, opener: tab })
      break
    case 'ctx.linkWindow':
      openWindow({ url: ctx.linkURL })
      break
    case 'ctx.linkPrivate':
      openWindow({ isPrivate: true, url: ctx.linkURL })
      break
    case 'ctx.linkReadLater':
      if (!tab.isPrivate && addToReading(ctx.linkURL, ctx.linkText || ctx.linkURL)) notice(win, 'Link saved to your reading list')
      break
    case 'ctx.copyLink':
      void clipboard.writeText(ctx.linkURL)
      break
    case 'ctx.imageTab':
      win.newTab(ctx.srcURL, { background: true, opener: tab })
      break
    case 'ctx.saveImage':
      wc.downloadURL(ctx.srcURL)
      break
    case 'ctx.copyImage':
      wc.copyImageAt(ctx.x, ctx.y)
      break
    case 'ctx.copyImageUrl':
      void clipboard.writeText(ctx.srcURL)
      break
    case 'ctx.pip':
      void pictureInPicture(wc)
      break
    case 'ctx.undo':
      wc.undo()
      break
    case 'ctx.redo':
      wc.redo()
      break
    case 'ctx.cut':
      wc.cut()
      break
    case 'ctx.copy':
      wc.copy()
      break
    case 'ctx.paste':
      wc.paste()
      break
    case 'ctx.pastePlain':
      wc.pasteAndMatchStyle()
      break
    case 'ctx.selectAll':
      wc.selectAll()
      break
    case 'ctx.search':
      win.newTab(searchUrl(settings.value, ctx.selectionText.trim()), { opener: tab })
      break
    case 'ctx.inspect':
      wc.inspectElement(ctx.x, ctx.y)
      break
    default:
      runAction(win, id, undefined, tab.id)
  }
}

/** Match a key press against the user's shortcut map. Returns true if it was handled. */
let capturing = false
export function setShortcutCapture(on: boolean): void {
  capturing = on
}

export function handleShortcut(win: BrowserWin, input: Electron.Input): boolean {
  if (capturing) return false
  if (input.type !== 'keyDown' || input.isAutoRepeat && !/Tab|=|-/.test(input.key)) return false
  const sc = eventToShortcut(input)
  if (!sc) return false
  if (sc === 'Esc' && win.zen) {
    win.setZen(false)
    return false
  }
  const map = settings.value.shortcuts
  for (const [id, keys] of Object.entries(map)) {
    if (keys && normalizeShortcut(keys) === sc) {
      runAction(win, id)
      return true
    }
  }
  return hooks.onExtensionShortcut?.(win, sc) ?? false
}

export async function openExternalPath(p: string): Promise<void> {
  await shell.openPath(p)
}
