// Browser chrome renderer: title bar, tabs, toolbar, address bar, bookmarks bar, find bar.
import { vx } from '../common/vx'
import { bootTheme, type ThemeState } from '../common/theme'
import { h, clear, debounce } from '../common/dom'
import { icons } from '../common/icons'
import { faviconEl } from '../common/favicon'
import { logoSvg } from '@shared/logo'
import { displayUrl, hostOf, NEWTAB_URL } from '@shared/url'
import type { ResolvedTheme } from '@shared/theme'
import type { BookmarkNode, DownloadItemState, Suggestion, TabGroup, TabState, ToolbarButton, WindowState } from '@shared/types'
import type { MenuItem, Rect, UpdateStatus } from '@shared/ipc'

/** Clears the workspace slide-in class. */
let wsInTimer: ReturnType<typeof setTimeout> | undefined

/** Version of a downloaded update, waiting for a restart. */
let updateReady: string | null = null

type WinState = WindowState & { workspaceId: string; overlayOpen: boolean }

let st: ThemeState
let theme: ResolvedTheme
let win: WinState = {
  windowId: 0, private: false, tabs: [], groups: [], activeTabId: null, split: null, zen: false, maximized: false, fullscreen: false, findOpen: false, workspaceId: 'default', overlayOpen: false
}
let bookmarkTree: BookmarkNode | null = null
let downloads: DownloadItemState[] = []
let layoutKey = ''
let zoomCal = 1 // CSS px -> DIP factor for getBoundingClientRect
const app = document.getElementById('app')!

// persistent elements
const addressInput = h('input', { type: 'text', spellcheck: 'false', placeholder: 'Search or enter address', 'aria-label': 'Address bar' }) as HTMLInputElement
const address = h('div.address')
const siteBtn = h('button.icon-btn.site', { title: 'Site information', 'aria-label': 'Site information' })
const starBtn = h('button.icon-btn.star', { title: 'Bookmark this page (Ctrl+D)', 'aria-label': 'Bookmark this page' })
const zoomChip = h('button.chip', { title: 'Reset zoom' })
const crashChip = h('button.chip', { title: 'Reload' }, 'Tab crashed — reload')
const loadbar = h('div.loadbar', h('div.line'))
const content = h('div.content')
const contentWrap = h('div.content-wrap', content)
const findInput = h('input.input', { placeholder: 'Find in page', 'aria-label': 'Find in page' }) as HTMLInputElement
const findCount = h('span.count')
const findbar = h(
  'div.findbar',
  findInput,
  findCount,
  h('button.icon-btn', { title: 'Previous (Shift+Enter)', html: icons.chevronUp, onclick: () => runFind(false, true) }),
  h('button.icon-btn', { title: 'Next (Enter)', html: icons.chevronDown, onclick: () => runFind(true, true) }),
  h('div', { style: 'flex:1' }),
  h('button.icon-btn', { title: 'Close (Esc)', html: icons.close, onclick: () => closeFind() })
)
let findOpen = false
const tabEls = new Map<number, HTMLElement>()

const readerBtn = h('button.icon-btn.reader', { title: 'Reader mode (F9)', 'aria-label': 'Reader mode', html: icons.book })
const keyBtn = h('button.icon-btn.key', { title: 'Passwords for this site', 'aria-label': 'Passwords for this site', html: icons.key })

address.append(siteBtn, addressInput, zoomChip, crashChip, keyBtn, readerBtn, starBtn)

const active = (): TabState | undefined => win.tabs.find((t) => t.id === win.activeTabId)
const groupColor = (g: TabGroup) => `var(--accent-${g.accent})`

// ---------- helpers ----------
function calibrateZoom(): void {
  const probe = h('div', { style: 'position:fixed;left:0;top:0;width:100px;height:100px;visibility:hidden' })
  document.body.appendChild(probe)
  const w = probe.getBoundingClientRect().width
  probe.remove()
  const scale = st.settings.appearance.uiScale
  // If rects already include zoom, w = 100*scale; otherwise w = 100.
  zoomCal = Math.abs(w - 100 * scale) < 1 ? 1 : scale
}

function dip(r: DOMRect): Rect {
  return { x: r.x * zoomCal, y: r.y * zoomCal, width: r.width * zoomCal, height: r.height * zoomCal }
}

function anchorOf(el: Element): Rect {
  return dip(el.getBoundingClientRect())
}

function openMenu(el: Element | Rect, menu: string, items: MenuItem[], context?: unknown): void {
  const anchor = el instanceof Element ? anchorOf(el) : el
  void vx.invoke('overlay.open', { kind: 'menu', anchor, payload: { menu, items, context } })
}

// ---------- content rect reporting ----------
const reportLayout = () => {
  const r = content.getBoundingClientRect()
  const tb = app.querySelector('.titlebar')?.getBoundingClientRect()
  // The AI panel is its own view; main places it over this slot.
  const slot = aiDock.isConnected ? aiSlot.getBoundingClientRect() : null
  const ai = slot && slot.width > 0 && slot.height > 0 ? dip(slot) : null
  void vx.invoke('layout.content', dip(r), !win.zen, tb ? tb.height * zoomCal : 40, ai)
}

// ---------- AI panel dock ----------
const aiSlot = h('div.ai-slot')
const aiResizer = h('div.resizer', { title: 'Drag to resize' })
const aiDock = h('aside.ai-dock', aiSlot, aiResizer)
aiResizer.addEventListener('pointerdown', (e) => {
  aiResizer.setPointerCapture(e.pointerId)
  const start = e.clientX
  const w0 = st.settings.ai.panelWidth
  const sign = win.ai?.side === 'left' ? 1 : -1
  const width = (ev: PointerEvent) => Math.round(Math.max(300, Math.min(720, w0 + (ev.clientX - start) * sign)))
  const move = (ev: PointerEvent) => app.style.setProperty('--ai-w', `${width(ev)}px`)
  const up = (ev: PointerEvent) => {
    aiResizer.removeEventListener('pointermove', move)
    void vx.invoke('settings.set', 'ai.panelWidth', width(ev))
  }
  aiResizer.addEventListener('pointermove', move)
  aiResizer.addEventListener('pointerup', up, { once: true })
})
new ResizeObserver(() => reportLayout()).observe(aiSlot)
const ro = new ResizeObserver(() => reportLayout())
ro.observe(content)
window.addEventListener('resize', reportLayout)

// ---------- title bar caption area ----------
function captionReserve(): number {
  if (st.settings.appearance.titleBarButtons !== 'native') return 0
  const wco = (navigator as Navigator & { windowControlsOverlay?: { visible: boolean; getTitlebarAreaRect(): DOMRect } }).windowControlsOverlay
  if (wco?.visible) {
    const r = wco.getTitlebarAreaRect()
    return Math.max(0, window.innerWidth - (r.x + r.width)) / (zoomCal === 1 ? st.settings.appearance.uiScale : 1) + 4
  }
  return 142
}

// ---------- skeleton ----------
function build(): void {
  const s = st.settings
  const L = s.layout
  clear(app)
  tabEls.clear()
  leaving.clear()
  tabsRendered = false // a rebuilt strip shouldn't animate every tab in
  tabInk.classList.remove('ready')
  app.className = ''
  app.classList.toggle('zen', win.zen)
  app.classList.toggle('fullscreen', win.fullscreen)
  app.classList.toggle('private', win.private)
  app.style.setProperty('--sidebar-w', `${L.sidebarWidth}px`)
  app.style.setProperty('--content-inset', win.zen || win.fullscreen ? '0px' : '8px')

  const titlebar = h('div.titlebar')
  const logo = h('div.logo.no-drag', { title: 'Vertex — command palette (Ctrl+K)', onclick: () => vx.invoke('action.run', 'palette.open') })
  logo.innerHTML = logoSvg(theme.accents.accents, { size: 18 })
  titlebar.append(logo)
  if (win.private) titlebar.append(h('span.private-pill', { html: icons.private + '<span>Private</span>' }))
  if (s.workspaces.length > 1 && (L.tabPosition === 'top' || L.tabPosition === 'hidden')) {
    const ws = s.workspaces.find((w) => w.id === win.workspaceId)
    titlebar.append(h('button.ws-name.no-drag', { style: 'border:0;background:transparent;cursor:pointer', title: 'Switch workspace', onclick: (e: MouseEvent) => openWorkspaces(e.currentTarget as Element) }, ws?.name ?? ''))
  }
  if (L.tabPosition === 'top' || L.tabPosition === 'hidden') {
    const tabs = h('div.tabs', { role: 'tablist' })
    if (L.tabPosition === 'hidden') tabs.classList.add('hidden-mode')
    titlebar.append(tabs)
  }
  if (L.addressBar === 'merged') titlebar.append(buildToolbar('merged'))
  titlebar.append(h('div.spacer', { ondblclick: () => vx.invoke('window.control', 'maximize') }))
  if (s.appearance.titleBarButtons === 'custom') {
    titlebar.append(
      h(
        'div.caption',
        h('button', { title: 'Minimize', 'aria-label': 'Minimize', html: icons.minimize, onclick: () => vx.invoke('window.control', 'minimize') }),
        h('button.max', { title: 'Maximize', 'aria-label': 'Maximize', html: win.maximized ? icons.restore : icons.maximize, onclick: () => vx.invoke('window.control', 'maximize') }),
        h('button.close', { title: 'Close', 'aria-label': 'Close', html: icons.close, onclick: () => vx.invoke('window.control', 'close') })
      )
    )
  } else titlebar.style.paddingRight = `${captionReserve()}px`
  app.append(titlebar)

  if (L.addressBar === 'top') app.append(buildToolbar('top'))
  if (L.bookmarksBar) app.append(h('div.bookmarks-bar'))
  if (L.tabPosition === 'left' || L.tabPosition === 'right') app.append(buildSidebar(L.tabPosition))
  app.append(contentWrap)
  app.style.setProperty('--ai-w', `${s.ai.panelWidth}px`)
  if (win.ai?.open) {
    aiDock.className = `ai-dock ${win.ai.side}`
    app.append(aiDock)
  }
  if (findOpen) app.append(findbar)
  if (L.addressBar === 'bottom') app.append(buildToolbar('bottom'))
  const edge = h('div.zen-edge', { onmouseenter: () => revealZen() })
  app.append(edge)
  update()
  requestAnimationFrame(reportLayout)
}

function buildToolbar(mode: 'top' | 'bottom' | 'merged'): HTMLElement {
  const bar = h(`div.toolbar.${mode}`)
  const order: ToolbarButton[] = st.settings.layout.toolbar.includes('address') ? st.settings.layout.toolbar : [...st.settings.layout.toolbar, 'address']
  const btn = (name: string, icon: string, title: string, onclick: (e: MouseEvent) => void) =>
    h(`button.icon-btn.tb-btn.tb-${name}`, { title, 'aria-label': title, html: icon, onclick })
  for (const b of order) {
    switch (b) {
      case 'back':
        bar.append(btn('back', icons.back, 'Back (Alt+Left)', () => nav('back')))
        break
      case 'forward':
        bar.append(btn('forward', icons.forward, 'Forward (Alt+Right)', () => nav('forward')))
        break
      case 'reload':
        bar.append(btn('reload', icons.reload, 'Reload (Ctrl+R)', () => nav(active()?.loading ? 'stop' : 'reload')))
        break
      case 'home':
        bar.append(btn('home', icons.home, 'Home', () => vx.invoke('action.run', 'nav.home')))
        break
      case 'address':
        bar.append(address)
        // Extension buttons (Chrome Web Store extensions) and their menu; never in private windows.
        if (st.settings.extensions.enabled && !win.private && customElements.get('browser-action-list')) {
          const list = document.createElement('browser-action-list')
          list.setAttribute('alignment', mode === 'bottom' ? 'top left' : 'bottom left')
          list.className = 'ext-actions'
          bar.append(
            list,
            btn('extensions', icons.puzzle, 'Extensions', async (e) => {
              const el = e.currentTarget as Element
              openMenu(el, 'extensions', await vx.invoke('extensions.menu'))
            })
          )
        }
        break
      case 'bookmark':
        bar.append(btn('bookmarks', icons.star, 'Bookmarks', () => vx.invoke('action.run', 'open.bookmarks')))
        break
      case 'downloads':
        bar.append(btn('downloads', icons.download, 'Downloads (Ctrl+J)', (e) => void vx.invoke('overlay.open', { kind: 'downloads', anchor: anchorOf(e.currentTarget as Element) })))
        break
      case 'adblock':
        bar.append(btn('adblock', icons.shield, 'Ad blocking', (e) => openSiteInfo(e.currentTarget as Element)))
        break
      case 'split':
        bar.append(btn('split', icons.split, 'Split view (Ctrl+\\)', () => vx.invoke('action.run', 'view.split')))
        break
      case 'workspaces':
        bar.append(btn('workspaces', icons.layers, 'Workspaces', (e) => openWorkspaces(e.currentTarget as Element)))
        break
      case 'zen':
        bar.append(btn('zen', icons.zen, 'Zen mode', () => vx.invoke('action.run', 'view.zen')))
        break
      case 'settings':
        bar.append(btn('settings', icons.settings, 'Settings', () => vx.invoke('action.run', 'open.settings')))
        break
      case 'menu':
        bar.append(markUpdate(btn('menu', icons.more, 'Menu', (e) => openMainMenu(e.currentTarget as Element))))
        break
      case 'ai':
        if (st.settings.ai.enabled) bar.append(btn('ai', icons.sparkle, 'AI panel (Ctrl+Shift+A)', () => vx.invoke('action.run', 'ai.panel')))
        break
    }
  }
  if (mode !== 'merged') bar.append(loadbar)
  else address.append(loadbar)
  return bar
}

function buildSidebar(side: 'left' | 'right'): HTMLElement {
  const sb = h(`aside.sidebar.${side}`, h('div.pinned-grid'), h('div.vtabs', { role: 'tablist', 'aria-orientation': 'vertical' }))
  sb.append(h('button.new-vtab', { onclick: () => vx.invoke('action.run', 'tab.new') }, h('span', { html: icons.plus }), 'New tab'))
  if (st.settings.workspaces.length > 1) {
    const sw = h('div.ws-switch')
    for (const ws of st.settings.workspaces) {
      sw.append(h('button', { class: ws.id === win.workspaceId ? 'on' : '', onclick: () => vx.invoke('action.run', 'workspace.switch', ws.id) }, ws.name))
    }
    sb.append(sw)
  }
  const res = h('div.resizer', { title: 'Drag to resize' })
  res.addEventListener('pointerdown', (e) => {
    res.setPointerCapture(e.pointerId)
    const start = e.clientX
    const w0 = st.settings.layout.sidebarWidth
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - start) * (side === 'left' ? 1 : -1)
      app.style.setProperty('--sidebar-w', `${Math.max(160, Math.min(480, w0 + dx))}px`)
    }
    const up = (ev: PointerEvent) => {
      res.removeEventListener('pointermove', move)
      const dx = (ev.clientX - start) * (side === 'left' ? 1 : -1)
      void vx.invoke('settings.set', 'layout.sidebarWidth', Math.round(Math.max(160, Math.min(480, w0 + dx))))
    }
    res.addEventListener('pointermove', move)
    res.addEventListener('pointerup', up, { once: true })
  })
  sb.append(res)
  return sb
}

// ---------- updates ----------
function update(): void {
  renderTabs()
  renderToolbarState()
  renderBookmarksBar()
  renderSplit()
}

function nav(op: 'back' | 'forward' | 'reload' | 'stop'): void {
  const t = active()
  if (t) void vx.invoke('tab.nav', t.id, op)
}

function tabElement(t: TabState, vertical: boolean): HTMLElement {
  let el = tabEls.get(t.id)
  if (!el || el.classList.contains('vtab') !== vertical) {
    const isNew = !el && tabsRendered
    el = h(vertical ? 'div.vtab' : 'div.tab', { role: 'tab', draggable: 'true', dataset: { id: String(t.id) } })
    wireTab(el, t.id)
    tabEls.set(t.id, el)
    // Grow in when opened (not on first paint or when switching tab layouts).
    if (isNew) {
      const e = el
      e.classList.add('enter')
      e.addEventListener('animationend', () => e.classList.remove('enter'), { once: true })
    }
  }
  const s = st.settings
  el.classList.toggle('active', t.id === win.activeTabId)
  el.classList.toggle('pinned', t.pinned)
  el.classList.toggle('sleeping', t.sleeping)
  el.setAttribute('aria-selected', String(t.id === win.activeTabId))
  el.title = `${t.title}\n${displayUrl(t.url) || 'New tab'}`
  const g = win.groups.find((x) => x.id === t.groupId)
  el.classList.toggle('grouped', !!g)
  if (g) el.style.setProperty('--group-color', groupColor(g))
  // Rebuild inner content (cheap; tabs are small).
  const sig = [t.title, t.favicon, t.loading, t.audible, t.muted, t.url, s.icons.themed, theme.accents.roles.siteIcons].join('|')
  if (el.dataset.sig !== sig) {
    el.dataset.sig = sig
    clear(el)
    el.append(t.loading ? h('span.spinner') : faviconEl(t.url, t.favicon, s, theme.accents.roles.siteIcons))
    el.append(h('span.title', t.title || (t.url === NEWTAB_URL ? 'New tab' : displayUrl(t.url))))
    if (t.audible || t.muted) {
      el.append(
        h('button.audio', {
          title: t.muted ? 'Unmute tab' : 'Mute tab',
          html: t.muted ? icons.mute : icons.volume,
          onclick: (e: MouseEvent) => {
            e.stopPropagation()
            void vx.invoke('tab.set', t.id, { muted: !t.muted })
          }
        })
      )
    }
    el.append(
      h('button.close', {
        title: 'Close tab (Ctrl+W)',
        'aria-label': 'Close tab',
        html: icons.close,
        onclick: (e: MouseEvent) => {
          e.stopPropagation()
          void vx.invoke('tab.close', t.id)
        }
      })
    )
  }
  return el
}

/** One accent bar that slides to the active tab (horizontal tabs). */
const tabInk = h('div.tab-ink', { 'aria-hidden': 'true' })
let inkTimer: ReturnType<typeof setTimeout> | undefined
function placeInk(): void {
  const strip = tabInk.parentElement
  const el = strip?.querySelector<HTMLElement>('.tab.active:not(.leaving)')
  if (!strip || !el) {
    tabInk.style.opacity = '0'
    return
  }
  const pinned = el.classList.contains('pinned')
  const inset = pinned ? 8 : 10
  tabInk.style.opacity = '1'
  tabInk.style.transform = `translateX(${el.offsetLeft + inset}px)`
  tabInk.style.width = `${Math.max(8, el.offsetWidth - inset * 2)}px`
  if (!tabInk.classList.contains('ready')) requestAnimationFrame(() => tabInk.classList.add('ready'))
}
function scheduleInk(): void {
  requestAnimationFrame(placeInk)
  // Tabs resize with an animation when opened or closed; settle again afterwards.
  clearTimeout(inkTimer)
  inkTimer = setTimeout(placeInk, 260)
}

let tabsRendered = false
/** Closing tabs still animating out -> the element they sat after. */
const leaving = new Map<HTMLElement, HTMLElement | null>()
let dragId: number | null = null
let previewTimer: ReturnType<typeof setTimeout> | undefined
let previewOpen = false

function wireTab(el: HTMLElement, id: number): void {
  el.addEventListener('mousedown', (e) => {
    // Buttons inside the tab (close, mute) handle their own click. Activating here would move
    // focus into the page mid-click and the click would never arrive.
    if ((e.target as Element).closest('button')) return
    if (e.button === 0) void vx.invoke('tab.activate', id)
  })
  el.addEventListener('auxclick', (e) => {
    if (e.button === 1) {
      e.preventDefault()
      void vx.invoke('tab.close', id)
    }
  })
  el.addEventListener('contextmenu', (e) => {
    e.preventDefault()
    closePreview()
    openTabMenu(id, { x: e.clientX * zoomCal, y: e.clientY * zoomCal, width: 0, height: 0 })
  })
  el.addEventListener('mouseenter', () => {
    if (!st.settings.advanced.hoverPreviews || id === win.activeTabId || dragId !== null) return
    clearTimeout(previewTimer)
    previewTimer = setTimeout(async () => {
      const t = win.tabs.find((x) => x.id === id)
      if (!t || !el.isConnected || !el.matches(':hover')) return
      const image = await vx.invoke('tab.preview', id)
      if (!el.matches(':hover')) return
      previewOpen = true
      const vertical = el.classList.contains('vtab')
      const r = anchorOf(el)
      const anchor = vertical ? { x: r.x + r.width + 8, y: r.y - 4, width: 0, height: 0 } : { x: r.x, y: r.y + 2, width: r.width, height: r.height }
      void vx.invoke('overlay.open', { kind: 'preview', anchor, payload: { image, title: t.title, url: displayUrl(t.url), width: 260, height: image ? 196 : 56 } })
    }, 650)
  })
  el.addEventListener('mouseleave', () => {
    clearTimeout(previewTimer)
    closePreview()
  })
  el.addEventListener('dragstart', (e) => {
    dragId = id
    closePreview()
    el.classList.add('dragging')
    e.dataTransfer!.setData('application/x-vertex-tab', String(id))
    const t = win.tabs.find((x) => x.id === id)
    if (t && /^https?:/.test(t.url)) e.dataTransfer!.setData('text/uri-list', t.url)
    e.dataTransfer!.effectAllowed = 'move'
  })
  el.addEventListener('dragend', (e) => {
    el.classList.remove('dragging')
    const wasId = dragId
    dragId = null
    document.querySelectorAll('.drop-before').forEach((x) => x.classList.remove('drop-before'))
    // Dropped outside every Vertex window -> tear off into a new window.
    const outside = e.screenX < window.screenX || e.screenX > window.screenX + window.outerWidth || e.screenY < window.screenY || e.screenY > window.screenY + window.outerHeight
    if (wasId !== null && e.dataTransfer?.dropEffect === 'none' && outside && win.tabs.length > 1) void vx.invoke('tab.toNewWindow', wasId)
  })
  el.addEventListener('dragover', (e) => {
    const outside = isOutsideDrag(e.dataTransfer)
    if (!outside && !e.dataTransfer?.types.includes('application/x-vertex-tab')) return
    e.preventDefault()
    e.dataTransfer!.dropEffect = outside ? 'copy' : 'move'
    document.querySelectorAll('.drop-before').forEach((x) => x !== el && x.classList.remove('drop-before'))
    el.classList.add('drop-before')
  })
  el.addEventListener('dragleave', () => el.classList.remove('drop-before'))
  el.addEventListener('drop', (e) => {
    e.preventDefault()
    el.classList.remove('drop-before')
    if (isOutsideDrag(e.dataTransfer)) {
      e.stopPropagation()
      void dropAsTabs(e.dataTransfer!, win.tabs.findIndex((t) => t.id === id))
      return
    }
    const from = Number(e.dataTransfer?.getData('application/x-vertex-tab'))
    if (!from) return
    const to = win.tabs.findIndex((t) => t.id === id)
    void vx.invoke('tab.move', from, to)
  })
}

/** A drag from outside the tab strip (a link from a page or another app, or files), not one of our tabs. */
function isOutsideDrag(dt: DataTransfer | null): boolean {
  if (!dt || dt.types.includes('application/x-vertex-tab')) return false
  return ['text/uri-list', 'text/x-moz-url', 'Files', 'text/plain'].some((t) => dt.types.includes(t))
}

const asAddress = (s: string): string | null => {
  const t = s.trim()
  if (/^https?:\/\/\S+$/i.test(t)) return t
  if (/^www\.[^\s/]+\.\S+$/i.test(t)) return 'https://' + t
  return null
}

/** Dropped links and files become tabs at `index` (the first one in front). */
async function dropAsTabs(dt: DataTransfer, index: number): Promise<void> {
  // Everything has to be read now: the DataTransfer is emptied once this handler yields.
  const uriList = dt.getData('text/uri-list')
  const mozUrl = dt.getData('text/x-moz-url')
  const plain = dt.getData('text/plain')
  const files = [...dt.files]
  const urls: string[] = []
  const paths: string[] = []
  for (const line of uriList.split(/\r?\n/)) if (line && !line.startsWith('#')) urls.push(line.trim())
  if (!urls.length && mozUrl) urls.push(mozUrl.split(/\r?\n/)[0])
  if (!urls.length && plain) for (const line of plain.split(/\r?\n/)) {
    const u = asAddress(line)
    if (u) urls.push(u)
  }
  const pathFor = (window as unknown as { vertexFiles?: { pathFor(f: File): string } }).vertexFiles?.pathFor
  for (const f of files) {
    // Internet shortcuts (.url, from the desktop or another browser): the address inside.
    if (/\.url$/i.test(f.name)) {
      const m = /^URL=(.+)$/im.exec(await f.text().catch(() => ''))
      if (m) urls.push(m[1].trim())
    } else if (pathFor) {
      // Pages, PDFs and pictures open as tabs (the main side checks which); file: links in the list are left to it.
      const p = pathFor(f)
      if (p) paths.push(p)
    }
  }
  if (urls.length || paths.length) await vx.invoke('tab.drop', [...new Set(urls)], paths, Math.max(0, index))
}

// Anywhere else on the browser bar (toolbar, title bar, sidebar), a dropped link opens at the end of the tabs.
// Text boxes such as the address bar keep their own drop (the text goes in).
const typesInto = (t: EventTarget | null) => t instanceof Element && !!t.closest('input, textarea, [contenteditable]')
document.addEventListener('dragover', (e) => {
  if (e.defaultPrevented || typesInto(e.target) || !isOutsideDrag(e.dataTransfer)) return
  e.preventDefault()
  e.dataTransfer!.dropEffect = 'copy'
})
document.addEventListener('drop', (e) => {
  if (e.defaultPrevented || typesInto(e.target) || !isOutsideDrag(e.dataTransfer)) return
  e.preventDefault()
  void dropAsTabs(e.dataTransfer!, win.tabs.length)
})

function closePreview(): void {
  if (previewOpen) {
    previewOpen = false
    void vx.invoke('overlay.close')
  }
}

function renderTabs(): void {
  const strip = app.querySelector('.tabs')
  const vt = app.querySelector('.vtabs')
  const vertical = !!vt
  const host = (strip ?? vt) as HTMLElement | null
  if (!host) return
  const pinnedHost = vertical ? (app.querySelector('.pinned-grid') as HTMLElement) : host
  const seen = new Set<number>()
  const nodes: HTMLElement[] = []
  const pinnedNodes: HTMLElement[] = []
  let lastGroup: string | undefined
  for (const t of win.tabs) {
    seen.add(t.id)
    const g = win.groups.find((x) => x.id === t.groupId)
    if (g && g.id !== lastGroup && !t.pinned) nodes.push(groupChip(g, vertical))
    lastGroup = t.groupId
    if (g?.collapsed && t.id !== win.activeTabId) continue
    const el = tabElement(t, vertical)
    if (t.pinned && vertical) pinnedNodes.push(el)
    else nodes.push(el)
  }
  // Closed tabs shrink away instead of vanishing: keep them as "leaving" ghosts until the animation ends.
  const motion = getComputedStyle(document.documentElement).getPropertyValue('--dur').trim() !== '0ms'
  for (const [id, el] of tabEls) if (!seen.has(id)) {
    tabEls.delete(id)
    if (motion && el.isConnected && !el.classList.contains('pinned')) {
      const prev = el.previousElementSibling as HTMLElement | null
      leaving.set(el, prev && !prev.classList.contains('leaving') ? prev : null)
      el.classList.add('leaving')
      el.classList.remove('enter')
      const done = () => {
        leaving.delete(el)
        el.remove()
      }
      el.addEventListener('animationend', done, { once: true })
      setTimeout(done, 500)
    } else el.remove()
  }
  for (const [ghost, after] of leaving) {
    const i = after ? nodes.indexOf(after) : -1
    nodes.splice(i >= 0 ? i + 1 : Math.min(nodes.length, [...ghost.parentElement?.children ?? []].indexOf(ghost)), 0, ghost)
  }
  tabsRendered = true
  if (!vertical) {
    nodes.push(h('button.icon-btn.new-tab-btn', { title: 'New tab (Ctrl+T)', 'aria-label': 'New tab', html: icons.plus, onclick: () => vx.invoke('action.run', 'tab.new') }))
    nodes.push(h('button.icon-btn.tab-search-btn', { title: 'Search tabs (Ctrl+Shift+A)', 'aria-label': 'Search tabs', html: icons.chevronDown, onclick: () => vx.invoke('action.run', 'tab.search') }))
    nodes.push(tabInk)
  }
  host.replaceChildren(...nodes)
  if (vertical) pinnedHost.replaceChildren(...pinnedNodes)
  // Strip-level drop target (drop at end) + double-click to open a tab.
  if (!host.dataset.wired) {
    host.dataset.wired = '1'
    host.addEventListener('dragover', (e) => {
      if (isOutsideDrag(e.dataTransfer)) {
        e.preventDefault()
        e.dataTransfer!.dropEffect = 'copy'
      } else if (e.dataTransfer?.types.includes('application/x-vertex-tab')) e.preventDefault()
    })
    host.addEventListener('drop', (e) => {
      if (isOutsideDrag(e.dataTransfer)) {
        e.preventDefault()
        void dropAsTabs(e.dataTransfer!, win.tabs.length)
        return
      }
      const from = Number(e.dataTransfer?.getData('application/x-vertex-tab'))
      if (from && (e.target === host || (e.target as Element).classList?.contains('new-tab-btn'))) void vx.invoke('tab.move', from, win.tabs.length)
    })
    host.addEventListener('dblclick', (e) => {
      if (e.target === host) void vx.invoke('action.run', 'tab.new')
    })
  }
  // Fit tab widths.
  if (strip) {
    const n = win.tabs.filter((t) => !t.pinned).length || 1
    const avail = (strip.parentElement!.clientWidth - 260) / n
    const w = Math.max(44, Math.min(210, avail))
    for (const el of strip.querySelectorAll<HTMLElement>('.tab:not(.pinned)')) el.style.flexBasis = `${w}px`
    scheduleInk()
  }
}

function groupChip(g: TabGroup, vertical: boolean): HTMLElement {
  const count = win.tabs.filter((t) => t.groupId === g.id).length
  const el = h(vertical ? 'div.group-row' : 'div.group-chip', {
    title: g.collapsed ? 'Expand group' : 'Collapse group',
    onclick: () => vx.invoke('group.update', g.id, { collapsed: !g.collapsed }),
    oncontextmenu: (e: MouseEvent) => {
      e.preventDefault()
      openMenu(
        { x: e.clientX * zoomCal, y: e.clientY * zoomCal, width: 0, height: 0 },
        'group',
        [
          { id: 'group.rename', label: 'Rename group…' },
          { id: 'group.accent:1', label: 'Color: Accent 1', checked: g.accent === 1 },
          { id: 'group.accent:2', label: 'Color: Accent 2', checked: g.accent === 2 },
          { id: 'group.accent:3', label: 'Color: Accent 3', checked: g.accent === 3 },
          { id: 'sep', label: '', separator: true },
          { id: 'group.ungroup', label: 'Ungroup' },
          { id: 'group.close', label: 'Close group', danger: true }
        ],
        { groupId: g.id, name: g.name }
      )
    }
  })
  el.style.setProperty('--group-color', groupColor(g))
  el.append(h('span.dot'), h('span', g.name || (g.collapsed ? `${count} tabs` : 'Group')))
  return el
}

function renderToolbarState(): void {
  const t = active()
  const q = (sel: string) => app.querySelectorAll<HTMLButtonElement>(sel)
  q('.tb-back').forEach((b) => (b.disabled = !t?.canGoBack))
  q('.tb-forward').forEach((b) => (b.disabled = !t?.canGoForward))
  q('.tb-reload').forEach((b) => {
    b.innerHTML = t?.loading ? icons.stop : icons.reload
    b.title = t?.loading ? 'Stop (Esc)' : 'Reload (Ctrl+R)'
  })
  q('.tb-split').forEach((b) => b.classList.toggle('active', !!win.split))
  q('.tb-zen').forEach((b) => b.classList.toggle('active', win.zen))
  q('.tb-ai').forEach((b) => b.classList.toggle('active', !!win.ai?.open))
  q('.tb-adblock').forEach((b) => {
    const off = !st.settings.privacy.adblock || st.settings.sites[hostOf(t?.url ?? '')]?.adblock === false
    b.innerHTML = off ? icons.shieldOff : icons.shield
    if (t && t.blocked > 0 && !off) b.append(h('span.badge', String(t.blocked > 99 ? '99+' : t.blocked)))
    b.title = off ? 'Ad blocking is off for this site' : `${t?.blocked ?? 0} ads and trackers blocked`
  })
  q('.tb-downloads').forEach((b) => {
    b.innerHTML = icons.download
    const n = downloads.filter((d) => d.state === 'progressing').length
    if (n) b.append(h('span.badge', String(n)))
  })
  // address bar: always follow tab switches and navigations unless the user is mid-edit
  const addrKey = `${t?.id}|${t?.url}`
  if (t && (document.activeElement !== addressInput || (addrKey !== lastAddrKey && !userTyped))) {
    addressInput.value = document.activeElement === addressInput ? (t.url === NEWTAB_URL ? '' : t.url) : displayUrl(t.url)
  }
  if (addrKey !== lastAddrKey) userTyped = false
  lastAddrKey = addrKey
  const secure = t?.secure ?? 'internal'
  siteBtn.innerHTML = secure === 'secure' ? icons.lock : secure === 'insecure' ? icons.warn : secure === 'file' ? icons.file : icons.vertexPage
  siteBtn.className = `icon-btn site ${secure}`
  siteBtn.title = secure === 'secure' ? 'Connection is secure' : secure === 'insecure' ? 'Not secure' : secure === 'file' ? 'Local file' : 'Vertex page'
  zoomChip.style.display = t && Math.abs(t.zoom - 1) > 0.01 ? '' : 'none'
  zoomChip.textContent = t ? `${Math.round(t.zoom * 100)}%` : ''
  crashChip.style.display = t?.crashed ? '' : 'none'
  const inReader = !!t && t.url.startsWith('vertex://reader')
  readerBtn.style.display = t && (/^https?:/.test(t.url) || inReader) ? '' : 'none'
  readerBtn.classList.toggle('on', inReader)
  readerBtn.title = inReader ? 'Exit reader mode (F9)' : 'Reader mode (F9)'
  const login = t?.login
  keyBtn.style.display = st.settings.privacy.passwords && login && (login.form || login.saved > 0) ? '' : 'none'
  keyBtn.classList.toggle('on', !!login?.saved)
  keyBtn.title = login?.saved ? `${login.saved} saved sign-in${login.saved === 1 ? '' : 's'} for this site` : 'Save a password for this site'
  const canBookmark = !!t && /^(https?|file):/.test(t.url)
  starBtn.style.display = canBookmark ? '' : 'none'
  if (canBookmark) {
    void vx.invoke('bookmarks.isBookmarked', t!.url).then((id) => {
      starBtn.innerHTML = id ? icons.starFilled : icons.star
      starBtn.classList.toggle('on', !!id)
    })
  }
  // loading bar: a dot that stretches into a line
  const line = loadbar.firstElementChild as HTMLElement
  if (t?.loading) {
    loadbar.className = 'loadbar on'
    line.style.width = `max(3px, calc(${Math.round(t.progress * 100)}% - 12px))`
  } else if (loadbar.classList.contains('on')) {
    loadbar.className = `loadbar on done${t?.error ? ' error' : ''}`
    line.style.width = 'calc(100% - 12px)'
    setTimeout(() => {
      if (!active()?.loading) {
        loadbar.className = 'loadbar'
        line.style.width = '3px'
      }
    }, 650)
  }
  const max = app.querySelector('.caption .max')
  if (max) max.innerHTML = win.maximized ? icons.restore : icons.maximize
}

let bmIcons: Record<string, string> = {}
let bmIconsKey = ''

function renderBookmarksBar(): void {
  const bar = app.querySelector('.bookmarks-bar')
  if (!bar) return
  const folder = bookmarkTree?.children?.find((c) => c.id === 'bar')
  const items = folder?.children ?? []
  const urls = items.filter((n) => n.url).map((n) => n.url!)
  const key = urls.join('\n')
  if (key !== bmIconsKey) {
    bmIconsKey = key
    void vx.invoke('favicon.get', urls).then((m) => {
      bmIcons = m
      renderBookmarksBar()
    })
  }
  if (!items.length) {
    bar.replaceChildren(h('span.empty', 'Bookmarks you add to the bar appear here. Press Ctrl+D to bookmark a page.'))
    return
  }
  bar.replaceChildren(
    ...items.map((n) => {
      if (n.type === 'folder') {
        return h('button.bm', { onclick: (e: MouseEvent) => openFolder(e.currentTarget as Element, n) }, h('span', { html: icons.folder }), h('span', n.title))
      }
      const el = h('button.bm', {
        title: `${n.title}\n${n.url}`,
        onclick: (e: MouseEvent) => openBookmark(n.url!, e.ctrlKey || e.button === 1),
        onauxclick: (e: MouseEvent) => e.button === 1 && openBookmark(n.url!, true),
        oncontextmenu: (e: MouseEvent) => {
          e.preventDefault()
          openMenu({ x: e.clientX * zoomCal, y: e.clientY * zoomCal, width: 0, height: 0 }, 'bookmarkItem', [
            { id: `url:${n.url}`, label: 'Open' },
            { id: `bm.newtab:${n.url}`, label: 'Open in new tab' },
            { id: `bm.remove:${n.id}`, label: 'Remove', danger: true }
          ])
        }
      })
      el.append(faviconEl(n.url!, bmIcons[n.url!], st.settings, theme.accents.roles.siteIcons, 14), h('span', n.title))
      return el
    })
  )
}

function openBookmark(url: string, newTab: boolean): void {
  if (newTab) void vx.invoke('tab.open', url, { background: true })
  else {
    const t = active()
    if (t) void vx.invoke('tab.navigate', t.id, url)
  }
}

function openFolder(anchor: Element, folder: BookmarkNode): void {
  const items: MenuItem[] = (folder.children ?? []).map((c) =>
    c.type === 'bookmark' ? { id: `url:${c.url}`, label: c.title || c.url! } : { id: `folder:${c.id}`, label: `▸ ${c.title}`, disabled: true }
  )
  if (!items.length) items.push({ id: 'none', label: '(empty)', disabled: true })
  openMenu(anchor, 'bookmarks', items)
}

function renderSplit(): void {
  content.querySelector('.split-divider')?.remove()
  if (!win.split) return
  const div = h('div.split-divider', { title: 'Drag to resize · double-click to swap' })
  const place = () => {
    const w = content.clientWidth
    div.style.left = `${(w - 8) * win.split!.ratio}px`
  }
  place()
  div.addEventListener('dblclick', () => vx.invoke('split.set', { swap: true }))
  div.addEventListener('pointerdown', (e) => {
    div.setPointerCapture(e.pointerId)
    div.classList.add('dragging')
    const rect = content.getBoundingClientRect()
    const move = (ev: PointerEvent) => {
      const ratio = (ev.clientX - rect.left) / rect.width
      div.style.left = `${(rect.width - 8) * Math.min(0.85, Math.max(0.15, ratio))}px`
      void vx.invoke('split.set', { ratio })
    }
    div.addEventListener('pointermove', move)
    div.addEventListener('pointerup', () => {
      div.classList.remove('dragging')
      div.removeEventListener('pointermove', move)
    }, { once: true })
  })
  content.append(div)
}

// ---------- menus ----------
function openTabMenu(id: number, anchor: Rect): void {
  const t = win.tabs.find((x) => x.id === id)
  if (!t) return
  const groups = win.groups.filter((g) => g.id !== t.groupId)
  const items: MenuItem[] = [
    { id: 'tab.new', label: 'New tab', shortcut: 'Ctrl+T' },
    { id: 'tab.reload', label: 'Reload' },
    { id: 'tab.duplicate', label: 'Duplicate' },
    { id: 'tab.pin', label: t.pinned ? 'Unpin' : 'Pin' },
    { id: 'tab.mute', label: t.muted ? 'Unmute' : 'Mute' },
    { id: 'sep1', label: '', separator: true },
    { id: 'tab.split', label: win.split ? 'Close split view' : 'Open in split view' },
    t.groupId ? { id: 'tab.ungroup', label: 'Remove from group' } : { id: 'tab.group', label: 'Add to new group' },
    ...groups.map((g) => ({ id: `tab.addToGroup:${g.id}`, label: `Add to “${g.name || 'Group'}”` })),
    { id: 'tab.toNewWindow', label: 'Move to new window' },
    { id: 'tab.sleep', label: 'Put to sleep', disabled: t.id === win.activeTabId || t.sleeping },
    { id: 'sep2', label: '', separator: true },
    { id: 'tab.closeOthers', label: 'Close other tabs' },
    { id: 'tab.closeRight', label: 'Close tabs to the right' },
    { id: 'tab.close', label: 'Close', shortcut: 'Ctrl+W', danger: true }
  ]
  openMenu(anchor, 'tab', items, { tabId: id })
}

/** An update is downloaded: a dot on the menu button, and "Restart to update" at the top of the menu. */
function markUpdate(b: HTMLElement): HTMLElement {
  const label = updateReady ? `Menu (update ${updateReady} is ready)` : 'Menu'
  b.title = label
  b.setAttribute('aria-label', label)
  b.classList.toggle('update-ready', !!updateReady)
  return b
}

function openMainMenu(anchor: Element): void {
  const s = st.settings
  const t = active()
  openMenu(anchor, 'main', [
    ...(updateReady ? [{ id: 'app.update', label: `Restart to update (${updateReady})` }, { id: 's0', label: '', separator: true }] : []),
    { id: 'tab.new', label: 'New tab', shortcut: s.shortcuts['tab.new'] },
    { id: 'window.new', label: 'New window', shortcut: s.shortcuts['window.new'] },
    { id: 'window.private', label: 'New private window', shortcut: s.shortcuts['window.private'] },
    { id: 's1', label: '', separator: true },
    { id: 'palette.open', label: 'Command palette', shortcut: s.shortcuts['palette.open'] },
    { id: 'open.history', label: 'History', shortcut: s.shortcuts['open.history'] },
    { id: 'open.bookmarks', label: 'Bookmarks', shortcut: s.shortcuts['open.bookmarks'] },
    { id: 'open.downloads', label: 'Downloads', shortcut: s.shortcuts['open.downloads'] },
    { id: 's2', label: '', separator: true },
    { id: 'page.zoomOut', label: `Zoom out (${Math.round((t?.zoom ?? 1) * 100)}%)`, shortcut: 'Ctrl+-' },
    { id: 'page.zoomIn', label: 'Zoom in', shortcut: 'Ctrl+=' },
    { id: 'page.find', label: 'Find in page', shortcut: s.shortcuts['page.find'] },
    { id: 'page.print', label: 'Print…', shortcut: s.shortcuts['page.print'] },
    { id: 's3', label: '', separator: true },
    { id: 'view.split', label: 'Split view', checked: !!win.split, shortcut: s.shortcuts['view.split'] },
    { id: 'view.zen', label: 'Zen mode', checked: win.zen, shortcut: s.shortcuts['view.zen'] },
    { id: 'view.bookmarksBar', label: 'Bookmarks bar', checked: s.layout.bookmarksBar, shortcut: s.shortcuts['view.bookmarksBar'] },
    { id: 'view.fullscreen', label: 'Full screen', shortcut: 'F11' },
    { id: 'page.devtools', label: 'Developer tools', shortcut: 'F12' },
    { id: 's4', label: '', separator: true },
    { id: 'open.settings', label: 'Settings', shortcut: s.shortcuts['open.settings'] },
    { id: 'open.about', label: 'About Vertex' },
    { id: 'app.quit', label: 'Quit' }
  ])
}

function openWorkspaces(anchor: Element): void {
  const items: MenuItem[] = st.settings.workspaces.map((w, i) => ({ id: `workspace.switch:${w.id}`, label: w.name, checked: w.id === win.workspaceId, shortcut: `Ctrl+Alt+${i + 1}` }))
  items.push({ id: 's', label: '', separator: true }, { id: 'open.settings:workspaces', label: 'Edit workspaces…' })
  openMenu(anchor, 'workspaces', items)
}

function openSiteInfo(anchor: Element): void {
  const t = active()
  if (!t) return
  void vx.invoke('overlay.open', { kind: 'siteinfo', anchor: anchorOf(anchor), payload: { url: t.url, host: hostOf(t.url), secure: t.secure, blocked: t.blocked, zoom: t.zoom } })
}

// ---------- address bar ----------
let suggestions: Suggestion[] = []
let selected = 0

const fetchSuggestions = debounce(async (text: string) => {
  if (document.activeElement !== addressInput) return
  suggestions = text.trim() ? await vx.invoke('address.suggest', text) : []
  selected = 0
  inlineComplete(text)
  showSuggestions()
}, 40)

function inlineComplete(text: string): void {
  const s = suggestions.find((x) => x.kind === 'history' || x.kind === 'bookmark')
  if (!s || !text || /\s/.test(text) || addressInput.selectionStart !== text.length) return
  const shown = displayUrl(s.url)
  if (shown.toLowerCase().startsWith(text.toLowerCase()) && shown.length > text.length) {
    addressInput.value = text + shown.slice(text.length)
    addressInput.setSelectionRange(text.length, shown.length)
  }
}

function showSuggestions(): void {
  if (!suggestions.length) {
    void vx.invoke('overlay.close')
    return
  }
  const r = anchorOf(address)
  const rowH = 36
  void vx.invoke('overlay.open', {
    kind: 'suggestions',
    anchor: { x: r.x, y: r.y + 4, width: r.width, height: r.height },
    payload: { items: suggestions, selected, width: r.width, height: suggestions.length * rowH + 12, up: st.settings.layout.addressBar === 'bottom' }
  })
}

let userTyped = false
let lastAddrKey = ''

addressInput.addEventListener('focus', () => {
  address.classList.add('focused')
  const t = active()
  if (t && !userTyped) addressInput.value = t.url === NEWTAB_URL ? '' : t.url
  requestAnimationFrame(() => addressInput.select())
})
addressInput.addEventListener('blur', () => {
  address.classList.remove('focused')
  setTimeout(() => {
    if (document.activeElement !== addressInput) {
      userTyped = false
      suggestions = []
      void vx.invoke('overlay.close')
      const t = active()
      if (t) addressInput.value = displayUrl(t.url)
    }
  }, 150)
})
addressInput.addEventListener('input', (e) => {
  userTyped = true
  const ie = e as InputEvent
  const v = addressInput.value
  if (ie.inputType?.startsWith('delete')) {
    suggestions = []
  }
  fetchSuggestions(ie.inputType?.startsWith('delete') ? v + '\u0000' : v)
})
addressInput.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (!suggestions.length) return
    e.preventDefault()
    selected = (selected + (e.key === 'ArrowDown' ? 1 : -1) + suggestions.length) % suggestions.length
    addressInput.value = suggestions[selected].kind === 'search' ? suggestions[selected].title : suggestions[selected].url
    showSuggestions()
  } else if (e.key === 'Enter') {
    e.preventDefault()
    go(e.altKey)
  } else if (e.key === 'Escape') {
    suggestions = []
    void vx.invoke('overlay.close')
    const t = active()
    addressInput.value = t ? (t.url === NEWTAB_URL ? '' : t.url) : ''
    addressInput.select()
  }
})

function go(newTab: boolean): void {
  const t = active()
  const sug = suggestions[selected]
  const text = addressInput.value.trim()
  suggestions = []
  void vx.invoke('overlay.close')
  if (!t) return
  if (sug?.kind === 'tab' && sug.tabId && (addressInput.value === sug.url || selected > 0)) {
    void vx.invoke('tab.activate', sug.tabId)
    return
  }
  const target = selected > 0 && sug ? sug.url : text
  if (newTab) void vx.invoke('tab.open', target.includes('://') ? target : `https://${target}`)
  else void vx.invoke('tab.navigate', t.id, target)
  addressInput.blur()
}

siteBtn.addEventListener('click', () => openSiteInfo(siteBtn))
starBtn.addEventListener('click', () => vx.invoke('action.run', 'page.bookmark'))
readerBtn.addEventListener('click', () => vx.invoke('action.run', 'page.reader'))
keyBtn.addEventListener('click', () => openPasswords())

function openPasswords(): void {
  const t = active()
  if (!t || t.sleeping) return
  // Anchor to the key when it's showing, else to the address bar.
  const anchorEl = keyBtn.style.display === 'none' ? address : keyBtn
  void vx.invoke('overlay.open', { kind: 'passwords', anchor: anchorOf(anchorEl), payload: { tabId: t.id } })
}
zoomChip.addEventListener('click', () => vx.invoke('action.run', 'page.zoomReset'))
crashChip.addEventListener('click', () => nav('reload'))

// ---------- find ----------
function openFind(): void {
  if (!findOpen) {
    findOpen = true
    build()
  }
  findInput.focus()
  findInput.select()
}
function closeFind(): void {
  findOpen = false
  findCount.textContent = ''
  void vx.invoke('find.stop')
  build()
}
function runFind(forward: boolean, next: boolean): void {
  void vx.invoke('find.run', findInput.value, { forward, findNext: next })
}
findInput.addEventListener('input', () => runFind(true, false))
findInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') runFind(!e.shiftKey, true)
  if (e.key === 'Escape') closeFind()
})

// ---------- zen ----------
let zenTimer: ReturnType<typeof setTimeout> | undefined
function revealZen(): void {
  if (!win.zen) return
  app.classList.remove('zen')
  reportLayout()
  clearTimeout(zenTimer)
}
document.documentElement.addEventListener('mouseleave', () => {
  if (!win.zen) return
  clearTimeout(zenTimer)
  zenTimer = setTimeout(() => {
    if (win.zen && !win.overlayOpen) {
      app.classList.add('zen')
      reportLayout()
    }
  }, 700)
})

// ---------- taskbar icon from the live palette ----------
let lastIconKey = ''
function updateTaskbarIcon(): void {
  const key = theme.accents.accents.join() + theme.tokens.text
  if (key === lastIconKey) return
  lastIconKey = key
  const svgText = logoSvg(theme.accents.accents, { size: 256, dot: theme.dark ? '#EDEBE3' : '#000000', stroke: 10 })
  const img = new Image()
  img.onload = () => {
    const c = document.createElement('canvas')
    c.width = c.height = 256
    const ctx = c.getContext('2d')!
    ctx.drawImage(img, 0, 0, 256, 256)
    void vx.invoke('icon.set', c.toDataURL('image/png'))
  }
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgText)
}

// ---------- boot ----------
function computeLayoutKey(): string {
  const s = st.settings
  return JSON.stringify([s.layout.tabPosition, s.layout.addressBar, s.layout.toolbar, s.layout.bookmarksBar, s.layout.sidebarWidth, s.appearance.titleBarButtons, s.ai.enabled, s.ai.panelWidth, win.ai?.open, win.ai?.side, s.extensions.enabled, win.zen, win.fullscreen, win.private, win.workspaceId, s.workspaces.map((w) => w.name + w.id), theme.accents.accents, theme.dark, s.appearance.uiScale])
}

function refresh(): void {
  const key = computeLayoutKey()
  if (key !== layoutKey) {
    layoutKey = key
    build()
  } else update()
}

async function main(): Promise<void> {
  st = await bootTheme((s, t) => {
    st = s
    theme = t
    calibrateZoom()
    if (layoutKey) refresh()
    updateTaskbarIcon()
    // Zoom changes don't always resize the content box in CSS px; re-report once it settles.
    requestAnimationFrame(() => reportLayout())
  })
  st.workspaceId = win.workspaceId
  win = (await vx.invoke('window.state')) as WinState
  st.workspaceId = win.workspaceId
  bookmarkTree = await vx.invoke('bookmarks.tree')
  downloads = await vx.invoke('downloads.list')
  vx.on('window', (w) => {
    const ws = (w as WinState).workspaceId
    const wsChanged = ws !== st.workspaceId
    win = w as WinState
    if (wsChanged) {
      // The tabs of the new workspace slide in from the side you're heading to.
      const order = st.settings.workspaces.map((x) => x.id)
      const dir = order.indexOf(ws) >= order.indexOf(st.workspaceId ?? '') ? 1 : -1
      const root = document.documentElement
      root.style.setProperty('--ws-dir', String(dir))
      root.classList.remove('ws-in')
      void root.offsetWidth
      root.classList.add('ws-in')
      clearTimeout(wsInTimer)
      wsInTimer = setTimeout(() => root.classList.remove('ws-in'), 600)
      st.workspaceId = ws
      // re-resolve theme for the workspace palette
      void import('../common/theme').then(({ applyTheme }) => {
        theme = applyTheme(st)
        updateTaskbarIcon()
        refresh()
      })
    } else refresh()
  })
  const onUpdate = (u: UpdateStatus) => {
    updateReady = u.state === 'ready' ? (u.version ?? '') : null
    document.querySelectorAll<HTMLElement>('.tb-menu').forEach(markUpdate)
  }
  void vx.invoke('updates.status').then(onUpdate)
  vx.on('updates', onUpdate)
  vx.on('bookmarks', (b) => {
    bookmarkTree = b
    renderBookmarksBar()
    renderToolbarState()
  })
  vx.on('downloads', (d) => {
    downloads = d
    renderToolbarState()
  })
  vx.on('find', (r) => (findCount.textContent = r.matches ? `${r.active}/${r.matches}` : findInput.value ? 'No matches' : ''))
  vx.on('focus', (what) => {
    if (what === 'address') {
      if (win.zen) revealZen()
      addressInput.focus()
      addressInput.select()
    } else if (what === 'passwords') openPasswords()
    else openFind()
  })
  const wco = (navigator as Navigator & { windowControlsOverlay?: EventTarget }).windowControlsOverlay
  wco?.addEventListener('geometrychange', () => {
    const tb = app.querySelector<HTMLElement>('.titlebar')
    if (tb && st.settings.appearance.titleBarButtons === 'native') tb.style.paddingRight = `${captionReserve()}px`
  })
  const { applyTheme } = await import('../common/theme')
  theme = applyTheme(st)
  calibrateZoom()
  layoutKey = computeLayoutKey()
  build()
  updateTaskbarIcon()
  window.addEventListener('resize', () => renderTabs())
}

void main()
