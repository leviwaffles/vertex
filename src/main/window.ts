// A browser window: the chrome UI (its own webContents), tab views, and an overlay view on top for
// menus, suggestions, the command palette and prompts.
import { BrowserWindow, nativeImage, nativeTheme, screen, session, View, WebContentsView, type NavigationEntry, type Session, type WebContents } from 'electron'
import path from 'node:path'
import type { OverlayRequest, Rect } from '@shared/ipc'
import type { TabGroup, WindowState } from '@shared/types'
import { resolveTheme } from '@shared/theme'
import { classifyUrl, NEWTAB_URL } from '@shared/url'
import { uid } from '@shared/random'
import { guardSubframe, preloadPath, Tab, type TabHost } from './tab'
import { hardenSession, openExternalSafely, webPrefs, type AppAsk } from './security'
import { registerUi, send } from './ipc'
import { settings } from './settings'
import * as history from './history'
import { wireDownloads } from './downloads'
import { hooks } from './hooks'
import { keepOffscreen, offscreen, showWindow } from './testmode'
import { WorkspaceFx } from './wsfx'

const chromePreload = () => path.join(__dirname, '../preload/chrome.js')
/** The new tab page as a see-through board on top of a page. */
const BOARD_URL = 'vertex://newtab/?overlay'

const BOUNDED = new Set(['suggestions', 'preview', 'permission', 'notice'])
const OVERLAY_MARGIN = 16

export interface SavedTab {
  url: string
  title: string
  pinned: boolean
  groupId?: string
  workspaceId: string
  history?: { entries: NavigationEntry[]; index: number }
}
export interface SavedWindow {
  bounds: Rect
  maximized: boolean
  workspaceId: string
  activeIndex: number
  groups: TabGroup[]
  tabs: SavedTab[]
}

let privateCounter = 0

export class BrowserWin implements TabHost {
  static all = new Set<BrowserWin>()
  static lastFocused: BrowserWin | null = null

  readonly win: BrowserWindow
  readonly overlay: WebContentsView
  /** The board shown on top of the page (a new tab page with a see-through background). */
  private boardView: WebContentsView | null = null
  boardOpen = false
  private boardDrop?: ReturnType<typeof setTimeout>
  readonly isPrivate: boolean
  readonly ses: Session
  tabs: Tab[] = []
  groups: TabGroup[] = []
  activeId: number | null = null
  workspaceId: string
  split: { leftId: number; rightId: number; ratio: number } | null = null
  zen = false
  htmlFull: Tab | null = null
  contentRect: Rect = { x: 0, y: 80, width: 800, height: 600 }
  chromeVisible = true
  titleBarHeight = 40
  private overlayVisible = false
  private overlayBounded = false
  private overlayHideTimer?: ReturnType<typeof setTimeout>
  private overlayShowTimer?: ReturnType<typeof setTimeout>
  /** The overlay view is actually on screen (overlayVisible is whether it should be). */
  private overlayOnScreen = false
  private overlayKind = ''
  private veil?: View
  private wsFx: WorkspaceFx
  private switching: Promise<void> = Promise.resolve()
  private veilTimer?: ReturnType<typeof setInterval>
  private overlayReady: Promise<void>
  private markOverlayReady!: () => void
  private overlayNext = 1
  private overlayWaiters = new Map<number, (v: unknown) => void>()
  private stateTimer: NodeJS.Timeout | null = null
  private lastIcon?: string
  menuContext: unknown = null
  /** The AI side panel: its own sandboxed vertex://aipanel view, created the first time it opens. */
  aiView: WebContentsView | null = null
  aiOpen = false
  private aiRect: Rect | null = null

  constructor(opts: { isPrivate?: boolean; saved?: SavedWindow; url?: string; adopt?: Tab; bounds?: Partial<Rect>; from?: BrowserWin } = {}) {
    const s = settings.value
    this.isPrivate = !!(opts.isPrivate || opts.from?.isPrivate)
    this.workspaceId = opts.saved?.workspaceId ?? opts.from?.workspaceId ?? s.activeWorkspaceId
    if (!s.workspaces.some((w) => w.id === this.workspaceId)) this.workspaceId = s.workspaces[0].id
    this.ses = opts.from
      ? opts.from.ses
      : this.isPrivate
        ? session.fromPartition(`vx-private-${++privateCounter}`, { cache: false })
        : this.sessionForWorkspace(this.workspaceId)
    this.prepareSession(this.ses)

    const theme = this.theme()
    const work = screen.getPrimaryDisplay().workAreaSize
    const b = opts.saved?.bounds ?? (opts.from ? opts.from.win.getNormalBounds() : undefined) ?? {
      width: Math.min(1360, Math.round(work.width * 0.85)),
      height: Math.min(900, Math.round(work.height * 0.88)),
      ...opts.bounds
    }
    const native = s.appearance.titleBarButtons === 'native'
    this.win = new BrowserWindow({
      ...b,
      minWidth: 420,
      minHeight: 300,
      show: false,
      title: this.isPrivate ? 'Vertex (Private)' : 'Vertex',
      titleBarStyle: 'hidden',
      titleBarOverlay: native ? { color: theme.frame, symbolColor: theme.tokens.text, height: this.titleBarHeight } : false,
      backgroundColor: theme.frame,
      icon: hooks.currentIcon?.(),
      webPreferences: { ...webPrefs(session.defaultSession, chromePreload()), spellcheck: false }
    })
    registerUi(this.win.webContents, 'chrome')
    keepOffscreen(this.win)

    this.overlay = new WebContentsView({ webPreferences: { ...webPrefs(session.defaultSession, chromePreload()), spellcheck: false } })
    this.overlay.setBackgroundColor('#00000000')
    this.overlay.setVisible(false)
    registerUi(this.overlay.webContents, 'overlay')
    this.win.contentView.addChildView(this.overlay)
    this.overlayReady = new Promise((r) => (this.markOverlayReady = r))
    this.wsFx = new WorkspaceFx(this.win)
    // Ready before the first switch, once the window has settled.
    if (settings.value.workspaces.length > 1) setTimeout(() => !this.win.isDestroyed() && this.wsFx.warm(), 3000)
    this.overlay.webContents.loadURL('vertex://overlay/')

    for (const wc of [this.win.webContents, this.overlay.webContents]) {
      wc.on('before-input-event', (e, input) => {
        if (hooks.onInput?.(this, null, input)) e.preventDefault()
      })
      wc.on('will-navigate', (e) => e.preventDefault())
      wc.setWindowOpenHandler(() => ({ action: 'deny' }))
    }

    this.win.loadURL('vertex://chrome/')
    this.win.once('ready-to-show', () => {
      if (opts.saved?.maximized && !offscreen) this.win.maximize()
      showWindow(this.win)
    })
    this.win.on('focus', () => (BrowserWin.lastFocused = this))
    this.win.on('maximize', () => this.pushState())
    this.win.on('unmaximize', () => this.pushState())
    this.win.on('enter-full-screen', () => this.pushState())
    this.win.on('leave-full-screen', () => this.pushState())
    this.win.on('resize', () => {
      if (this.overlayVisible && !this.overlayBounded) this.overlay.setBounds(this.fullBounds())
      this.layout()
    })
    this.win.on('blur', () => {
      if (this.overlayVisible && this.overlayBounded) this.closeOverlay()
    })
    this.win.on('close', () => hooks.onWindowClosing?.(this))
    this.win.on('closed', () => this.onClosed())
    BrowserWin.all.add(this)
    BrowserWin.lastFocused = this
    this.aiOpen = this.aiAvailable() && s.ai.panelOpen
    if (this.aiOpen) this.ensureAiView()

    if (opts.saved) {
      this.groups = opts.saved.groups ?? []
      opts.saved.tabs.forEach((t, i) => {
        const ses = this.sessionForWorkspace(t.workspaceId || this.workspaceId)
        this.prepareSession(ses)
        const tab = new Tab(this, {
          ses,
          url: t.url,
          title: t.title,
          workspaceId: t.workspaceId || this.workspaceId,
          sleeping: i !== opts.saved!.activeIndex,
          history: t.history
        })
        tab.pinned = t.pinned
        tab.groupId = t.groupId
        this.tabs.push(tab)
      })
      const active = this.tabs[opts.saved.activeIndex] ?? this.tabs.find((t) => t.workspaceId === this.workspaceId)
      if (active) this.activate(active.id)
    }
    if (opts.adopt) this.adoptTab(opts.adopt, true)
    if (opts.from) this.takeOver(opts.from)
    else if (!this.visibleTabs().length) this.newTab(opts.url ?? NEWTAB_URL)
  }

  /** Move every tab from another window into this one (used to rebuild a window's frame live). */
  private takeOver(old: BrowserWin): void {
    this.workspaceId = old.workspaceId
    this.groups = old.groups
    for (const tab of old.tabs) {
      old.detachView(tab)
      tab.setHost(this)
      this.tabs.push(tab)
      this.attachView(tab)
    }
    const active = old.activeId
    this.split = old.split
    this.zen = old.zen
    old.tabs = []
    if (old.win.isMaximized()) this.win.maximize()
    old.win.destroy()
    if (active) this.activate(active)
  }

  prepareSession(ses: Session): void {
    hardenSession(ses)
    wireDownloads(ses, this.isPrivate)
    hooks.onSession?.(ses)
  }

  sessionForWorkspace(id: string): Session {
    const ws = settings.value.workspaces.find((w) => w.id === id)
    return ws?.isolated ? session.fromPartition(`persist:ws-${ws.id}`) : session.defaultSession
  }

  static fromWebContents(wc: WebContents): BrowserWin | undefined {
    for (const w of BrowserWin.all) {
      if (w.win.webContents === wc || w.overlay.webContents === wc || w.aiView?.webContents === wc || w.boardView?.webContents === wc) return w
      if (w.tabs.some((t) => t.wc === wc)) return w
    }
    const host = BrowserWindow.fromWebContents(wc)
    for (const w of BrowserWin.all) if (w.win === host) return w
    return undefined
  }

  static findTab(id: number): { win: BrowserWin; tab: Tab } | null {
    for (const w of BrowserWin.all) {
      const tab = w.tabs.find((t) => t.id === id)
      if (tab) return { win: w, tab }
    }
    return null
  }

  theme() {
    return resolveTheme(settings.value, nativeTheme.shouldUseDarkColors, this.workspaceId, hooks.reduceMotion?.() ?? false)
  }

  backgroundColor(): string {
    return this.theme().tokens.background
  }

  // ---------- tabs ----------
  visibleTabs(): Tab[] {
    return this.tabs.filter((t) => t.workspaceId === this.workspaceId)
  }
  get active(): Tab | null {
    return this.tabs.find((t) => t.id === this.activeId) ?? null
  }

  newTab(url = NEWTAB_URL, opts: { background?: boolean; index?: number; opener?: Tab; webContents?: WebContents } = {}): Tab {
    const ses = opts.opener?.ses ?? (this.isPrivate ? this.ses : this.sessionForWorkspace(this.workspaceId))
    this.prepareSession(ses)
    const tab = new Tab(this, { url, workspaceId: this.workspaceId, webContents: opts.webContents, ses })
    let index = opts.index ?? this.tabs.length
    if (opts.opener && opts.index === undefined) {
      // Open next to the opener (after any of its other children), like most browsers.
      index = this.tabs.indexOf(opts.opener) + 1
      tab.groupId = opts.opener.groupId
    }
    this.tabs.splice(index, 0, tab)
    if (!opts.background || !this.active) this.activate(tab.id)
    else this.pushState()
    return tab
  }

  adoptTab(tab: Tab, activate: boolean): void {
    tab.setHost(this)
    tab.workspaceId = this.workspaceId
    tab.groupId = undefined
    this.tabs.push(tab)
    if (tab.view) this.attachView(tab)
    if (activate) this.activate(tab.id)
    else this.pushState()
  }

  /** Remove a tab without destroying it (for moving between windows). */
  releaseTab(tab: Tab): void {
    if (tab.view) this.detachView(tab)
    this.removeFromList(tab)
  }

  private removeFromList(tab: Tab): void {
    const vis = this.visibleTabs()
    const i = vis.indexOf(tab)
    this.tabs = this.tabs.filter((t) => t !== tab)
    if (this.split && (this.split.leftId === tab.id || this.split.rightId === tab.id)) this.split = null
    if (this.htmlFull === tab) this.htmlFull = null
    if (this.activeId === tab.id) {
      const rest = this.visibleTabs()
      const next = rest[Math.min(i, rest.length - 1)]
      this.activeId = null
      if (next) this.activate(next.id)
    }
    if (!this.tabs.length || !this.visibleTabs().length) {
      if (!this.tabs.length && hooks.closeWhenEmpty?.(this)) {
        this.win.close()
        return
      }
      this.newTab()
    }
    this.layout()
    this.pushState()
  }

  closeTab(tab: Tab): void {
    if (!this.tabs.includes(tab)) return
    if (!this.isPrivate && !tab.url.startsWith('data:')) hooks.onTabClosed?.(tab)
    this.removeFromList(tab)
    tab.destroy()
  }

  activate(id: number): void {
    const tab = this.tabs.find((t) => t.id === id)
    if (!tab) return
    if (this.boardOpen && tab !== this.active) this.hideBoard()
    const prev = this.active
    if (prev && prev !== tab) void prev.captureThumbnail()
    if (tab.workspaceId !== this.workspaceId) this.switchWorkspace(tab.workspaceId, false)
    this.activeId = id
    tab.lastActive = Date.now()
    if (tab.sleeping) tab.wake()
    hooks.onTabActivated?.(tab)
    if (this.split && this.split.leftId !== id && this.split.rightId !== id) this.split = null
    this.layout()
    if (prev && prev !== tab && !this.split) this.fadeInContent()
    this.pushState()
    if (!this.overlayVisible || this.overlayBounded) {
      if (tab.url === NEWTAB_URL) this.focusChrome('address')
      else tab.wc?.focus()
    }
  }

  moveTab(id: number, toIndex: number): void {
    const found = BrowserWin.findTab(id)
    if (!found) return
    if (found.win !== this) {
      found.win.releaseTab(found.tab)
      this.adoptTab(found.tab, true)
    }
    const tab = found.tab
    const vis = this.visibleTabs()
    const target = vis[Math.max(0, Math.min(toIndex, vis.length - 1))]
    this.tabs = this.tabs.filter((t) => t !== tab)
    const at = target && target !== tab ? this.tabs.indexOf(target) + (toIndex >= vis.indexOf(tab) && vis.indexOf(tab) !== -1 ? 1 : 0) : this.tabs.length
    this.tabs.splice(Math.max(0, Math.min(at, this.tabs.length)), 0, tab)
    // Keep pinned tabs first.
    this.tabs = [...this.tabs.filter((t) => t.pinned), ...this.tabs.filter((t) => !t.pinned)]
    this.pushState()
  }

  // ---------- TabHost ----------
  onTabChanged(): void {
    this.pushState()
  }
  onTabOpenRequest(url: string, opts: { background: boolean; opener: Tab; webContents?: WebContents }): Tab | null {
    return this.newTab(url, { background: opts.background, opener: opts.opener, webContents: opts.webContents })
  }
  onInput(tab: Tab, input: Electron.Input): boolean {
    return hooks.onInput?.(this, tab, input) ?? false
  }
  onContextMenu(tab: Tab, params: Electron.ContextMenuParams): void {
    hooks.onContextMenu?.(this, tab, params)
  }
  onHtmlFullscreen(tab: Tab, on: boolean): void {
    this.htmlFull = on ? tab : null
    if (on && !this.win.isFullScreen()) this.win.setFullScreen(true)
    if (!on && this.win.isFullScreen()) this.win.setFullScreen(false)
    this.layout()
    this.pushState()
  }
  onFindResult(tab: Tab, r: Electron.Result): void {
    if (tab === this.active) send(this.win.webContents, 'find', { matches: r.matches, active: r.activeMatchOrdinal })
  }
  openApp(url: string, fromUrl: string): void {
    void openExternalSafely(url, (a) => this.askApp(a), fromUrl, !this.isPrivate)
  }

  /** Chrome's question: "Open Roblox?", with "always allow" for the site (not in private windows). */
  private async askApp(a: AppAsk): Promise<{ open: boolean; always: boolean } | null> {
    if (!a.app) {
      await this.ask({ kind: 'confirm', payload: { title: `No app for ${a.scheme}: links`, message: `${a.site || 'This page'} wants to open an app, but nothing on this computer is set up to open ${a.scheme}: links. Install the app, then try again.`, confirm: 'OK', cancel: null } })
      return null
    }
    const r = (await this.ask({
      kind: 'confirm',
      payload: {
        title: `Open ${a.app}?`,
        message: a.site ? `${a.site} wants to open this application.` : `This link opens ${a.app}.`,
        confirm: `Open ${a.app}`,
        cancel: 'Cancel',
        check: a.site && !this.isPrivate ? `Always allow ${a.site} to open links of this type in ${a.app}` : undefined
      }
    })) as boolean | { ok: boolean; checked: boolean } | null
    if (r === true) return { open: true, always: false }
    if (r && typeof r === 'object') return { open: r.ok, always: r.checked }
    return { open: false, always: false }
  }
  recordVisit(_tab: Tab, url: string, title: string): void {
    if (!this.isPrivate) history.recordVisit(url, title)
  }
  updateVisitTitle(url: string, title: string): void {
    if (!this.isPrivate) history.updateTitle(url, title)
  }
  saveFavicon(pageUrl: string, iconUrl: string, ses: Session): Promise<string | undefined> {
    return history.saveFavicon(pageUrl, iconUrl, ses, !this.isPrivate)
  }
  attachView(tab: Tab): void {
    if (!tab.view) return
    this.win.contentView.addChildView(tab.view, 0)
    tab.applyBackground()
  }
  detachView(tab: Tab): void {
    if (tab.view && !this.win.isDestroyed()) this.win.contentView.removeChildView(tab.view)
  }

  // ---------- layout ----------
  /**
   * How wide pages would be without the AI panel. New tabs lay their boards out for this width, so
   * opening or closing the panel only makes widgets a little narrower or wider, never rearranges them.
   */
  pageWidth(): number {
    const c = this.contentRect
    const a = this.aiOpen && this.aiRect && !this.htmlFull ? this.aiRect : null
    if (!a) return Math.round(c.width)
    return Math.round(Math.max(c.x + c.width, a.x + a.width) - Math.min(c.x, a.x))
  }

  private sentPageWidth = 0
  private sendPageWidth(): void {
    const w = this.pageWidth()
    if (w === this.sentPageWidth || w <= 0) return
    this.sentPageWidth = w
    for (const t of this.tabs) if (t.wc && !t.wc.isDestroyed() && t.url.startsWith('vertex://newtab')) send(t.wc, 'pageWidth', w)
    if (this.boardView && !this.boardView.webContents.isDestroyed()) send(this.boardView.webContents, 'pageWidth', w)
  }

  setContentRect(rect: Rect, chromeVisible: boolean, titleBarHeight: number, aiRect: Rect | null = null): void {
    this.contentRect = rect
    this.chromeVisible = chromeVisible
    this.aiRect = aiRect && aiRect.width > 0 && aiRect.height > 0 ? aiRect : null
    const h = Math.max(24, Math.min(80, Math.round(titleBarHeight)))
    if (h !== this.titleBarHeight) {
      this.titleBarHeight = h
      this.applyTitleBar()
    }
    this.layout()
  }

  applyTitleBar(): void {
    if (settings.value.appearance.titleBarButtons !== 'native') return
    const t = this.theme()
    try {
      this.win.setTitleBarOverlay({ color: t.frame, symbolColor: t.tokens.text, height: this.titleBarHeight })
    } catch {
      /* window was created without an overlay */
    }
  }

  private fullBounds(): Rect {
    const [width, height] = this.win.getContentSize()
    return { x: 0, y: 0, width, height }
  }

  layout(): void {
    if (this.win.isDestroyed()) return
    const full = this.fullBounds()
    const r = this.htmlFull ? full : this.contentRect
    const radius = this.htmlFull ? 0 : settings.value.layout.radius
    const placed = new Map<Tab, Rect>()
    const active = this.active
    if (this.htmlFull) placed.set(this.htmlFull, r)
    else if (this.split && active) {
      const L = this.tabs.find((t) => t.id === this.split!.leftId)
      const R = this.tabs.find((t) => t.id === this.split!.rightId)
      if (L && R) {
        if (L.sleeping) L.wake()
        if (R.sleeping) R.wake()
        const gap = 8
        const lw = Math.round((r.width - gap) * this.split.ratio)
        placed.set(L, { x: r.x, y: r.y, width: lw, height: r.height })
        placed.set(R, { x: r.x + lw + gap, y: r.y, width: r.width - lw - gap, height: r.height })
      } else this.split = null
    }
    if (!placed.size && active) placed.set(active, r)
    for (const t of this.tabs) {
      if (!t.view) continue
      const b = placed.get(t)
      if (b && b.width > 0 && b.height > 0) {
        t.view.setBounds(b)
        t.view.setBorderRadius(radius)
        t.view.setVisible(true)
      } else t.view.setVisible(false)
    }
    this.layoutAi(radius)
    this.layoutBoard(radius)
    this.sendPageWidth()
  }

  // ---------- AI panel ----------
  /** AI is switched on, and this isn't a private window (unless private windows are allowed). */
  aiAvailable(): boolean {
    const a = settings.value.ai
    return a.enabled && (!this.isPrivate || a.allowPrivate)
  }

  /** The panel docks opposite a right-hand tab sidebar. */
  aiSide(): 'left' | 'right' {
    return settings.value.layout.tabPosition === 'right' ? 'left' : 'right'
  }

  toggleAi(open = !this.aiOpen): void {
    if (open && !this.aiAvailable()) return
    this.aiOpen = open
    if (!this.isPrivate && settings.value.ai.panelOpen !== open) settings.set('ai.panelOpen', open)
    // Closing: let the page take the panel's space right away instead of leaving a gap until the
    // browser UI reports the new layout (the page then grows once, without a flash of empty space).
    if (!open && this.aiRect && this.contentRect) {
      const c = this.contentRect
      const a = this.aiRect
      const left = Math.min(c.x, a.x)
      this.contentRect = { x: left, y: c.y, width: Math.max(c.x + c.width, a.x + a.width) - left, height: c.height }
    }
    if (open) this.ensureAiView()
    // The chrome draws (or removes) the dock on the next state push and reports where it is.
    this.pushState()
    this.layout()
    if (open) this.focusAi()
    else this.active?.wc?.focus()
  }

  /** Open the AI panel with a question in its box (the Ask widget). It isn't sent. */
  askAi(text: string): void {
    this.toggleAi(true)
    const wc = this.aiView?.webContents
    if (!wc || wc.isDestroyed()) return
    const deliver = () => send(wc, 'ai', { type: 'ask', text })
    if (wc.isLoading()) wc.once('did-finish-load', deliver)
    else deliver()
  }

  focusAi(): void {
    const wc = this.aiView?.webContents
    if (!wc || wc.isDestroyed()) return
    wc.focus()
    send(wc, 'ai', { type: 'focus' })
  }

  private ensureAiView(): WebContentsView {
    if (this.aiView && !this.aiView.webContents.isDestroyed()) return this.aiView
    const view = new WebContentsView({ webPreferences: { ...webPrefs(session.defaultSession, chromePreload()), spellcheck: true } })
    registerUi(view.webContents, 'aipanel')
    // The panel's own surface color, so it never shows a different color before its page paints.
    view.setBackgroundColor(this.theme().tokens.surface)
    view.setVisible(false)
    const wc = view.webContents
    wc.on('before-input-event', (e, input) => {
      if (hooks.onInput?.(this, null, input)) e.preventDefault()
    })
    wc.on('will-navigate', (e) => e.preventDefault())
    wc.setWindowOpenHandler(() => ({ action: 'deny' }))
    wc.on('render-process-gone', () => {
      if (this.aiView === view) this.aiView = null
      if (!this.win.isDestroyed()) this.win.contentView.removeChildView(view)
    })
    this.win.contentView.addChildView(view)
    if (this.overlayVisible) this.win.contentView.addChildView(this.overlay) // popups stay on top
    void wc.loadURL('vertex://aipanel/')
    this.aiView = view
    return view
  }

  // ---------- board on top of the page ----------
  /** Show or hide this window's board over the page (never over the new tab, which is the board). */
  toggleBoard(open = !this.boardOpen): void {
    if (!open) return this.hideBoard()
    if (this.active?.url === NEWTAB_URL && !this.split) return
    clearTimeout(this.boardDrop)
    const view = this.ensureBoardView()
    this.boardOpen = true
    this.win.contentView.addChildView(view)
    if (this.overlayVisible) this.win.contentView.addChildView(this.overlay) // popups stay on top
    this.layout()
    view.webContents.focus()
  }

  hideBoard(): void {
    if (!this.boardOpen) return
    this.boardOpen = false
    this.layout()
    this.active?.wc?.focus()
    // Kept a few minutes so it reopens at once, then let go (unless it's making sound: ambient, metronome).
    clearTimeout(this.boardDrop)
    const drop = () => {
      if (this.boardOpen) return
      if (this.boardView?.webContents.isCurrentlyAudible()) this.boardDrop = setTimeout(drop, 60_000)
      else this.dropBoard()
    }
    this.boardDrop = setTimeout(drop, 5 * 60_000)
  }

  private dropBoard(): void {
    clearTimeout(this.boardDrop)
    this.boardOpen = false
    const view = this.boardView
    this.boardView = null
    if (!view) return
    if (!this.win.isDestroyed()) this.win.contentView.removeChildView(view)
    if (!view.webContents.isDestroyed()) view.webContents.close()
  }

  private ensureBoardView(): WebContentsView {
    if (this.boardView && !this.boardView.webContents.isDestroyed()) return this.boardView
    // The same session a new tab here would use, with the same preload, guards and rules.
    const ses = this.isPrivate ? this.ses : this.sessionForWorkspace(this.workspaceId)
    this.prepareSession(ses)
    const view = new WebContentsView({ webPreferences: webPrefs(ses, preloadPath()) })
    view.setBackgroundColor('#00000000')
    view.setVisible(false)
    const wc = view.webContents
    wc.on('before-input-event', (e, input) => {
      // Ctrl+W closes the board, not the page under it.
      if (input.type === 'keyDown' && input.control && !input.shift && !input.alt && input.key.toLowerCase() === 'w') {
        e.preventDefault()
        return this.hideBoard()
      }
      if (hooks.onInput?.(this, null, input)) e.preventDefault()
    })
    // Links go to a new tab; the board itself never navigates.
    wc.on('will-navigate', (e) => {
      if (e.url.startsWith(BOARD_URL)) return
      e.preventDefault()
      this.openFromBoard(e.url, false)
    })
    wc.on('will-redirect', (e) => e.isMainFrame && e.preventDefault())
    wc.on('will-frame-navigate', guardSubframe)
    wc.setWindowOpenHandler(({ url, disposition }) => {
      this.openFromBoard(url, disposition === 'background-tab')
      return { action: 'deny' }
    })
    wc.on('render-process-gone', () => {
      if (this.boardView !== view) return
      this.boardView = null
      this.boardOpen = false
      if (!this.win.isDestroyed()) this.win.contentView.removeChildView(view)
    })
    this.win.contentView.addChildView(view)
    if (this.overlayVisible) this.win.contentView.addChildView(this.overlay)
    void wc.loadURL(BOARD_URL)
    this.boardView = view
    return view
  }

  /** A link clicked on the board: only web pages and Vertex's own pages, always in a tab. */
  private openFromBoard(url: string, background: boolean): void {
    const verdict = classifyUrl(url)
    if (verdict !== 'web' && verdict !== 'internal') return
    this.newTab(url, { background })
    if (!background) this.hideBoard()
  }

  private layoutBoard(radius: number): void {
    const view = this.boardView
    if (!view || view.webContents.isDestroyed()) return
    const r = this.contentRect
    const show = this.boardOpen && !this.htmlFull && r.width > 0 && r.height > 0
    if (show) {
      view.setBounds({ x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) })
      view.setBorderRadius(radius)
    }
    view.setVisible(show)
  }

  private layoutAi(radius: number): void {
    const view = this.aiView
    if (!view || view.webContents.isDestroyed()) return
    const show = this.aiOpen && !!this.aiRect && !this.htmlFull && this.aiAvailable()
    if (show) {
      view.setBounds(this.aiRect!)
      view.setBorderRadius(radius)
    }
    view.setVisible(show)
  }

  /**
   * Tab switch transition. Pages are native layers that can't fade, so a layer in the theme's
   * background color covers the new page and fades away (~160ms). Nothing is captured, so it's instant.
   */
  private fadeInContent(): void {
    if (this.wsFx?.active || this.htmlFull || this.win.isDestroyed() || this.theme().vars['--dur'] === '0ms') return
    const r = this.contentRect
    if (!r || r.width <= 0 || r.height <= 0) return
    const rgb = this.backgroundColor().replace('#', '').slice(0, 6)
    if (!this.veil) {
      this.veil = new View()
      this.win.contentView.addChildView(this.veil)
    }
    const veil = this.veil
    veil.setBounds({ x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) })
    veil.setBorderRadius(settings.value.layout.radius)
    // Above the pages, below any open popup.
    this.win.contentView.addChildView(veil)
    if (this.overlayVisible) this.win.contentView.addChildView(this.overlay)
    clearInterval(this.veilTimer)
    const start = Date.now()
    const DURATION = 160
    const frame = () => {
      const t = Math.min(1, (Date.now() - start) / DURATION)
      const alpha = Math.round(255 * (1 - t) * (1 - t) * 0.9) // ease-out from 90% cover
      if (this.win.isDestroyed()) return clearInterval(this.veilTimer)
      veil.setBackgroundColor(`#${alpha.toString(16).padStart(2, '0')}${rgb}`)
      veil.setVisible(t < 1)
      if (t >= 1) clearInterval(this.veilTimer)
    }
    frame()
    this.veilTimer = setInterval(frame, 16)
  }

  // ---------- overlay ----------
  overlayIsReady(): void {
    this.markOverlayReady()
  }

  async openOverlay(req: OverlayRequest): Promise<void> {
    await this.overlayReady
    if (this.win.isDestroyed()) return
    // Don't let a menu or palette replace an open question (its answer would be lost).
    if (req.id === undefined && this.askingModal) return
    const bounded = BOUNDED.has(req.kind)
    if (this.overlayVisible && this.overlayBounded !== bounded) this.resolveAll()
    // Updating what's already showing (suggestions while you type): keep its size; the overlay page
    // reports the new size itself, so the box never jumps to a guessed height first.
    const updating = this.overlayVisible && this.overlayOnScreen && this.overlayKind === req.kind && bounded
    this.overlayBounded = bounded
    this.overlayKind = req.kind
    if (bounded) {
      const a = req.anchor ?? { x: 0, y: 0, width: 300, height: 0 }
      const p = (req.payload ?? {}) as { width?: number; height?: number }
      const cur = this.overlay.getBounds()
      const h = updating ? cur.height - OVERLAY_MARGIN * 2 : (p.height ?? 80)
      this.setOverlayBounds(a.x, a.y + a.height, p.width ?? a.width, h)
    } else {
      this.overlay.setBounds(this.fullBounds())
    }
    clearTimeout(this.overlayHideTimer)
    this.win.contentView.addChildView(this.overlay) // move to top
    this.overlayVisible = true
    send(this.overlay.webContents, 'overlay', req)
    // A hidden view shows its last frame for a moment when revealed, so it's revealed only once the
    // overlay page has drawn this content (overlay.shown), with a short fallback.
    if (!this.overlayOnScreen) {
      clearTimeout(this.overlayShowTimer)
      this.overlayShowTimer = setTimeout(() => this.overlayDrawn(), 150)
    }
    if (!bounded) this.overlay.webContents.focus()
  }

  /** The overlay page has drawn what it was sent: reveal it. */
  overlayDrawn(): void {
    clearTimeout(this.overlayShowTimer)
    if (!this.overlayVisible || this.overlayOnScreen || this.win.isDestroyed()) return
    this.overlay.setVisible(true)
    this.overlayOnScreen = true
  }

  /** The overlay page has cleared itself after closing: hide it (its last frame is now empty). */
  overlayCleared(): void {
    clearTimeout(this.overlayHideTimer)
    if (this.overlayVisible || this.win.isDestroyed()) return
    this.overlay.setVisible(false)
    this.overlayOnScreen = false
  }

  private setOverlayBounds(x: number, y: number, w: number, h: number): void {
    const full = this.fullBounds()
    const M = OVERLAY_MARGIN
    const width = Math.min(full.width, Math.round(w + M * 2))
    const height = Math.min(full.height, Math.round(h + M * 2))
    const bx = Math.max(0, Math.min(Math.round(x - M), full.width - width))
    const by = Math.max(0, Math.min(Math.round(y - M), full.height - height))
    this.overlay.setBounds({ x: bx, y: by, width, height })
  }

  resizeOverlay(w: number, h: number): void {
    if (!this.overlayVisible || !this.overlayBounded) return
    if (!this.overlayOnScreen) {
      // First size report of a new popup: place it and reveal it in one step.
      const b = this.overlay.getBounds()
      this.setOverlayBounds(b.x + OVERLAY_MARGIN, b.y + OVERLAY_MARGIN, w, h)
      this.overlayDrawn()
      return
    }
    const b = this.overlay.getBounds()
    this.setOverlayBounds(b.x + OVERLAY_MARGIN, b.y + OVERLAY_MARGIN, w, h)
  }

  /** Show an overlay and wait for its answer (permission prompts, confirms). Closing resolves null. */
  ask(req: OverlayRequest): Promise<unknown> {
    const id = this.overlayNext++
    return new Promise((resolve) => {
      this.overlayWaiters.set(id, resolve)
      void this.openOverlay({ ...req, id })
    })
  }

  resolveOverlay(id: number, value: unknown): void {
    const fn = this.overlayWaiters.get(id)
    this.overlayWaiters.delete(id)
    fn?.(value)
  }

  private resolveAll(): void {
    for (const fn of this.overlayWaiters.values()) fn(null)
    this.overlayWaiters.clear()
  }

  /** A full-window question is waiting for an answer. */
  private get askingModal(): boolean {
    return this.overlayVisible && !this.overlayBounded && this.overlayWaiters.size > 0
  }

  closeTransientOverlay(): void {
    if (!this.askingModal) this.closeOverlay()
  }

  closeOverlay(): void {
    if (!this.overlayVisible) return
    this.overlayVisible = false
    // The overlay page fades full-window popups out (small ones clear at once), then reports
    // overlay.cleared and the view is hidden. Hiding only after it's empty means the next popup
    // never flashes the previous one. The timer is a fallback.
    clearTimeout(this.overlayHideTimer)
    clearTimeout(this.overlayShowTimer)
    if (!this.overlayOnScreen) this.overlay.setVisible(false)
    else this.overlayHideTimer = setTimeout(() => this.overlayCleared(), 400)
    this.resolveAll()
    send(this.overlay.webContents, 'overlay', { kind: 'menu', payload: { close: true } })
    const t = this.active
    if (!this.overlayBounded) {
      if (t && t.url !== NEWTAB_URL) t.wc?.focus()
      else this.win.webContents.focus()
    }
  }

  get overlayOpen(): boolean {
    return this.overlayVisible
  }

  focusChrome(what: 'address' | 'find' | 'passwords'): void {
    this.win.webContents.focus()
    send(this.win.webContents, 'focus', what)
  }

  // ---------- workspaces / modes ----------
/**
   * Switch workspace with the animation (keyboard, menus, sidebar, palette): the page glides out toward
   * where you're going. Falls back to switching at once when motion is reduced, the page can't be
   * captured quickly, or something else is on screen (full screen, split view).
   */
  switchWorkspaceAnimated(id: string): void {
    const list = settings.value.workspaces
    const from = list.findIndex((w) => w.id === this.workspaceId)
    const to = list.findIndex((w) => w.id === id)
    const tab = this.active
    if (to < 0 || id === this.workspaceId) return
    const plain = this.theme().vars['--dur'] === '0ms' || this.htmlFull || this.split || !tab?.wc || tab.sleeping || this.win.isMinimized() || this.contentRect.width <= 0 || this.contentRect.height <= 0
    if (plain) return this.switchWorkspace(id)
    const r = this.contentRect
    let done = false
    const swap = () => {
      if (done) return
      done = true
      this.switchWorkspace(id)
    }
    // Back-to-back switches run one after another, each from where the last one landed.
    this.switching = this.switching.then(async () => {
      if (this.win.isDestroyed()) return
      const played = await this.wsFx.play({
        capture: () => tab.wc!.capturePage(),
        bounds: { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) },
        radius: settings.value.layout.radius,
        dir: to > from ? 1 : -1,
        ms: 300,
        above: this.overlayVisible ? this.overlay : null,
        swap
      })
      if (!played) swap()
    })
  }

  switchWorkspace(id: string, openTab = true): void {
    if (!settings.value.workspaces.some((w) => w.id === id) || id === this.workspaceId) return
    this.dropBoard() // another workspace has other boards, and may have its own session
    this.workspaceId = id
    this.split = null
    if (!this.isPrivate) settings.set('activeWorkspaceId', id)
    const tabs = this.visibleTabs()
    if (openTab) {
      const last = [...tabs].sort((a, b) => b.lastActive - a.lastActive)[0]
      if (last) this.activate(last.id)
      else this.newTab()
    }
    this.applyTheme()
    this.layout()
    this.pushState()
  }

  setZen(on: boolean): void {
    this.zen = on
    this.pushState()
  }

  toggleSplit(): void {
    const active = this.active
    if (!active) return
    if (this.split) {
      this.split = null
    } else {
      const vis = this.visibleTabs()
      let other = vis[vis.indexOf(active) + 1] ?? vis[vis.indexOf(active) - 1]
      if (!other) other = this.newTab(NEWTAB_URL, { background: true })
      this.split = { leftId: active.id, rightId: other.id, ratio: 0.5 }
    }
    this.layout()
    this.pushState()
  }

  updateSplit(patch: { ratio?: number; swap?: boolean; close?: 'left' | 'right' }): void {
    if (!this.split) return
    if (typeof patch.ratio === 'number') this.split.ratio = Math.min(0.85, Math.max(0.15, patch.ratio))
    if (patch.swap) this.split = { ...this.split, leftId: this.split.rightId, rightId: this.split.leftId }
    if (patch.close) {
      const keep = patch.close === 'left' ? this.split.rightId : this.split.leftId
      this.split = null
      this.activate(keep)
    }
    this.layout()
    this.pushState()
  }

  newGroup(tabIds: number[]): string {
    const id = uid('g')
    const accent = ((this.groups.length % 3) + 1) as 1 | 2 | 3
    this.groups.push({ id, name: '', accent, collapsed: false })
    for (const t of this.tabs) if (tabIds.includes(t.id)) t.groupId = id
    // Keep group members together.
    const first = this.tabs.findIndex((t) => t.groupId === id)
    const members = this.tabs.filter((t) => t.groupId === id)
    this.tabs = this.tabs.filter((t) => t.groupId !== id)
    this.tabs.splice(Math.min(first, this.tabs.length), 0, ...members)
    this.pushState()
    return id
  }

  applyTheme(): void {
    if (this.win.isDestroyed()) return
    this.win.setBackgroundColor(this.theme().frame)
    for (const t of this.tabs) t.applyBackground()
    this.aiView?.setBackgroundColor(this.theme().tokens.surface)
    this.applyTitleBar()
  }

  setIcon(dataUrl: string): void {
    if (dataUrl === this.lastIcon) return
    this.lastIcon = dataUrl
    const img = nativeImage.createFromDataURL(dataUrl)
    if (!img.isEmpty()) this.win.setIcon(img)
  }

  // ---------- state ----------
  state(): WindowState & { workspaceId: string; overlayOpen: boolean } {
    return {
      windowId: this.win.id,
      private: this.isPrivate,
      tabs: this.visibleTabs().map((t) => t.state()),
      groups: this.groups,
      activeTabId: this.activeId,
      split: this.split,
      zen: this.zen,
      maximized: this.win.isMaximized(),
      fullscreen: this.win.isFullScreen() || !!this.htmlFull,
      findOpen: false,
      workspaceId: this.workspaceId,
      overlayOpen: this.overlayVisible,
      ai: { open: this.aiOpen && this.aiAvailable(), available: this.aiAvailable(), side: this.aiSide() }
    }
  }

  pushState(): void {
    if (this.stateTimer) return
    this.stateTimer = setTimeout(() => {
      this.stateTimer = null
      if (this.win.isDestroyed()) return
      send(this.win.webContents, 'window', this.state())
      // Groups that lost all tabs disappear.
      this.groups = this.groups.filter((g) => this.tabs.some((t) => t.groupId === g.id))
      const t = this.active
      this.win.setTitle(t ? `${t.title} — Vertex${this.isPrivate ? ' (Private)' : ''}` : 'Vertex')
      if (this.aiView) hooks.onAiState?.(this)
    }, 16)
  }

  serialize(): SavedWindow | null {
    if (this.isPrivate || this.win.isDestroyed()) return null
    const tabs = this.tabs.filter((t) => !t.url.startsWith('data:'))
    return {
      bounds: this.win.getNormalBounds(),
      maximized: this.win.isMaximized(),
      workspaceId: this.workspaceId,
      activeIndex: Math.max(0, tabs.findIndex((t) => t.id === this.activeId)),
      groups: this.groups,
      tabs: tabs.map((t) => ({ url: t.url, title: t.title, pinned: t.pinned, groupId: t.groupId, workspaceId: t.workspaceId, history: t.historySnapshot() }))
    }
  }

  private onClosed(): void {
    clearInterval(this.veilTimer)
    this.wsFx.destroy()
    clearTimeout(this.overlayHideTimer)
    clearTimeout(this.overlayShowTimer)
    BrowserWin.all.delete(this)
    if (BrowserWin.lastFocused === this) BrowserWin.lastFocused = [...BrowserWin.all].pop() ?? null
    this.resolveAll()
    // Close every page this window owned; a page left open keeps its renderer (and the app) alive.
    for (const t of this.tabs) {
      try {
        t.destroy()
      } catch (err) {
        console.error('tab cleanup failed', err)
      }
    }
    this.tabs = []
    if (!this.overlay.webContents.isDestroyed()) this.overlay.webContents.close()
    if (this.aiView && !this.aiView.webContents.isDestroyed()) this.aiView.webContents.close()
    this.aiView = null
    this.dropBoard()
    if (this.isPrivate) void this.ses.clearStorageData().then(() => this.ses.clearCache())
    hooks.onWindowClosed?.(this)
  }
}
