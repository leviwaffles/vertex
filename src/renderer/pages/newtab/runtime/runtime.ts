// The board runtime: picks the board, keeps one WidgetHost per visible widget in sync with the stored
// layout (including live updates from other open new tabs), computes each widget's rectangle for the
// current window width, and lets the board grow downward and scroll (or scale to fit, per board).
import { vx } from '../../../common/vx'
import { widgetDef } from '@shared/widgets/catalog'
import { boardsFor, pickBoard } from '@shared/widgets/collection'
import { breakpointFor, colsFor, deriveLayout, bottomOf, limitsOn, resolveOverlaps, type Item } from '@shared/widgets/layout'
import { newInstance, type Board, type BoardsDoc, type Breakpoint, type Rect, type WidgetInstance } from '@shared/widgets/model'
import { activeTheme } from '@shared/theme'
import { systemGlass, type GlassSettings } from '@shared/glass'
import { isContainer, removeWidgets, topLevel } from '@shared/widgets/groups'
import type { NewTabData } from '@shared/ipc'
import type { Settings } from '@shared/types'
import type { ResolvedTheme } from '@shared/theme'
import type { ThemeState } from '../../../common/theme'
import type { Globals } from '../../../widgets/api'
import { CH_APPDATA, CH_GLOBALS, CH_SETTINGS } from '../../../widgets/channels'
import { Scheduler } from './scheduler'
import { Bus } from './bus'
import { WidgetHost } from './host'

/** How far outside the viewport a widget mounts (and keeps running) before it's actually visible. */
const NEAR = '400px 0px 400px 0px'
/** Clean mode's search bar when the board has none of its own (not saved anywhere). */
export const CLEAN_SEARCH_ID = 'clean-search'
/** The narrow layout is previewed at this width in edit mode. */
const NARROW_PREVIEW = 600
/** In edit mode the board starts at least this far down, below the edit bar. */
const EDIT_BAR_CLEARANCE = 72

export interface PxRect {
  x: number
  y: number
  w: number
  h: number
}

export class Runtime {
  readonly scheduler = new Scheduler()
  readonly bus = new Bus()
  doc!: BoardsDoc
  board!: Board
  rev = 0
  readonly hosts = new Map<string, WidgetHost>()
  /** Pixel rectangles of the widgets as last laid out, relative to row 0 of the board. */
  readonly px = new Map<string, PxRect>()
  /** Grid rectangles at the current width, as last laid out. */
  readonly grid = new Map<string, Rect>()
  cols = 12
  bp: Breakpoint = 'normal'
  /** Edit mode can preview (and edit) another width's layout without resizing the window. */
  forceBp: Breakpoint | null = null
  /** Distance from the board's top edge to row 0. */
  top = 0
  /** Scale to fit: the zoom applied to the board (1 = none). */
  zoom = 1
  /** Edit mode: everything shows (clean mode is ignored), the top offset stays put, and spare rows are added below. */
  editing = false
  extraRows = 0
  private frozenTop: number | null = null
  /** Called after every layout pass (edit mode, background sizing). */
  readonly onLayout = new Set<() => void>()
  /** Called when another board is shown. */
  readonly onBoard = new Set<(b: Board) => void>()
  /** Called when a widget's glass may look different or be elsewhere. */
  onGlass: (() => void) | null = null
  /** The per-widget glass popover opened next to a widget: it comes out of it. */
  emerge: ((id: string, el: HTMLElement) => void) | null = null
  /** Edit mode takes over removals so they can be undone. */
  onRemove: ((id: string) => void) | null = null
  private io: IntersectionObserver
  private resolved!: ResolvedTheme
  /** The settings object last seen (bootTheme swaps in a new object on every settings change). */
  private lastSettings: Settings | null = null
  private snapLayer: HTMLElement

  constructor(
    readonly root: HTMLElement,
    private st: ThemeState,
    private data: NewTabData,
    readonly isPrivate: boolean
  ) {
    this.io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) this.hosts.get((e.target as HTMLElement).dataset.id ?? '')?.setInView(e.isIntersecting)
      },
      { rootMargin: NEAR }
    )
    this.snapLayer = document.createElement('div')
    this.snapLayer.className = 'snap-layer'
    this.snapLayer.setAttribute('aria-hidden', 'true')
    void vx.invoke('page.context').then((c) => c.pageWidth && this.setPageWidth(c.pageWidth)).catch(() => undefined)
    vx.on('pageWidth', (w) => this.setPageWidth(w))
    let t: ReturnType<typeof setTimeout> | undefined
    window.addEventListener('resize', () => {
      clearTimeout(t)
      t = setTimeout(() => {
        this.frozenTop = null
        this.layout()
      }, 60)
    })
  }

  /** Width pages have without side panels (from main). */
  pageWidth = 0
  private setPageWidth(w: number): void {
    if (w === this.pageWidth) return
    const before = this.breakpoint()
    this.pageWidth = w
    if (this.breakpoint() !== before) this.layout()
  }

  // ---------- what widgets read ----------
  settings(): Settings {
    return this.st.settings
  }
  /** The page's glass as drawn now: your settings, made simpler when Windows asks (transparency off, battery). */
  glass(): GlassSettings {
    return systemGlass(this.st.settings.newTab.glass, this.st.system)
  }
  /** What Windows says (transparency, battery), for glass. */
  system(): ThemeState['system'] {
    return this.st.system
  }
  theme(): ResolvedTheme {
    return this.resolved
  }
  appData(): NewTabData {
    return this.data
  }
  workspaceId(): string {
    return this.st.workspaceId ?? this.st.settings.activeWorkspaceId
  }
  globals(): Globals {
    const g = this.st.settings.widgetGlobals
    return { name: g.name, location: g.location, units: g.units, hour24: g.hour24, weekStart: g.weekStart }
  }
  /** Widget style defaults: yours, with the active theme's widget style on top (if it has one). */
  styleDefaults(): BoardsDoc['styleDefaults'] {
    const fromTheme = activeTheme(this.st.settings).widgetStyle
    return fromTheme ? ({ ...this.doc.styleDefaults, ...fromTheme } as BoardsDoc['styleDefaults']) : this.doc.styleDefaults
  }
  /** Boards in this tab's workspace, in order. */
  boards(): Board[] {
    return boardsFor(this.doc, this.workspaceId())
  }

  // ---------- inputs ----------
  setTheme(st: ThemeState, theme: ResolvedTheme): void {
    this.st = st
    this.resolved = theme
    if (!this.board) return
    for (const host of this.hosts.values()) host.themeChanged()
    if (this.lastSettings !== st.settings) {
      this.lastSettings = st.settings
      this.bus.emit(CH_SETTINGS, st.settings)
      this.bus.emit(CH_GLOBALS, this.globals())
      // Clean mode or private-window rules may change which widgets show.
      this.render()
    }
  }

  setAppData(data: NewTabData): void {
    this.data = data
    this.bus.emit(CH_APPDATA, data)
  }

  setDoc(doc: BoardsDoc, rev: number): void {
    if (rev && rev < this.rev) return // an older broadcast arriving late
    const stylesChanged = this.doc && JSON.stringify(this.doc.styleDefaults) !== JSON.stringify(doc.styleDefaults)
    const prev = this.board
    this.doc = doc
    this.rev = rev
    // Stay on the current board if it still exists and still belongs to this workspace.
    const current = prev && this.boards().find((b) => b.id === prev.id)
    this.board = current ?? pickBoard(doc, this.workspaceId())
    this.lastSettings = this.st.settings
    this.bus.emit(CH_SETTINGS, this.st.settings)
    this.bus.emit(CH_GLOBALS, this.globals())
    if (stylesChanged) for (const host of this.hosts.values()) host.applyStyle()
    this.render()
    if (!prev || prev.id !== this.board.id || boardLookChanged(prev, this.board)) for (const fn of this.onBoard) fn(this.board)
  }

  /** Show another board of this workspace (and remember it as the last one used here). */
  switchTo(id: string): void {
    const b = this.boards().find((x) => x.id === id)
    if (!b || b.id === this.board.id) return
    this.board = b
    this.frozenTop = null
    this.forceBp = null
    this.root.classList.add('switching')
    this.render()
    requestAnimationFrame(() => this.root.classList.remove('switching'))
    for (const fn of this.onBoard) fn(b)
    if (!this.isPrivate) void vx.invoke('board.meta', { lastBoard: { ...this.doc.lastBoard, [this.workspaceId()]: id } })
  }

  // ---------- changes made on this page ----------
  /** Save a new version of the current board (edits, removals). */
  put(board: Board): void {
    const prev = this.board
    this.board = board
    this.doc = { ...this.doc, boards: this.doc.boards.map((b) => (b.id === board.id ? board : b)) }
    this.render()
    if (boardLookChanged(prev, board)) for (const fn of this.onBoard) fn(board)
    void vx.invoke('board.put', board)
  }

  /** Save another board (move a widget to it). */
  putOther(board: Board): void {
    this.doc = { ...this.doc, boards: this.doc.boards.map((b) => (b.id === board.id ? board : b)) }
    void vx.invoke('board.put', board)
  }

  removeWidget(id: string): void {
    if (id === CLEAN_SEARCH_ID) return
    if (this.onRemove) return this.onRemove(id)
    this.put({ ...this.board, widgets: removeWidgets(this.board.widgets, [id]).widgets })
  }

  instance(id: string): WidgetInstance | undefined {
    return this.board.widgets.find((w) => w.id === id)
  }

  /** A widget's host, on the board or inside a Group / Stack. */
  hostFor(id: string): WidgetHost | undefined {
    const top = this.hosts.get(id)
    if (top) return top
    for (const h of this.hosts.values()) {
      const m = h.members.get(id)
      if (m) return m
    }
    return undefined
  }

  /** The widgets a container shows (members that exist, minus personal ones in private windows). */
  membersOf(c: WidgetInstance): WidgetInstance[] {
    return (c.children ?? [])
      .map((id) => this.instance(id))
      .filter((w): w is WidgetInstance => !!w && !!widgetDef(w.type) && !(this.isPrivate && widgetDef(w.type)!.personal))
  }

  // ---------- rendering ----------
  /** The widgets this tab shows: clean mode keeps only search; private windows hide personal ones. */
  visibleWidgets(): WidgetInstance[] {
    let list = topLevel(this.board.widgets).filter((w) => widgetDef(w.type))
    if (this.isPrivate) list = list.filter((w) => !widgetDef(w.type)!.personal)
    if (this.st.settings.newTab.clean && !this.editing) {
      const searches = list.filter((w) => w.type === 'search')
      list = searches.length ? searches : [newInstance('search', { x: 2, y: 0 }, { id: CLEAN_SEARCH_ID, style: { surface: 'ghost', padding: 0 } })]
    }
    return list
  }

  render(): void {
    const want = this.visibleWidgets()
    const ids = new Set(want.map((w) => w.id))
    for (const [id, host] of this.hosts) {
      if (!ids.has(id)) {
        this.io.unobserve(host.el)
        host.destroy()
        this.hosts.delete(id)
      }
    }
    for (const inst of want) {
      const host = this.hosts.get(inst.id)
      let host2 = host
      if (host) host.update(inst)
      else {
        host2 = new WidgetHost(inst, this)
        this.hosts.set(inst.id, host2)
        this.root.append(host2.el)
        this.io.observe(host2.el)
      }
      if (isContainer(inst)) host2!.setMembers(this.membersOf(inst))
    }
    this.layout()
  }

  get freeform(): boolean {
    return this.board.mode === 'freeform'
  }

  /** This board uses Fibonacci sizes. */
  get fib(): boolean {
    return !this.freeform && this.board.sizing === 'fib'
  }

  breakpoint(): Breakpoint {
    // The window's page width, not what's left beside the AI panel: opening it must not rearrange widgets.
    // Boards keep their layout as the window changes size unless they ask to rearrange (Board settings).
    // Then it's the window's page width, not what's left beside the AI panel.
    if (this.forceBp) return this.forceBp
    return this.board?.reflow ? breakpointFor(Math.max(window.innerWidth, this.pageWidth)) : 'normal'
  }

  /** Rectangles for the current width (hand-placed rects win; others are derived). Grid units, or px in freeform. */
  gridRects(widgets: WidgetInstance[] = this.visibleWidgets()): Map<string, Rect> {
    const bp = this.breakpoint()
    this.bp = bp
    const base = this.board.grid.cols
    this.cols = this.freeform ? base : colsFor(base, bp, this.fib)
    if (this.freeform) return new Map(widgets.map((w) => [w.id, (bp !== 'normal' && w.layouts?.[bp]) || w.rect]))
    const items: (Item & { override?: Rect })[] = widgets.map((w) => ({
      id: w.id,
      rect: w.rect,
      locked: w.locked,
      override: bp !== 'normal' ? w.layouts?.[bp] : undefined
    }))
    const limits = (id: string) => {
      const t = widgets.find((w) => w.id === id)?.type
      return t ? limitsOn(widgetDef(t)?.size, this.fib, base, this.cols) : undefined
    }
    const laid = bp === 'normal' ? items : deriveLayout(items, base, this.cols, limits)
    // Whatever was stored, what's shown never overlaps and never falls off the side.
    return new Map(resolveOverlaps(laid, this.cols, limits).map((i) => [i.id, i.rect]))
  }

  /** Board width in px and the size of one grid cell. */
  geometry(): { left: number; width: number; colW: number; rowH: number; gap: number } {
    const b = this.board
    const avail = window.innerWidth - b.margin * 2
    const width = Math.max(240, Math.min(b.maxWidth, avail, this.forceBp === 'narrow' ? NARROW_PREVIEW : Infinity))
    const gap = b.grid.gap
    const colW = (width - gap * (this.cols - 1)) / this.cols
    return { left: (window.innerWidth - width) / 2, width, colW, rowH: b.grid.row, gap }
  }

  /** Grid (or freeform) rect → px rect relative to row 0. */
  toPx(r: Rect): PxRect {
    if (this.freeform) return { ...r }
    const { colW, rowH, gap } = this.geometry()
    return { x: r.x * (colW + gap), y: r.y * (rowH + gap), w: r.w * colW + (r.w - 1) * gap, h: r.h * rowH + (r.h - 1) * gap }
  }

  /** Content height in px (bottom of the lowest widget). */
  contentHeight(rects: Iterable<Rect> = this.grid.values()): number {
    const list = [...rects]
    if (this.freeform) return list.reduce((m, r) => Math.max(m, r.y + r.h), 0)
    const { rowH, gap } = this.geometry()
    const rows = bottomOf(list.map((rect, i) => ({ id: String(i), rect })))
    return rows ? rows * (rowH + gap) - gap : 0
  }

  /** Pinned widgets stay put while the board scrolls (not while editing or scaled to fit). */
  private pinsActive(): boolean {
    return !this.editing && this.zoom === 1
  }

  /** Place one host at a px rect (relative to row 0). */
  place(id: string, p: PxRect): void {
    const host = this.hosts.get(id)
    if (!host) return
    const s = host.el.style
    const pinned = !!this.instance(id)?.pinned && this.pinsActive()
    host.el.classList.toggle('w-pinned', pinned)
    if (pinned) {
      // Fixed to the window where it sits when the board is scrolled to the top.
      const r = this.root.getBoundingClientRect()
      const left = r.left + window.scrollX + p.x
      const top = Math.min(r.top + window.scrollY + p.y + this.top, Math.max(8, window.innerHeight - p.h - 8))
      s.left = `${left}px`
      s.top = `${top}px`
    } else {
      s.left = `${p.x}px`
      s.top = `${p.y + this.top}px`
    }
    s.width = `${p.w}px`
    s.height = `${p.h}px`
  }

  setEditing(on: boolean): void {
    this.editing = on
    this.extraRows = 0
    if (!on) this.forceBp = null
    // Keep the board still while editing (a centered board would jump as its height changes).
    // Row 0 also has to clear the edit bar at the top of the window.
    this.frozenTop = on ? Math.max(this.top, EDIT_BAR_CLEARANCE) : null
    this.render()
  }

  setForceBp(bp: Breakpoint | null): void {
    this.forceBp = bp
    this.layout()
  }

  layout(): void {
    if (!this.board) return
    const rects = this.gridRects()
    const { width, rowH, gap } = this.geometry()
    const contentH = this.contentHeight(rects.values())
    const margin = this.board.margin
    const extra = this.editing ? this.extraRows * (this.freeform ? 100 : rowH + gap) + (this.freeform ? 300 : 3 * (rowH + gap)) : 0
    // Short boards sit in the middle of the window (like the old page); long ones start at the top and scroll.
    const fits = contentH + margin * 2 < window.innerHeight
    const top = this.frozenTop ?? (this.board.align === 'center' && fits ? Math.max(margin, (window.innerHeight - contentH) / 2 - 20) : margin)
    this.top = this.editing ? Math.max(top, EDIT_BAR_CLEARANCE) : top
    const total = this.top + contentH + extra + margin
    // Scale to fit: shrink the whole board instead of scrolling (never while editing).
    this.zoom = this.board.fit === 'fit' && !this.editing && total > window.innerHeight ? Math.max(0.35, window.innerHeight / total) : 1
    this.root.style.zoom = this.zoom === 1 ? '' : String(this.zoom)
    // Only lock scrolling when the scaled board really fits (a very long board at the smallest scale still scrolls).
    document.documentElement.classList.toggle('board-fit', this.zoom !== 1 && total * this.zoom <= window.innerHeight + 1)
    this.root.style.width = `${width}px`
    this.root.style.setProperty('--board-w', `${width * this.zoom}px`)
    this.root.style.height = `${total}px`
    this.root.dataset.bp = this.bp
    this.px.clear()
    this.grid.clear()
    for (const [id, rect] of rects) {
      if (!this.hosts.has(id)) continue
      const p = this.toPx(rect)
      this.grid.set(id, rect)
      this.px.set(id, p)
      this.place(id, p)
    }
    this.layoutSnap(total * this.zoom)
    for (const fn of this.onLayout) fn()
  }

  /** Snap scrolling: one snap point per screen height. */
  private layoutSnap(height: number): void {
    const on = this.board.snapScroll && !this.editing && this.zoom === 1 && height > window.innerHeight + 4
    document.documentElement.classList.toggle('board-snap', on)
    if (!on) {
      this.snapLayer.remove()
      return
    }
    const n = Math.ceil(height / window.innerHeight)
    const pts: HTMLElement[] = []
    for (let i = 0; i < n; i++) {
      const el = document.createElement('i')
      el.style.top = `${Math.min(i * window.innerHeight, Math.max(0, height - window.innerHeight))}px`
      pts.push(el)
    }
    this.snapLayer.replaceChildren(...pts)
    if (!this.snapLayer.isConnected) document.body.append(this.snapLayer)
  }
}

/** Board options that change what's around the widgets (background, palette, scroll behavior). */
function boardLookChanged(a: Board, b: Board): boolean {
  return a.paletteId !== b.paletteId || JSON.stringify(a.background) !== JSON.stringify(b.background) || a.snapScroll !== b.snapScroll || a.fit !== b.fit
}
