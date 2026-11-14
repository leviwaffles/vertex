// The board runtime: picks the board, keeps one WidgetHost per visible widget in sync with the stored
// layout (including live updates from other open new tabs), computes each widget's rectangle for the
// current window width, and lets the board grow downward and scroll.
import { vx } from '../../../common/vx'
import { widgetDef } from '@shared/widgets/catalog'
import { breakpointFor, colsFor, deriveLayout, bottomOf, type Item } from '@shared/widgets/layout'
import { newInstance, type Board, type BoardsDoc, type Breakpoint, type Rect, type WidgetInstance } from '@shared/widgets/model'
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
  /** Pixel rectangles of the widgets as last laid out, relative to the board element. */
  readonly px = new Map<string, PxRect>()
  /** Grid rectangles at the current width, as last laid out. */
  readonly grid = new Map<string, Rect>()
  cols = 12
  bp: Breakpoint = 'normal'
  /** Distance from the board's top edge to row 0. */
  top = 0
  /** Edit mode: everything shows (clean mode is ignored), the top offset stays put, and spare rows are added below. */
  editing = false
  extraRows = 0
  private frozenTop: number | null = null
  /** Called after every layout pass (edit mode redraws its overlay). */
  readonly onLayout = new Set<() => void>()
  /** Edit mode takes over removals so they can be undone. */
  onRemove: ((id: string) => void) | null = null
  private io: IntersectionObserver
  private resolved!: ResolvedTheme
  /** The settings object last seen (bootTheme swaps in a new object on every settings change). */
  private lastSettings: Settings | null = null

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
    let t: ReturnType<typeof setTimeout> | undefined
    window.addEventListener('resize', () => {
      clearTimeout(t)
      t = setTimeout(() => {
        this.frozenTop = null
        this.layout()
      }, 60)
    })
  }

  // ---------- what widgets read ----------
  settings(): Settings {
    return this.st.settings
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

  /** Pick which board this tab shows (a fixed board, the last used one for this workspace, or the first). */
  private chooseBoard(doc: BoardsDoc): Board {
    const ws = this.workspaceId()
    const mine = doc.boards.filter((b) => b.workspaces === 'all' || b.workspaces.includes(ws))
    const list = mine.length ? mine : doc.boards
    const want = doc.openOn.mode === 'fixed' ? doc.openOn.boardId : doc.lastBoard[ws]
    return list.find((b) => b.id === want) ?? list[0]
  }

  setDoc(doc: BoardsDoc, rev: number): void {
    if (rev && rev < this.rev) return // an older broadcast arriving late
    const stylesChanged = this.doc && JSON.stringify(this.doc.styleDefaults) !== JSON.stringify(doc.styleDefaults)
    this.doc = doc
    this.rev = rev
    const current = this.board && doc.boards.find((b) => b.id === this.board.id)
    this.board = current ?? this.chooseBoard(doc)
    this.lastSettings = this.st.settings
    this.bus.emit(CH_SETTINGS, this.st.settings)
    this.bus.emit(CH_GLOBALS, this.globals())
    if (stylesChanged) for (const host of this.hosts.values()) host.applyStyle()
    this.render()
  }

  // ---------- changes made on this page ----------
  /** Save a new version of the current board (edits, removals). */
  put(board: Board): void {
    this.board = board
    this.doc = { ...this.doc, boards: this.doc.boards.map((b) => (b.id === board.id ? board : b)) }
    this.render()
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
    this.put({ ...this.board, widgets: this.board.widgets.filter((w) => w.id !== id) })
  }

  instance(id: string): WidgetInstance | undefined {
    return this.board.widgets.find((w) => w.id === id)
  }

  // ---------- rendering ----------
  /** The widgets this tab shows: clean mode keeps only search; private windows hide personal ones. */
  visibleWidgets(): WidgetInstance[] {
    let list = this.board.widgets.filter((w) => widgetDef(w.type))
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
      if (host) host.update(inst)
      else {
        const nh = new WidgetHost(inst, this)
        this.hosts.set(inst.id, nh)
        this.root.append(nh.el)
        this.io.observe(nh.el)
      }
    }
    this.layout()
  }

  get freeform(): boolean {
    return this.board.mode === 'freeform'
  }

  /** Rectangles for the current window width (hand-placed rects win; others are derived). Grid units, or px in freeform. */
  gridRects(widgets: WidgetInstance[] = this.visibleWidgets()): Map<string, Rect> {
    const bp = breakpointFor(window.innerWidth)
    this.bp = bp
    const base = this.board.grid.cols
    this.cols = this.freeform ? base : colsFor(base, bp)
    if (this.freeform) return new Map(widgets.map((w) => [w.id, (bp !== 'normal' && w.layouts?.[bp]) || w.rect]))
    const items: (Item & { override?: Rect })[] = widgets.map((w) => ({
      id: w.id,
      rect: w.rect,
      locked: w.locked,
      override: bp !== 'normal' ? w.layouts?.[bp] : undefined
    }))
    const limits = (id: string) => {
      const t = widgets.find((w) => w.id === id)?.type
      return t ? widgetDef(t)?.size : undefined
    }
    const laid = bp === 'normal' ? items : deriveLayout(items, base, this.cols, limits)
    return new Map(laid.map((i) => [i.id, i.rect]))
  }

  /** Board width in px and the size of one grid cell. */
  geometry(): { left: number; width: number; colW: number; rowH: number; gap: number } {
    const b = this.board
    const width = Math.max(240, Math.min(b.maxWidth, window.innerWidth - b.margin * 2))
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

  /** Place one host at a px rect (relative to row 0). */
  place(id: string, p: PxRect): void {
    const host = this.hosts.get(id)
    if (!host) return
    const s = host.el.style
    s.left = `${p.x}px`
    s.top = `${p.y + this.top}px`
    s.width = `${p.w}px`
    s.height = `${p.h}px`
  }

  setEditing(on: boolean): void {
    this.editing = on
    this.extraRows = 0
    // Keep the board still while editing (a centered board would jump as its height changes).
    this.frozenTop = on ? this.top : null
    this.render()
  }

  layout(): void {
    if (!this.board) return
    const rects = this.gridRects()
    const { width, rowH, gap } = this.geometry()
    const contentH = this.contentHeight(rects.values())
    const margin = this.board.margin
    const extra = this.editing ? this.extraRows * (this.freeform ? 100 : rowH + gap) + (this.freeform ? 300 : 3 * (rowH + gap)) : 0
    // Short boards sit in the middle of the window (like the old page); long ones start at the top and scroll.
    const top =
      this.frozenTop ?? (this.board.align === 'center' && contentH + margin * 2 < window.innerHeight ? Math.max(margin, (window.innerHeight - contentH) / 2 - 20) : margin)
    this.top = top
    this.root.style.width = `${width}px`
    this.root.style.setProperty('--board-w', `${width}px`)
    this.root.style.height = `${top + contentH + extra + margin}px`
    this.px.clear()
    this.grid.clear()
    for (const [id, rect] of rects) {
      if (!this.hosts.has(id)) continue
      const p = this.toPx(rect)
      this.grid.set(id, rect)
      this.px.set(id, p)
      this.place(id, p)
    }
    for (const fn of this.onLayout) fn()
  }
}
