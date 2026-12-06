// One browser tab = one WebContentsView (or none while sleeping).
import { app, WebContentsView, type NavigationEntry, type Session, type WebContents } from 'electron'
import path from 'node:path'
import { classifyUrl, hostOf, isInternalUrl, NEWTAB_URL } from '@shared/url'
import { sameExtension } from '@shared/extensions'
import type { TabState } from '@shared/types'
import { guardNavigation, webPrefs } from './security'
import { settings } from './settings'
import { isFocusBlocked } from './widgets/focusblock'
import { hooks } from './hooks'
import { DROP_LINKS_CHANNEL } from '@shared/ipc'

let nextId = 1

/** Frames inside a page (tabs and the board overlay): which addresses they may go to. */
export function guardSubframe(e: Electron.Event<Electron.WebContentsWillFrameNavigateEventParams>): void {
  if (e.isMainFrame) return
  // Widget boxes: the new tab may load vertex://widgetbox in a frame; a box never navigates away.
  if (e.frame?.url.startsWith('vertex://widgetbox')) return e.preventDefault()
  if (/^vertex:\/\/widgetbox\/(\?|$)/.test(e.url)) {
    if (!e.frame?.parent?.url.startsWith('vertex://newtab')) e.preventDefault()
    return
  }
  const target = classifyUrl(e.url)
  if (target === 'internal' || target === 'file' || target === 'blocked') e.preventDefault()
}

export interface TabHost {
  readonly isPrivate: boolean
  onTabChanged(tab: Tab): void
  onTabOpenRequest(url: string, opts: { background: boolean; opener: Tab; webContents?: WebContents }): Tab | null
  onInput(tab: Tab, input: Electron.Input): boolean
  onContextMenu(tab: Tab, params: Electron.ContextMenuParams): void
  onHtmlFullscreen(tab: Tab, on: boolean): void
  onFindResult(tab: Tab, result: Electron.Result): void
  /** A link meant for another app: ask, then open it (see openExternalSafely). */
  openApp(url: string, fromUrl: string): void
  recordVisit(tab: Tab, url: string, title: string): void
  updateVisitTitle(url: string, title: string): void
  saveFavicon(pageUrl: string, iconUrl: string, ses: Session): Promise<string | undefined>
  attachView(tab: Tab): void
  detachView(tab: Tab): void
  backgroundColor(): string
  closeTab(tab: Tab): void
}

export const preloadPath = () => path.join(__dirname, '../preload/internal.js')

const FORCE_DARK_CSS = `html{filter:invert(0.92) hue-rotate(180deg)!important;background:#fff!important}
img,video,picture,canvas,iframe,svg image,[style*="background-image"]{filter:invert(1) hue-rotate(180deg)!important}`

export class Tab {
  readonly id = nextId++
  view: WebContentsView | null = null
  title = 'New tab'
  url = NEWTAB_URL
  favicon?: string
  loading = false
  progress = 0
  pinned = false
  muted = false
  audible = false
  /** When this tab last stopped (or started) playing sound; media controls look at recent ones. */
  lastAudibleAt = 0
  groupId?: string
  blocked = 0
  error?: string
  crashed = false
  lastActive = Date.now()
  thumbnail?: string
  workspaceId: string
  login?: { form: boolean; saved: number }
  private loginTimer?: ReturnType<typeof setTimeout>
  readonly ses: Session
  private savedHistory?: { entries: NavigationEntry[]; index: number }
  private cssKeys: string[] = []
  private host: TabHost

  constructor(host: TabHost, opts: { ses: Session; url?: string; workspaceId: string; sleeping?: boolean; title?: string; history?: { entries: NavigationEntry[]; index: number }; webContents?: WebContents }) {
    this.host = host
    this.ses = opts.ses
    this.workspaceId = opts.workspaceId
    if (opts.url) this.url = opts.url
    if (opts.title) this.title = opts.title
    this.savedHistory = opts.history
    if (opts.sleeping) return
    this.createView(opts.webContents)
    if (!opts.webContents) this.restoreOrLoad()
  }

  get wc(): WebContents | null {
    // A destroyed page leaves its view without webContents.
    const wc = this.view?.webContents as WebContents | undefined
    return wc && !wc.isDestroyed() ? wc : null
  }
  get sleeping(): boolean {
    return !this.view
  }

  /** In a private window (records nothing). */
  get isPrivate(): boolean {
    return this.host.isPrivate
  }

  setHost(host: TabHost): void {
    this.host = host
    hooks.onTabView?.(this)
  }

  private restoreOrLoad(): void {
    const wc = this.wc!
    if (this.savedHistory && this.savedHistory.entries.length) {
      const { entries, index } = this.savedHistory
      this.savedHistory = undefined
      wc.navigationHistory.restore({ entries, index: Math.min(index, entries.length - 1) }).catch(() => {})
    } else {
      this.load(this.url)
    }
  }

  private createView(existing?: WebContents): void {
    const prefs = webPrefs(this.ses, preloadPath())
    this.view = new WebContentsView(existing ? { webPreferences: prefs, webContents: existing } : { webPreferences: prefs })
    this.applyBackground()
    this.view.setVisible(false)
    this.host.attachView(this)
    this.wire(this.view.webContents)
    this.view.webContents.setAudioMuted(this.muted)
    hooks.onTabView?.(this)
  }

  /** Navigate to a URL that the user (or the browser) asked for. */
  load(url: string): void {
    const wc = this.wc
    if (!wc) {
      this.url = url
      this.wake()
      return
    }
    const verdict = classifyUrl(url)
    if (verdict === 'blocked') return
    if (verdict === 'external') {
      this.host.openApp(url, '')
      return
    }
    if (this.isSiteBlocked(url)) return this.showBlocked(url)
    this.error = undefined
    this.crashed = false
    this.url = url
    wc.loadURL(url).catch(() => {})
    this.host.onTabChanged(this)
  }

  private isSiteBlocked(url: string): boolean {
    const h = hostOf(url)
    return !!h && (!!settings.value.sites[h]?.blocked || isFocusBlocked(h))
  }

  private showErrorPage(url: string, title: string, message: string): void {
    const s = this.host.backgroundColor()
    const dark = parseInt(s.slice(1, 3), 16) < 128
    const fg = dark ? '#EDEBE3' : '#000000'
    const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
    const html = `<!doctype html><meta charset="utf-8"><title>${esc(title)}</title><style>body{background:${s};color:${fg};font:15px/1.6 ui-monospace,monospace;display:grid;place-items:center;height:100vh;margin:0}main{max-width:520px;padding:24px}h1{font-size:20px;font-weight:500}p{opacity:.7;word-break:break-all}</style><main><h1>${esc(title)}</h1><p>${esc(message)}</p><p>${esc(url)}</p></main>`
    this.error = title
    this.wc?.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html)).catch(() => {})
    this.url = url
    this.host.onTabChanged(this)
  }

  private showBlocked(url: string): void {
    this.showErrorPage(url, 'This site is blocked', `You blocked ${hostOf(url)} in Vertex settings (Settings → Advanced → Site settings).`)
  }

  private wire(wc: WebContents): void {
    const changed = () => this.host.onTabChanged(this)

    wc.on('did-start-loading', () => {
      this.loading = true
      this.progress = 0.08
      changed()
    })
    wc.on('did-start-navigation', (d) => {
      if (d.isMainFrame && !d.isSameDocument) {
        this.progress = Math.max(this.progress, 0.2)
        changed()
      }
    })
    wc.on('dom-ready', () => {
      this.progress = Math.max(this.progress, 0.7)
      this.applySiteSettings()
      changed()
    })
    wc.on('did-stop-loading', () => {
      this.loading = false
      this.progress = 1
      changed()
    })
    wc.on('did-finish-load', () => hooks.onPageLoaded?.(this))
    wc.on('did-navigate', (_e, url) => this.onNavigated(url))
    wc.on('did-navigate-in-page', (_e, url, isMainFrame) => {
      if (!isMainFrame) return
      this.onNavigated(url, true)
      // Single-page apps swap in sign-in forms without a load; look again once it settles.
      clearTimeout(this.loginTimer)
      this.loginTimer = setTimeout(() => hooks.onPageLoaded?.(this), 900)
    })
    wc.on('page-title-updated', (_e, title) => {
      if (this.error) return
      this.title = title
      this.host.updateVisitTitle(this.url, title)
      changed()
    })
    wc.on('page-favicon-updated', async (_e, icons) => {
      const icon = icons.find((i) => /^(https?|data):/.test(i))
      if (!icon) return
      const data = await this.host.saveFavicon(this.url, icon, wc.session).catch(() => undefined)
      if (data) {
        this.favicon = data
        changed()
      }
    })
    wc.on('did-fail-load', (_e, code, desc, validatedURL, isMainFrame) => {
      if (!isMainFrame || code === -3 /* aborted */) return
      if (!app.isPackaged) console.warn('[tab] load failed', code, desc, validatedURL)
      this.loading = false
      this.showErrorPage(validatedURL, 'This page couldn’t load', `${desc} (${code})`)
    })
    wc.on('render-process-gone', (_e, details) => {
      if (details.reason === 'clean-exit') return
      this.crashed = true
      this.loading = false
      changed()
    })
    wc.on('audio-state-changed', (e) => {
      this.audible = e.audible
      this.lastAudibleAt = Date.now()
      changed()
    })
    wc.on('zoom-changed', (_e, dir) => {
      const z = Math.min(5, Math.max(0.25, wc.getZoomFactor() + (dir === 'in' ? 0.1 : -0.1)))
      this.setZoom(z)
    })
    wc.on('before-input-event', (e, input) => {
      if (this.host.onInput(this, input)) e.preventDefault()
    })
    wc.on('context-menu', (_e, params) => this.host.onContextMenu(this, params))
    wc.on('enter-html-full-screen', () => this.host.onHtmlFullscreen(this, true))
    wc.on('leave-html-full-screen', () => this.host.onHtmlFullscreen(this, false))
    wc.on('found-in-page', (_e, result) => this.host.onFindResult(this, result))

    // Navigation guards (renderer-initiated navigations only; user-typed URLs go through load()).
    const guard = (e: Electron.Event<Electron.WebContentsWillNavigateEventParams>) => {
      const from = wc.getURL()
      if (!guardNavigation(from, e.url, e.isMainFrame, false)) {
        e.preventDefault()
        if (classifyUrl(e.url) === 'external') this.host.openApp(e.url, from)
        return
      }
      if (e.isMainFrame && this.isSiteBlocked(e.url)) {
        e.preventDefault()
        this.showBlocked(e.url)
      }
    }
    wc.on('will-navigate', guard)
    wc.on('will-frame-navigate', guardSubframe)
    // Links dropped on the page open as new tabs next to this one, the first in front (web addresses only).
    wc.ipc.on(DROP_LINKS_CHANNEL, (e, urls: unknown) => {
      if (e.senderFrame !== wc.mainFrame || !Array.isArray(urls)) return
      const list = urls
        .slice(0, 20)
        .filter((u): u is string => typeof u === 'string' && u.length <= 8192)
        .flatMap((u) => {
          try {
            const p = new URL(u.trim())
            return p.protocol === 'http:' || p.protocol === 'https:' ? [p.href] : []
          } catch {
            return []
          }
        })
      // Each opens right after this tab, so go last to first to keep their order.
      for (let i = list.length - 1; i >= 0; i--) this.host.onTabOpenRequest(list[i], { background: i > 0, opener: this })
    })
    wc.on('will-redirect', (e) => {
      const target = classifyUrl(e.url)
      if (target === 'internal' || target === 'file' || target === 'blocked') e.preventDefault()
    })

    wc.setWindowOpenHandler(({ url, disposition, features }) => {
      const verdict = classifyUrl(url)
      const fromInternal = isInternalUrl(wc.getURL())
      if (verdict === 'external') {
        this.host.openApp(url, wc.getURL())
        return { action: 'deny' }
      }
      if (verdict === 'blocked' || verdict === 'file' || (verdict === 'internal' && !fromInternal)) return { action: 'deny' }
      if (verdict === 'extension') {
        // Only an extension's own pages may open more of its pages.
        if (sameExtension(url, wc.getURL())) this.host.onTabOpenRequest(url, { background: disposition === 'background-tab', opener: this })
        return { action: 'deny' }
      }
      if (verdict === 'internal') {
        this.host.onTabOpenRequest(url, { background: disposition === 'background-tab', opener: this })
        return { action: 'deny' }
      }
      // Small popups (sign-in windows) open as a locked-down popup window; everything else as a tab.
      if (disposition === 'new-window' && features && /width|height|popup/i.test(features)) {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            autoHideMenuBar: true,
            backgroundColor: this.host.backgroundColor(),
            webPreferences: { ...webPrefs(this.ses, preloadPath()) }
          }
        }
      }
      return {
        action: 'allow',
        createWindow: (options) => {
          const tab = this.host.onTabOpenRequest(url, {
            background: disposition === 'background-tab',
            opener: this,
            webContents: (options as { webContents?: WebContents }).webContents
          })
          if (!tab?.wc) throw new Error('Tab could not be created')
          return tab.wc
        }
      }
    })
    wc.on('did-create-window', (child) => {
      // Popup windows get the same protections.
      child.webContents.on('will-navigate', (e) => {
        if (!guardNavigation(child.webContents.getURL(), e.url, e.isMainFrame, false)) e.preventDefault()
      })
      child.webContents.setWindowOpenHandler(({ url }) => {
        if (classifyUrl(url) === 'web') this.host.onTabOpenRequest(url, { background: false, opener: this })
        return { action: 'deny' }
      })
    })
  }

  /**
   * What shows behind the page where it doesn't paint its own background. Web pages get white, like
   * Chrome (a page that sets dark text but no background would otherwise sit on the dark theme and
   * be unreadable); Vertex's own pages get the theme color so they don't flash white.
   */
  applyBackground(): void {
    const own = this.url.startsWith('vertex:') || this.url.startsWith('data:')
    this.view?.setBackgroundColor(own ? this.host.backgroundColor() : '#FFFFFF')
  }

  private onNavigated(url: string, inPage = false): void {
    if (url.startsWith('data:') && this.error) return // keep showing the failed URL
    this.error = undefined
    this.url = url
    if (!inPage) this.applyBackground()
    const wc = this.wc
    if (!inPage) {
      this.favicon = undefined
      this.blocked = 0
      this.login = undefined
      if (wc) {
        const z = settings.value.sites[hostOf(url)]?.zoom
        wc.setZoomFactor(z ?? 1)
      }
    }
    if (wc) this.title = wc.getTitle() || this.title
    if (/^https?:/.test(url)) this.host.recordVisit(this, url, this.title)
    this.host.onTabChanged(this)
  }

  /** Per-site custom CSS and forced dark mode. */
  async applySiteSettings(): Promise<void> {
    const wc = this.wc
    if (!wc) return
    for (const k of this.cssKeys) await wc.removeInsertedCSS(k).catch(() => {})
    this.cssKeys = []
    const site = settings.value.sites[hostOf(this.url)]
    if (!site || !/^https?:/.test(this.url)) return
    if (site.forceDark) this.cssKeys.push(await wc.insertCSS(FORCE_DARK_CSS))
    if (site.css) this.cssKeys.push(await wc.insertCSS(site.css))
  }

  setZoom(z: number): void {
    const wc = this.wc
    if (!wc) return
    const zoom = Math.round(Math.min(5, Math.max(0.25, z)) * 100) / 100
    wc.setZoomFactor(zoom)
    const h = hostOf(this.url)
    if (h && /^https?:/.test(this.url)) {
      const cur = settings.value.sites[h] ?? {}
      settings.set(`sites`, { ...settings.value.sites, [h]: { ...cur, zoom: zoom === 1 ? undefined : zoom } })
    }
    this.host.onTabChanged(this)
  }

  setMuted(m: boolean): void {
    this.muted = m
    this.wc?.setAudioMuted(m)
    this.host.onTabChanged(this)
  }

  async captureThumbnail(): Promise<void> {
    const wc = this.wc
    if (!wc || !this.view?.getVisible()) return
    try {
      const img = await wc.capturePage(undefined, { stayHidden: true })
      if (!img.isEmpty()) this.thumbnail = img.resize({ width: 320, quality: 'good' }).toDataURL()
    } catch {
      /* ignore */
    }
  }

  /** Free memory: destroy the page but keep its history so waking restores it exactly. */
  sleep(): void {
    const wc = this.wc
    if (!wc || this.audible) return
    try {
      const entries = wc.navigationHistory.getAllEntries()
      this.savedHistory = { entries, index: wc.navigationHistory.getActiveIndex() }
    } catch {
      this.savedHistory = undefined
    }
    this.destroyView()
    this.host.onTabChanged(this)
  }

  wake(): void {
    if (this.view) return
    this.createView()
    this.restoreOrLoad()
    this.host.onTabChanged(this)
  }

  historySnapshot(): { entries: NavigationEntry[]; index: number } | undefined {
    const wc = this.wc
    if (!wc) return this.savedHistory
    try {
      const entries = wc.navigationHistory.getAllEntries().slice(-25).map((e) => ({ url: e.url, title: e.title }))
      return { entries, index: Math.min(wc.navigationHistory.getActiveIndex(), entries.length - 1) }
    } catch {
      return undefined
    }
  }

  private destroyView(): void {
    if (!this.view) return
    this.host.detachView(this)
    const wc = this.view.webContents
    this.view = null
    if (!wc.isDestroyed()) wc.close()
  }

  destroy(): void {
    hooks.onTabDestroyed?.(this.id)
    this.destroyView()
  }

  secureState(): TabState['secure'] {
    if (this.url.startsWith('vertex:')) return 'internal'
    if (this.url.startsWith('file:')) return 'file'
    if (this.url.startsWith('https:') || this.url.startsWith('chrome-extension:')) return 'secure'
    return 'insecure'
  }

  state(): TabState {
    const wc = this.wc
    return {
      id: this.id,
      title: this.title,
      url: this.url,
      favicon: this.favicon,
      loading: this.loading,
      progress: this.progress,
      canGoBack: wc ? wc.navigationHistory.canGoBack() : (this.savedHistory?.index ?? 0) > 0,
      canGoForward: wc ? wc.navigationHistory.canGoForward() : false,
      pinned: this.pinned,
      muted: this.muted,
      audible: this.audible,
      sleeping: this.sleeping,
      groupId: this.groupId,
      blocked: this.blocked,
      zoom: wc ? wc.getZoomFactor() : 1,
      secure: this.secureState(),
      error: this.error,
      crashed: this.crashed,
      workspaceId: this.workspaceId,
      login: this.login
    }
  }
}
