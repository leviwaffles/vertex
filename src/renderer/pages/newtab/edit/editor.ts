// Edit mode for the board: select (click, Shift+click, marquee), move and resize with the pointer or
// keyboard, alignment guides with the crossing-dot motif, the gallery, settings and style panels,
// copy / paste / duplicate (also across boards and new tabs), lock, remove with undo, and undo/redo for
// every layout and style change. Outside edit mode the board can't be moved by accident; the only
// things available are the right-click menu, Ctrl+E and undo after a removal.
import { h } from '../../../common/dom'
import { icons } from '../../../common/icons'
import { vx } from '../../../common/vx'
import { widgetDef } from '@shared/widgets/catalog'
import { History } from '@shared/widgets/history'
import {
  alignRects,
  clampRect,
  compact,
  distributeRects,
  firstFree,
  limitsOn,
  guidesFor,
  moveMany,
  moveWithPush,
  moveWithSwap,
  overlaps,
  type AlignEdge,
  type Item,
  type Limits
} from '@shared/widgets/layout'
import { cleanInstance, newId, newInstance, type Board, type Breakpoint, type Rect, type WidgetInstance } from '@shared/widgets/model'
import { CLEAN_SEARCH_ID, type PxRect, type Runtime } from '../runtime/runtime'
import { closeGallery, galleryOpen, openGallery, refreshGallery } from './gallery'
import { closePanel, openPanel, panelOpen } from './panel'
import { boardPanelOpen, closeBoardPanel, openBoardPanel, refreshBoardPanel } from './boardpanel'
import { closeGlassPop, openGlassPop, refreshGlassPop, withoutGlass } from './glasspop'
import { closeMenu, dismissToast, showMenu, toast, type MenuItem } from './ui'
import { SIZE_PRESETS, snapSpan, snapX, stepSpan, stepX } from '@shared/widgets/fibsize'
import { containerOf, copyWithMembers, groupInto, isContainer, memberIds, removeWidgets, reorderMember, takeOut, topLevel, MAX_MEMBERS } from '@shared/widgets/groups'
import { askKeepData } from './keepdata'

const CLIP = 'vx-widget-clipboard'
/** A widget on the board itself (not one inside a Group or Stack). */
const TOP = 'section.w:not(.w-member)'
const HANDLES = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] as const
type Dir = (typeof HANDLES)[number]
const EDGE_ZONE = 56
/** Fastest auto-scroll while dragging near the top or bottom edge, in px per second. */
const MAX_SCROLL = 900

const svgIcon = (body: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`
const ALIGN_ICONS: Record<AlignEdge | 'dx' | 'dy', string> = {
  left: svgIcon('<path d="M4 3v18"/><rect x="7" y="6" width="12" height="4" rx="1"/><rect x="7" y="14" width="7" height="4" rx="1"/>'),
  center: svgIcon('<path d="M12 3v18"/><rect x="5" y="6" width="14" height="4" rx="1"/><rect x="8" y="14" width="8" height="4" rx="1"/>'),
  right: svgIcon('<path d="M20 3v18"/><rect x="5" y="6" width="12" height="4" rx="1"/><rect x="10" y="14" width="7" height="4" rx="1"/>'),
  top: svgIcon('<path d="M3 4h18"/><rect x="6" y="7" width="4" height="12" rx="1"/><rect x="14" y="7" width="4" height="7" rx="1"/>'),
  middle: svgIcon('<path d="M3 12h18"/><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="8" width="4" height="8" rx="1"/>'),
  bottom: svgIcon('<path d="M3 20h18"/><rect x="6" y="5" width="4" height="12" rx="1"/><rect x="14" y="10" width="4" height="7" rx="1"/>'),
  dx: svgIcon('<path d="M3 4v16M21 4v16"/><rect x="9" y="8" width="6" height="8" rx="1"/>'),
  dy: svgIcon('<path d="M4 3h16M4 21h16"/><rect x="8" y="9" width="8" height="6" rx="1"/>')
}
const ALIGN_LABELS: Record<AlignEdge, string> = { left: 'Align left edges', center: 'Align centers', right: 'Align right edges', top: 'Align tops', middle: 'Align middles', bottom: 'Align bottoms' }

const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))

interface Drag {
  kind: 'move' | 'resize' | 'marquee' | 'add'
  pointerId: number
  sx: number
  sy: number
  scroll0: number
  started: boolean
  ids: string[]
  primary: string
  dir?: Dir
  start: Map<string, PxRect>
  startGrid: Map<string, Rect>
  result: Map<string, Rect> | null
  addType?: string
  chip?: HTMLElement
  additive?: boolean
  base?: Set<string>
  lx: number
  ly: number
}

export class Editor {
  on = false
  readonly sel = new Set<string>()
  readonly history = new History<Board>(100)
  private layer: HTMLElement
  private dots: HTMLElement
  private guides: SVGSVGElement
  private marquee: HTMLElement
  private ghosts: HTMLElement
  private bar: HTMLElement
  private drag: Drag | null = null
  private raf = 0
  /** A click is focusing a widget (keyboard focus selects it; a click decides for itself). */
  private pointerFocus = false

  constructor(
    readonly rt: Runtime
  ) {
    this.dots = h('div.grid-dots', { 'aria-hidden': 'true' })
    this.guides = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    this.guides.classList.add('guides')
    this.guides.setAttribute('aria-hidden', 'true')
    this.marquee = h('div.marquee', { hidden: true })
    this.ghosts = h('div.ghosts', { 'aria-hidden': 'true' })
    this.layer = h('div.edit-layer', this.dots, this.ghosts)
    this.bar = h('div.editbar', { role: 'toolbar', 'aria-label': 'Edit board' })
    rt.onLayout.add(() => this.decorate())
    rt.onRemove = (id) => this.remove([id])
    // Another board: its own undo history and selection start fresh.
    let shown = ''
    rt.onBoard.add((b) => {
      if (b.id === shown) return
      shown = b.id
      this.history.clear()
      this.sel.clear()
      closePanel()
      refreshBoardPanel(this.boardHost())
      refreshGallery(this.rt)
      this.drawBar()
    })

    document.addEventListener('pointerdown', (e) => this.pointerDown(e))
    document.addEventListener('keydown', (e) => this.key(e))
    document.addEventListener('contextmenu', (e) => this.context(e))
    rt.root.addEventListener('focusin', (e) => {
      const w = (e.target as HTMLElement).closest?.(TOP) as HTMLElement | null
      if (this.on && !this.pointerFocus && w?.dataset.id && !this.sel.has(w.dataset.id) && !this.drag) this.select([w.dataset.id])
    })
    rt.root.addEventListener('dblclick', (e) => {
      const w = (e.target as HTMLElement).closest(TOP) as HTMLElement | null
      if (this.on && w?.dataset.id) this.openPanel([w.dataset.id], 'settings')
    })
  }

  // ---------- entering / leaving ----------
  /** The Customize button in the corner dock (shown on hover). */
  dockButton(): HTMLElement {
    return h('button.icon-btn.customize', {
      type: 'button',
      title: 'Customize this page (Ctrl+E)',
      'aria-label': 'Customize this page',
      html: icons.grid,
      onclick: () => this.toggle(true)
    })
  }

  toggle(on = !this.on): void {
    if (on === this.on) return
    if (on && this.rt.isPrivate) {
      toast('Customize the new tab from a normal window')
      return
    }
    this.on = on
    closeMenu()
    document.documentElement.classList.toggle('board-editing', on)
    void vx.invoke('board.editing', on).catch(() => undefined)
    if (on) {
      this.rt.root.prepend(this.layer)
      this.rt.root.append(this.marquee)
      this.rt.root.append(this.guides as unknown as HTMLElement)
      document.body.append(this.bar)
    } else {
      this.sel.clear()
      closeGallery()
      closePanel()
      closeBoardPanel()
      this.layer.remove()
      this.marquee.remove()
      this.guides.remove()
      this.bar.remove()
      for (const host of this.rt.hosts.values()) {
        host.el.querySelector(':scope > .w-edit')?.remove()
        host.el.removeAttribute('tabindex')
        host.el.removeAttribute('aria-selected')
        host.el.classList.remove('sel', 'locked')
      }
    }
    // Leaving edit mode trims the spare rows at the bottom.
    this.rt.setEditing(on)
    this.drawBar()
  }

  // ---------- board changes ----------
  /** Save a new board as one undo step. */
  apply(board: Board, key = ''): void {
    this.history.record(this.rt.board, key)
    this.rt.put(board)
    this.afterChange()
  }

  /** Settings or boards changed elsewhere: an open glass popover follows. */
  settingsChanged(): void {
    refreshGlassPop()
  }

  private afterChange(): void {
    for (const id of [...this.sel]) if (!this.rt.instance(id)) this.sel.delete(id)
    this.drawBar()
    refreshGallery(this.rt)
    const p = panelOpen()
    if (p && !p.ids.every((id) => this.rt.instance(id))) closePanel()
  }

  /** Change some instances as one undo step. */
  update(ids: string[], fn: (w: WidgetInstance) => WidgetInstance, key = ''): void {
    const set = new Set(ids)
    this.apply({ ...this.rt.board, widgets: this.rt.board.widgets.map((w) => (set.has(w.id) ? fn(w) : w)) }, key)
  }

  undo(): void {
    const prev = this.history.undo(this.rt.board)
    if (!prev) return
    dismissToast()
    this.rt.put(prev)
    this.afterChange()
    refreshGlassPop()
    this.refreshPanel()
    refreshBoardPanel(this.boardHost())
  }

  redo(): void {
    const next = this.history.redo(this.rt.board)
    if (!next) return
    this.rt.put(next)
    this.afterChange()
    refreshGlassPop()
    this.refreshPanel()
    refreshBoardPanel(this.boardHost())
  }

  private refreshPanel(): void {
    const p = panelOpen()
    if (p) this.openPanel(p.ids, p.tab)
  }

  /** Items for the layout engine at the current width. */
  private items(): Item[] {
    return [...this.rt.grid].map(([id, rect]) => ({ id, rect, locked: !!this.rt.instance(id)?.locked }))
  }

  private limits(id: string): Limits | undefined {
    if (this.rt.freeform) return undefined
    const t = this.rt.instance(id)?.type
    return t ? limitsOn(widgetDef(t)?.size, this.rt.fib, this.rt.board.grid.cols, this.rt.cols) : undefined
  }

  /**
   * Save rects for the current width. At the normal width they are the widgets' main rects; at narrow
   * or wide widths the whole layout for that width becomes hand-placed (so it stops being derived).
   */
  commitRects(rects: Map<string, Rect>, key = 'layout', board: Board = this.rt.board): void {
    this.apply(this.withRects(board, rects), key)
  }

  private withRects(board: Board, rects: Map<string, Rect>): Board {
    const bp = this.rt.freeform ? 'normal' : this.rt.bp
    let all = new Map(this.rt.grid)
    for (const [id, r] of rects) all.set(id, r)
    if (board.compact && !this.rt.freeform) {
      all = new Map(compact([...all].map(([id, rect]) => ({ id, rect, locked: !!board.widgets.find((w) => w.id === id)?.locked }))).map((i) => [i.id, i.rect]))
    }
    const members = memberIds(board.widgets)
    const widgets = board.widgets.map((w) => {
      const r = all.get(w.id)
      if (!r || members.has(w.id)) return w
      if (bp === 'normal') return { ...w, rect: r }
      return { ...w, layouts: { ...w.layouts, [bp]: r } }
    })
    return { ...board, widgets }
  }

  // ---------- selection ----------
  select(ids: string[], additive = false): void {
    if (!additive) this.sel.clear()
    for (const id of ids) this.sel.add(id)
    this.drawSelection()
  }

  private drawSelection(): void {
    for (const [id, host] of this.rt.hosts) {
      const on = this.sel.has(id)
      host.el.classList.toggle('sel', on)
      if (this.on) host.el.setAttribute('aria-selected', String(on))
    }
    this.drawBar()
  }

  // ---------- decorations ----------
  /** Handles and the small toolbar on every widget (edit mode), grid dots, lock state. */
  private decorate(): void {
    if (!this.on) return
    const { colW, rowH, gap } = this.rt.geometry()
    const ds = this.dots.style
    ds.top = `${this.rt.top}px`
    if (this.rt.freeform) {
      ds.backgroundSize = '24px 24px'
      ds.backgroundPosition = '0 0'
    } else {
      ds.backgroundSize = `${colW + gap}px ${rowH + gap}px`
      ds.backgroundPosition = `${-gap / 2}px ${-gap / 2}px`
    }
    const boardLocked = this.rt.board.locked
    for (const [id, host] of this.rt.hosts) {
      const inst = this.rt.instance(id)
      const locked = !!inst?.locked || boardLocked || id === CLEAN_SEARCH_ID
      host.el.tabIndex = 0
      host.el.classList.toggle('locked', locked)
      host.el.classList.toggle('sel', this.sel.has(id))
      let deco = host.el.querySelector(':scope > .w-edit') as HTMLElement | null
      if (!deco) {
        deco = h('div.w-edit', ...HANDLES.map((d) => h(`span.wh.wh-${d}`, { dataset: { dir: d } })), h('div.w-tools'))
        host.el.append(deco)
      }
      const tools = deco.querySelector('.w-tools') as HTMLElement
      const def = inst && widgetDef(inst.type)
      const key = `${locked}|${!!inst?.locked}|${!!inst?.pinned}|${!!def?.settings.length}|${!!def?.multi}`
      if (tools.dataset.key === key) continue
      tools.dataset.key = key
      const btn = (title: string, icon: string, run: () => void, disabled = false) =>
        h('button.wt', {
          type: 'button',
          title,
          'aria-label': title,
          html: icon,
          disabled,
          onpointerdown: (e: PointerEvent) => e.stopPropagation(),
          onclick: (e: MouseEvent) => {
            e.stopPropagation()
            run()
          }
        })
      tools.replaceChildren(
        btn('Settings', icons.settings, () => this.openPanel([id], 'settings'), !def?.settings.length),
        btn('Style', icons.palette, () => this.openPanel(this.sel.has(id) ? [...this.sel] : [id], 'style')),
        btn('Duplicate', icons.copy, () => this.duplicate([id]), !def?.multi || boardLocked),
        btn(inst?.locked ? 'Unlock' : 'Lock', inst?.locked ? icons.lock : icons.unlock, () => this.update([id], (w) => ({ ...w, locked: !w.locked || undefined }), 'lock'), boardLocked),
        btn(inst?.pinned ? 'Unpin from screen' : 'Pin to screen (stays put while the board scrolls)', icons.pin, () => this.update([id], (w) => ({ ...w, pinned: !w.pinned || undefined }), 'pin'), boardLocked),
        btn('Remove', icons.trash, () => this.remove([id]), boardLocked)
      )
      tools.querySelector('.wt:nth-child(5)')?.classList.toggle('on', !!inst?.pinned)
    }
  }

  private drawBar(): void {
    if (!this.on) {
      this.bar.replaceChildren()
      return
    }
    const n = this.sel.size
    const locked = this.rt.board.locked
    const b = (label: string, icon: string, run: () => void, opts: { disabled?: boolean; text?: boolean; cls?: string; pressed?: boolean } = {}) =>
      h(`button.eb${opts.text ? '.text' : ''}${opts.cls ? '.' + opts.cls : ''}`, { type: 'button', title: label, 'aria-label': label, 'aria-pressed': opts.pressed === undefined ? undefined : String(opts.pressed), disabled: opts.disabled, onclick: run }, h('span.ic', { html: icon }), opts.text ? h('span', label) : null)
    const sep = () => h('span.ebsep')
    const parts: HTMLElement[] = [
      b('Add widget', icons.plus, () => this.openGallery(), { text: true, disabled: locked, cls: 'add' }),
      sep(),
      b('Undo (Ctrl+Z)', icons.undo, () => this.undo(), { disabled: !this.history.canUndo }),
      b('Redo (Ctrl+Shift+Z)', icons.undo, () => this.redo(), { disabled: !this.history.canRedo, cls: 'redo' })
    ]
    if (n) {
      parts.push(sep(), h('span.ebcount', `${n} selected`))
      if (n >= 2 && !locked) for (const e of ['left', 'center', 'right', 'top', 'middle', 'bottom'] as AlignEdge[]) parts.push(b(ALIGN_LABELS[e], ALIGN_ICONS[e], () => this.align(e)))
      if (n >= 3 && !locked) parts.push(b('Distribute horizontally', ALIGN_ICONS.dx, () => this.distribute('x')), b('Distribute vertically', ALIGN_ICONS.dy, () => this.distribute('y')))
      parts.push(
        ...(n >= 2 ? [b('Group: put them on one card', icons.group, () => this.group('group'), { disabled: locked || !this.canGroup() }), b('Stack: put them in one spot with tabs', icons.stack, () => this.group('stack'), { disabled: locked || !this.canGroup() })] : []),
        ...(n === 1 && isContainer(this.rt.instance([...this.sel][0])) ? [b('Ungroup', icons.grid, () => this.ungroup([...this.sel][0]), { disabled: locked })] : []),
        b('Duplicate (Ctrl+D)', icons.copy, () => this.duplicate([...this.sel]), { disabled: locked }),
        b('Style', icons.palette, () => this.openPanel([...this.sel], 'style')),
        b('Remove (Delete)', icons.trash, () => this.remove([...this.sel]), { disabled: locked })
      )
    }
    // Width: preview and edit the narrow / normal / wide layouts without resizing the window.
    const bp = this.rt.forceBp
    const width = h(
      'div.ebwidth',
      { role: 'radiogroup', 'aria-label': 'Layout width' },
      ...([null, 'narrow', 'normal', 'wide'] as const).map((v) =>
        h(`button${v === bp ? '.on' : ''}`, { type: 'button', role: 'radio', 'aria-checked': String(v === bp), title: v ? `Edit the ${v} layout` : 'Layout for this window’s width', onclick: () => this.setWidth(v) }, v ? v[0].toUpperCase() + v.slice(1) : 'Auto')
      )
    )
    parts.push(sep(), width)
    if (this.rt.bp !== 'normal' && !this.rt.freeform && this.rt.board.widgets.some((w) => w.layouts?.[this.rt.bp as 'narrow' | 'wide'])) parts.push(b(`Reset the ${this.rt.bp} layout (go back to following the main layout)`, icons.reload, () => this.resetWidth(), { disabled: locked }))
    parts.push(
      sep(),
      b('Boards', icons.layers, () => this.openBoards(), { text: true }),
      b(locked ? 'Unlock board' : 'Lock board', locked ? icons.lock : icons.unlock, () => this.apply({ ...this.rt.board, locked: !locked }, 'board-lock'), { pressed: locked }),
      b('Done', icons.check, () => this.toggle(false), { text: true, cls: 'done' })
    )
    this.bar.replaceChildren(...parts)
    this.bar.classList.toggle('locked', locked)
  }

  // ---------- panels ----------
  private boardHost() {
    return { rt: this.rt, apply: (board: Board, key: string) => this.apply(board, key) }
  }

  openBoards(): void {
    closeGallery()
    closePanel()
    openBoardPanel(this.boardHost())
  }

  setWidth(bp: Breakpoint | null): void {
    this.rt.setForceBp(bp)
    this.sel.clear()
    this.drawBar()
  }

  /** Forget hand-placed rects for the width being shown, so it follows the main layout again. */
  resetWidth(): void {
    const bp = this.rt.bp
    if (bp === 'normal') return
    this.apply({ ...this.rt.board, widgets: this.rt.board.widgets.map((w) => (w.layouts?.[bp] ? { ...w, layouts: dropKey(w.layouts, bp) } : w)) }, 'reset-width')
  }

  openGlass(id: string): void {
    openGlassPop({ rt: this.rt, update: (i, fn, key) => this.update([i], fn, key) }, id)
  }

  openPanel(ids: string[], tab: 'settings' | 'style'): void {
    closeGlassPop()
    closeGallery()
    closeBoardPanel()
    openPanel(
      {
        rt: this.rt,
        update: (i, fn, key) => this.update(i, fn, key),
        onClose: () => this.rt.root.focus(),
        groups: {
          open: (id, t) => this.openPanel([id], t),
          takeOut: (cid, id) => (this.takeOutMembers(cid, [id]), this.refreshPanel()),
          move: (cid, id, d) => (this.moveMember(cid, id, d), this.refreshPanel()),
          put: (cid, id) => (this.putInto(cid, id), this.refreshPanel())
        }
      },
      ids,
      tab
    )
  }

  openGallery(): void {
    if (!this.on) this.toggle(true)
    if (!this.on || this.rt.board.locked) return
    closePanel()
    closeBoardPanel()
    openGallery({ rt: this.rt, add: (type) => this.add(type), dragAdd: (type, e) => this.startAddDrag(type, e), onClose: () => undefined })
  }

  // ---------- add / remove / duplicate / clipboard ----------
  private asking = false
  /** Where a new w×h widget goes at the current width (first free spot). */
  private freeSpot(w: number, h: number, extra: Item[] = []): Rect {
    const items = [...this.items(), ...extra]
    if (this.rt.freeform) {
      const px = { w: w * 80, h: h * 72 }
      const bottom = items.reduce((m, i) => Math.max(m, i.rect.y + i.rect.h), 0)
      return { x: 0, y: bottom ? bottom + this.rt.board.grid.gap : 0, ...px }
    }
    return firstFree(items, w, h, this.rt.cols)
  }

  /** The main (normal-width) rect for a widget placed at `rect` in the current layout. */
  private placed(inst: WidgetInstance, rect: Rect, baseTaken: Item[]): WidgetInstance {
    if (this.rt.bp === 'normal' || this.rt.freeform) return { ...inst, rect }
    // Narrow / wide: it gets a hand-placed rect here and a free spot in the main layout.
    const base = firstFree(baseTaken, inst.rect.w, inst.rect.h, this.rt.board.grid.cols)
    return { ...inst, rect: base, layouts: { [this.rt.bp]: rect } }
  }

  add(type: string, at?: Rect): void {
    const def = widgetDef(type)
    if (!def || this.rt.board.locked) return
    if (!def.multi && this.rt.board.widgets.some((w) => w.type === type)) {
      toast(`${def.name} is already on this board`)
      return
    }
    // Custom code you add yourself is yours, so it runs; imported code stays off until approved.
    const fresh = newInstance(type, { x: 0, y: 0 }, type === 'customcode' ? { approved: true } : {})
    const rect = at ?? this.freeSpot(fresh.rect.w, fresh.rect.h)
    const inst = this.placed(fresh, rect, this.rt.board.widgets.map((w) => ({ id: w.id, rect: w.rect })))
    // Anything it lands on moves down (drag-and-drop can drop onto other widgets).
    const items = [...this.items(), { id: inst.id, rect }]
    const pushed = this.rt.freeform && this.rt.board.collision === 'overlap' ? items : (moveWithPush(items, inst.id, rect) ?? items)
    const rects = new Map(pushed.map((i) => [i.id, i.rect]))
    this.commitRects(rects, 'add', { ...this.rt.board, widgets: [...this.rt.board.widgets, inst] })
    this.select([inst.id])
    requestAnimationFrame(() => this.rt.hosts.get(inst.id)?.el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
  }

  /** `moving`: a cut, so nothing is being given up. */
  remove(ids: string[], moving = false): void {
    const set = new Set(ids.filter((id) => id !== CLEAN_SEARCH_ID && this.rt.instance(id)))
    if (!set.size || (this.on && this.rt.board.locked)) return
    const all = [...removeWidgets(this.rt.board.widgets, set).removed]
    if (!moving && !this.rt.isPrivate && all.some((id) => widgetDef(this.rt.instance(id)?.type ?? '')?.bible)) {
      if (this.asking) return
      this.asking = true
      void askKeepData(all).then((ok) => {
        this.asking = false
        if (ok) this.remove(ids, true)
      })
      return
    }
    const names = [...set].map((id) => widgetDef(this.rt.instance(id)!.type)?.name ?? 'Widget')
    this.apply({ ...this.rt.board, widgets: removeWidgets(this.rt.board.widgets, set).widgets }, 'remove')
    toast(set.size === 1 ? `Removed ${names[0]}` : `Removed ${set.size} widgets`, { label: 'Undo', run: () => this.undo() })
  }

  /** Copies of instances placed in free spots, keeping their settings, style and data. */
  private insertCopies(src: WidgetInstance[]): void {
    if (this.rt.board.locked) return
    const taken: Item[] = []
    const baseTaken: Item[] = this.rt.board.widgets.map((w) => ({ id: w.id, rect: w.rect }))
    const added: WidgetInstance[] = []
    const copies: [string, string][] = []
    let skipped = 0
    // Groups and Stacks are copied whole: their members come along and point at the copies.
    const { items, pairs, members } = copyWithMembers(this.rt.board.widgets, src, () => newId('w'))
    const fromOf = new Map(pairs.map(([a, b]) => [b, a]))
    const dropped = new Set<string>()
    for (const s of items) {
      const def = widgetDef(s.type)
      if (!def || (!def.multi && (this.rt.board.widgets.some((w) => w.type === s.type) || added.some((w) => w.type === s.type)))) {
        skipped++
        dropped.add(s.id)
        continue
      }
      const id = s.id
      if (members.has(id)) {
        // Inside a copied container: not on the grid; keeps its own rect for when it's taken out.
        added.push({ ...s, locked: undefined, layouts: undefined, pinned: undefined })
        copies.push([fromOf.get(id)!, id])
        continue
      }
      const r = this.rt.freeform ? { ...s.rect, x: s.rect.x + 24, y: s.rect.y + 24 } : this.freeSpot(s.rect.w, s.rect.h, taken)
      const inst = this.placed({ ...s, locked: undefined, layouts: undefined }, r, baseTaken)
      taken.push({ id, rect: r })
      baseTaken.push({ id, rect: inst.rect })
      added.push(inst)
      copies.push([fromOf.get(id)!, id])
    }
    for (const w of added) if (w.children) w.children = w.children.filter((c) => !dropped.has(c))
    if (skipped) toast(skipped === src.length ? 'Only one of that widget fits on a board' : `${skipped} widget${skipped > 1 ? 's' : ''} skipped (only one allowed per board)`)
    if (!added.length) return
    this.apply({ ...this.rt.board, widgets: [...this.rt.board.widgets, ...added] }, 'paste')
    for (const [from, to] of copies) void vx.invoke('wdata.copy', from, to).catch(() => undefined)
    this.select(added.filter((w) => !members.has(w.id)).map((w) => w.id))
  }

  duplicate(ids: string[]): void {
    this.insertCopies(ids.map((id) => this.rt.instance(id)).filter((w): w is WidgetInstance => !!w && w.id !== CLEAN_SEARCH_ID))
  }

  copy(cut = false): void {
    const picked = [...this.sel].map((id) => this.rt.instance(id)).filter((w): w is WidgetInstance => !!w)
    if (!picked.length) return
    // A Group or Stack is copied with the widgets inside it.
    const list = [...picked, ...picked.flatMap((w) => (isContainer(w) ? this.rt.membersOf(w) : []))]
    try {
      localStorage.setItem(CLIP, JSON.stringify({ items: list }))
    } catch {
      return toast('Couldn’t copy')
    }
    if (cut) this.remove(picked.map((w) => w.id), true)
    else toast(picked.length === 1 ? 'Widget copied' : `${picked.length} widgets copied`)
  }

  paste(): void {
    let raw: unknown
    try {
      raw = JSON.parse(localStorage.getItem(CLIP) ?? 'null')
    } catch {
      raw = null
    }
    const items = raw && typeof raw === 'object' && Array.isArray((raw as { items?: unknown }).items) ? (raw as { items: unknown[] }).items : []
    // The clipboard is shared by every new tab, so it's validated like an import.
    const list = items.slice(0, 50).map((x) => cleanInstance(x, this.rt.freeform)).filter((w): w is WidgetInstance => !!w)
    if (!list.length) return toast('Nothing to paste')
    this.insertCopies(list)
  }

  moveToBoard(id: string, boardId: string): void {
    const inst = this.rt.instance(id)
    const target = this.rt.doc.boards.find((b) => b.id === boardId)
    if (!inst || !target) return
    const def = widgetDef(inst.type)
    if (def && !def.multi && target.widgets.some((w) => w.type === inst.type)) return toast(`${target.name} already has ${def.name}`)
    const rect = firstFree(topLevel(target.widgets).map((w) => ({ id: w.id, rect: w.rect })), inst.rect.w, inst.rect.h, target.grid.cols)
    // A Group or Stack takes its members along; a member moves out of its container.
    const members = isContainer(inst) ? this.rt.membersOf(inst) : []
    const clash = members.map((m) => widgetDef(m.type)).find((d) => d && !d.multi && target.widgets.some((w) => w.type === d.type))
    if (clash) return toast(`${target.name} already has ${clash.name}`)
    const moved = { ...inst, rect, layouts: undefined, children: isContainer(inst) ? members.map((m) => m.id) : undefined }
    this.rt.putOther({ ...target, widgets: [...target.widgets, moved, ...members] })
    this.apply({ ...this.rt.board, widgets: removeWidgets(this.rt.board.widgets, [id]).widgets }, 'move-board')
    this.history.clear() // the other board changed too; undoing only half of that would duplicate the widget
    this.drawBar()
    toast(`Moved to ${target.name}`)
  }

  // ---------- group / stack ----------
  /** Selected widgets that can go into a new container (not containers, not already inside one). */
  private groupable(): string[] {
    const inside = memberIds(this.rt.board.widgets)
    return [...this.sel].filter((id) => id !== CLEAN_SEARCH_ID && !inside.has(id) && !isContainer(this.rt.instance(id)))
  }

  canGroup(): boolean {
    return this.groupable().length >= 2
  }

  /** Put the selected widgets into a new Group or Stack where they were. */
  group(type: 'group' | 'stack'): void {
    const def = widgetDef(type)
    const ids = this.groupable()
    if (!def || this.rt.board.locked || ids.length < 2) return
    if (ids.length > MAX_MEMBERS) toast(`A ${def.name.toLowerCase()} holds up to ${MAX_MEMBERS} widgets; the first ${MAX_MEMBERS} went in`)
    const made = groupInto(this.rt.board, ids, newInstance(type, { x: 0, y: 0 }), def.size, this.rt.board.grid.cols)
    const fit = { min: def.size.min, max: def.size.max, fib: true }
    const next = made && this.rt.fib ? { ...made, widgets: made.widgets.map((w) => (isContainer(w) ? { ...w, rect: clampRect(w.rect, made.grid.cols, fit) } : w)) } : made
    if (!next) return
    const c = next.widgets[next.widgets.length - 1]
    this.apply(this.settleMain(next, [c.id]), type)
    this.select([c.id])
  }

  /** Take everything out of a container and remove it. */
  ungroup(id: string): void {
    const c = this.rt.instance(id)
    if (!c || !isContainer(c) || this.rt.board.locked) return
    const out = c.children ?? []
    this.apply(this.settleMain(takeOut(this.rt.board, id), out), 'ungroup')
    this.select(out.filter((x) => this.rt.instance(x)))
  }

  /** Take some members out of a container (the container stays, unless it's left empty). */
  takeOutMembers(containerId: string, ids: string[]): void {
    if (this.rt.board.locked) return
    this.apply(this.settleMain(takeOut(this.rt.board, containerId, ids), ids), 'take-out')
  }

  /** Put a widget from the board into a container. */
  putInto(containerId: string, id: string): void {
    const c = this.rt.instance(containerId)
    const w = this.rt.instance(id)
    if (!c || !w || !isContainer(c) || isContainer(w) || containerOf(this.rt.board.widgets, id) || (c.children?.length ?? 0) >= MAX_MEMBERS || this.rt.board.locked) return
    this.apply(
      { ...this.rt.board, widgets: this.rt.board.widgets.map((x) => (x.id === containerId ? { ...x, children: [...(x.children ?? []), id] } : x.id === id ? { ...x, layouts: undefined, locked: undefined, pinned: undefined } : x)) },
      'put-in'
    )
  }

  moveMember(containerId: string, id: string, delta: -1 | 1): void {
    this.apply(reorderMember(this.rt.board, containerId, id, delta), `order:${containerId}`)
  }

  /**
   * Widgets placed by group/ungroup may land on others: push those down in the main layout (each
   * width's layout follows the main one unless it was placed by hand).
   */
  private settleMain(board: Board, placed: string[]): Board {
    if (board.mode === 'freeform') return board
    let items: Item[] = topLevel(board.widgets).map((w) => ({ id: w.id, rect: w.rect, locked: !!w.locked }))
    for (const id of placed) {
      const it = items.find((i) => i.id === id)
      if (it) items = moveWithPush(items, id, it.rect) ?? items
    }
    const rects = new Map(items.map((i) => [i.id, i.rect]))
    return { ...board, widgets: board.widgets.map((w) => (rects.has(w.id) ? { ...w, rect: rects.get(w.id)! } : w)) }
  }

  // ---------- align / distribute / nudge ----------
  private movable(): string[] {
    return [...this.sel].filter((id) => !this.rt.instance(id)?.locked && this.rt.grid.has(id))
  }

  align(edge: AlignEdge): void {
    const ids = this.movable()
    if (ids.length < 2) return
    this.placeMany(alignRects(new Map(ids.map((id) => [id, this.rt.grid.get(id)!])), edge, !this.rt.freeform), 'align')
  }

  distribute(axis: 'x' | 'y'): void {
    const ids = this.movable()
    if (ids.length < 3) return
    this.placeMany(distributeRects(new Map(ids.map((id) => [id, this.rt.grid.get(id)!])), axis, !this.rt.freeform), 'distribute')
  }

  private placeMany(targets: Map<string, Rect>, key: string): void {
    const clamped = new Map([...targets].map(([id, r]) => [id, this.rt.freeform ? r : clampRect(r, this.rt.cols, this.limits(id))]))
    // Aligned widgets may now overlap each other: settle them in reading order first.
    const settled = this.rt.freeform ? clamped : settle(clamped)
    const out = moveMany(this.items(), settled)
    if (!out) return toast('A locked widget is in the way')
    this.commitRects(new Map(out.map((i) => [i.id, i.rect])), key)
  }

  private nudge(dx: number, dy: number, resize: boolean): void {
    const ids = this.movable()
    if (!ids.length || this.rt.board.locked) return
    const step = this.rt.freeform ? 8 : 1
    if (resize) {
      const id = ids[0]
      const r = this.rt.grid.get(id)!
      const lim = this.limits(id)
      const grown = lim?.fib ? { ...r, w: stepSpan(r.w, dx, lim.min.w, Math.min(this.rt.cols, lim.max.w)), h: stepSpan(r.h, dy, lim.min.h, lim.max.h) } : { ...r, w: r.w + dx, h: r.h + dy }
      const next = this.rt.freeform ? { ...r, w: Math.max(40, r.w + dx * step), h: Math.max(40, r.h + dy * step) } : clampRect(grown, this.rt.cols, lim)
      const out = this.rt.freeform ? moveMany(this.items(), new Map([[id, next]])) : moveWithPush(this.items(), id, next)
      if (out) this.commitRects(new Map(out.map((i) => [i.id, i.rect])), `nudge-size:${id}`)
      return
    }
    const targets = new Map(ids.map((id) => [id, this.rt.grid.get(id)!]))
    const minX = Math.min(...[...targets.values()].map((r) => r.x))
    const maxX = Math.max(...[...targets.values()].map((r) => r.x + r.w))
    const minY = Math.min(...[...targets.values()].map((r) => r.y))
    let ddx = dx * step
    const ddy = Math.max(-minY, dy * step)
    if (!this.rt.freeform) ddx = Math.max(-minX, Math.min(this.rt.cols - maxX, ddx))
    // One widget also stops exactly in the middle on the way.
    if (this.rt.fib && ids.length === 1 && dx) ddx = stepX(minX, dx, maxX - minX, this.rt.cols) - minX
    if (!ddx && !ddy) return
    const moved = new Map([...targets].map(([id, r]) => [id, { ...r, x: r.x + ddx, y: r.y + ddy }]))
    const out = ids.length === 1 && !this.rt.freeform ? moveWithPush(this.items(), ids[0], moved.get(ids[0])!) : moveMany(this.items(), moved)
    if (out) this.commitRects(new Map(out.map((i) => [i.id, i.rect])), `nudge:${ids.join(',')}`)
  }

  /** The named Fibonacci sizes this widget can be, then back to its own default. */
  private sizeMenu(id: string): MenuItem[] {
    const lim = this.limits(id)
    const def = widgetDef(this.rt.instance(id)?.type ?? '')
    const r = this.rt.grid.get(id)
    if (!lim || !def || !r) return []
    const ok = (s: { w: number; h: number }) => s.w >= lim.min.w && s.w <= Math.min(this.rt.cols, lim.max.w) && s.h >= lim.min.h && s.h <= lim.max.h
    const item = (label: string, s: { w: number; h: number }): MenuItem => ({ label: `${label} (${s.w} × ${s.h})`, icon: r.w === s.w && r.h === s.h ? 'check' : undefined, run: () => this.resizeTo(id, s.w, s.h) })
    const named = SIZE_PRESETS.filter(ok).map((s) => item(s.name, s))
    const d = def.size.default
    return SIZE_PRESETS.some((s) => s.w === d.w && s.h === d.h) ? named : [...named, item('Usual', d)]
  }

  private resizeTo(id: string, w: number, h: number): void {
    const r = this.rt.grid.get(id)
    if (!r) return
    const out = moveWithPush(this.items(), id, clampRect({ ...r, w, h }, this.rt.cols, this.limits(id)))
    if (!out) return toast('A locked widget is in the way')
    this.commitRects(new Map(out.map((i) => [i.id, i.rect])), `size:${id}`)
  }

  // ---------- pointer ----------
  private boardPoint(e: { clientX: number; clientY: number }): { x: number; y: number } {
    const r = this.rt.root.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top - this.rt.top }
  }

  private pointerDown(e: PointerEvent): void {
    if (!this.on || e.button !== 0 || this.drag) return
    const t = e.target as HTMLElement
    if (t.closest('.wpanel, .gallery, .gpop, .editbar, .vx-menu, #dock, .vx-toast, dialog')) return
    const host = t.closest(TOP) as HTMLElement | null
    const id = host?.dataset.id
    const base = { pointerId: e.pointerId, sx: e.clientX, sy: e.clientY, scroll0: scrollY, started: false, start: new Map(), startGrid: new Map(), result: null, lx: e.clientX, ly: e.clientY }
    if (host && id && this.rt.root.contains(host)) {
      if (t.closest('.w-tools')) return
      e.preventDefault()
      // Focus without the focus handler's "select just this one" (Shift+click adds to the selection below).
      this.pointerFocus = true
      host.focus({ preventScroll: true })
      this.pointerFocus = false
      const handle = t.closest('.wh') as HTMLElement | null
      if (e.shiftKey && !handle) {
        if (this.sel.has(id)) this.sel.delete(id)
        else this.sel.add(id)
        this.drawSelection()
        if (!this.sel.has(id)) return
      } else if (!this.sel.has(id) || handle) this.select([id])
      const locked = this.rt.board.locked
      if (handle) {
        if (locked || this.rt.instance(id)?.locked) return
        this.beginDrag({ ...base, kind: 'resize', ids: [id], primary: id, dir: handle.dataset.dir as Dir })
      } else {
        const ids = locked ? [] : [...this.sel].filter((x) => !this.rt.instance(x)?.locked && this.rt.grid.has(x))
        if (!ids.includes(id)) return
        this.beginDrag({ ...base, kind: 'move', ids, primary: id, additive: e.shiftKey })
      }
      return
    }
    // Empty space: marquee selection.
    if (t.closest('.w-tools') || (t !== document.documentElement && t !== document.body && !this.rt.root.contains(t) && !t.closest('#bg, #bg-image'))) return
    e.preventDefault()
    this.beginDrag({ ...base, kind: 'marquee', ids: [], primary: '', additive: e.shiftKey, base: new Set(e.shiftKey ? this.sel : []) })
  }

  private beginDrag(d: Drag): void {
    for (const id of d.ids) {
      d.start.set(id, { ...this.rt.px.get(id)! })
      d.startGrid.set(id, { ...this.rt.grid.get(id)! })
    }
    this.drag = d
    const move = (e: PointerEvent) => {
      if (e.pointerId !== d.pointerId) return
      d.lx = e.clientX
      d.ly = e.clientY
      this.dragMove()
    }
    const up = (e: PointerEvent) => {
      if (e.pointerId !== d.pointerId) return
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', up)
      removeEventListener('pointercancel', up)
      cancelAnimationFrame(this.raf)
      this.raf = 0
      this.dragEnd(e.type === 'pointercancel')
    }
    addEventListener('pointermove', move)
    addEventListener('pointerup', up)
    addEventListener('pointercancel', up)
  }

  /** Scroll while dragging near the top or bottom edge; dragging past the bottom adds rows. */
  private autoScroll(): void {
    const d = this.drag
    if (!d || d.kind === 'marquee' || this.raf) return
    // Speed is per second (not per frame), up to MAX_SCROLL px/s the deeper the pointer is in the edge zone.
    let last = performance.now()
    const tick = (t: number) => {
      const dd = this.drag
      const depth = !dd ? 0 : dd.ly > innerHeight - EDGE_ZONE ? (dd.ly - (innerHeight - EDGE_ZONE)) / EDGE_ZONE : dd.ly < EDGE_ZONE ? -(EDGE_ZONE - dd.ly) / EDGE_ZONE : 0
      if (!dd || !depth) {
        this.raf = 0
        return
      }
      // Schedule the next frame first: dragMove() below would otherwise start a second loop.
      this.raf = requestAnimationFrame(tick)
      const dt = Math.min(50, Math.max(0, t - last)) / 1000
      last = t
      const bottom = document.documentElement.scrollHeight - innerHeight
      // Past the bottom: add rows a couple at a time, never faster than the scroll can show them.
      if (depth > 0 && scrollY >= bottom - 2 && t - this.lastExtend > 120) {
        this.lastExtend = t
        this.extendBoard()
      }
      this.scrollCarry += Math.max(-1, Math.min(1, depth)) * MAX_SCROLL * dt
      const step = Math.trunc(this.scrollCarry)
      if (step) {
        this.scrollCarry -= step
        scrollBy(0, step)
        this.dragMove()
      }
    }
    this.raf = requestAnimationFrame(tick)
  }

  private lastExtend = 0
  private scrollCarry = 0

  private extendBoard(): void {
    this.rt.extraRows += 2
    const { rowH, gap } = this.rt.geometry()
    const step = this.rt.freeform ? 200 : 2 * (rowH + gap)
    this.rt.root.style.height = `${parseFloat(this.rt.root.style.height) + step}px`
  }

  private dragMove(): void {
    const d = this.drag!
    const dx = d.lx - d.sx
    const dy = d.ly - d.sy + (scrollY - d.scroll0)
    if (!d.started) {
      if (Math.hypot(dx, dy) < 4) return
      d.started = true
      document.documentElement.classList.add('board-dragging')
      if (d.kind === 'marquee') this.marquee.hidden = false
    }
    if (d.ly > innerHeight - EDGE_ZONE || d.ly < EDGE_ZONE) this.autoScroll()
    if (d.kind === 'marquee') return this.marqueeMove(dx, dy)
    if (d.kind === 'add') return this.addMove()
    if (d.kind === 'move') return this.moveMove(dx, dy)
    return this.resizeMove(dx, dy)
  }

  private cell(): { cw: number; rh: number } {
    const { colW, rowH, gap } = this.rt.geometry()
    return { cw: colW + gap, rh: rowH + gap }
  }

  private moveMove(dx: number, dy: number): void {
    const d = this.drag!
    const others = this.items()
    let targets: Map<string, Rect>
    const p0 = d.start.get(d.primary)!
    if (this.rt.freeform) {
      // Pixel placement, snapping to other widgets' edges and centers.
      const moving = { ...p0, x: p0.x + dx, y: p0.y + dy }
      const g = guidesFor(moving, [...this.rt.px].filter(([id]) => !d.ids.includes(id)).map(([, r]) => r), 6)
      const ox = Math.max(-Math.min(...[...d.start.values()].map((r) => r.x)), dx + g.dx)
      const oy = Math.max(-Math.min(...[...d.start.values()].map((r) => r.y)), dy + g.dy)
      targets = new Map(d.ids.map((id) => [id, { ...d.startGrid.get(id)!, x: Math.round(d.startGrid.get(id)!.x + ox), y: Math.round(d.startGrid.get(id)!.y + oy) }]))
    } else {
      const { cw, rh } = this.cell()
      const boxes = [...d.startGrid.values()]
      const minX = Math.min(...boxes.map((r) => r.x))
      const maxX = Math.max(...boxes.map((r) => r.x + r.w))
      const minY = Math.min(...boxes.map((r) => r.y))
      const cx = Math.max(-minX, Math.min(this.rt.cols - maxX, Math.round(dx / cw)))
      const cy = Math.max(-minY, Math.round(dy / rh))
      targets = new Map(
        d.ids.map((id) => {
          const g = d.startGrid.get(id)!
          const x = this.rt.fib && d.ids.length === 1 ? snapX(g.x + dx / cw, g.w, this.rt.cols) : this.rt.fib ? snapX(g.x + cx, g.w, this.rt.cols) : g.x + cx
          return [id, { ...g, x, y: g.y + cy }]
        })
      )
    }
    let out: Item[] | null
    if (this.rt.freeform && this.rt.board.collision === 'overlap') out = others.map((o) => ({ ...o, rect: targets.get(o.id) ?? o.rect }))
    else if (d.ids.length === 1 && !this.rt.freeform) {
      const t = targets.get(d.primary)!
      out = this.rt.board.collision === 'swap' ? moveWithSwap(others, d.primary, t) : moveWithPush(others, d.primary, t)
    } else out = moveMany(others, targets)
    // The dragged widgets follow the pointer exactly; the grid target shows as a ghost.
    for (const id of d.ids) {
      const host = this.rt.hosts.get(id)
      if (host) host.el.style.transform = `translate(${dx}px, ${dy}px)`
      host?.el.classList.add('dragging')
    }
    this.preview(out, d.ids)
  }

  private resizeMove(dx: number, dy: number): void {
    const d = this.drag!
    const id = d.primary
    const p = { ...d.start.get(id)! }
    const dir = d.dir!
    if (dir.includes('e')) p.w += dx
    if (dir.includes('s')) p.h += dy
    if (dir.includes('w')) {
      p.x += dx
      p.w -= dx
    }
    if (dir.includes('n')) {
      p.y += dy
      p.h -= dy
    }
    let rect: Rect
    if (this.rt.freeform) {
      const min = 40
      if (p.w < min) {
        if (dir.includes('w')) p.x -= min - p.w
        p.w = min
      }
      if (p.h < min) {
        if (dir.includes('n')) p.y -= min - p.h
        p.h = min
      }
      rect = { x: Math.max(0, Math.round(p.x)), y: Math.max(0, Math.round(p.y)), w: Math.round(p.w), h: Math.round(p.h) }
    } else {
      const { cw, rh } = this.cell()
      const gap = this.rt.board.grid.gap
      const g0 = d.startGrid.get(id)!
      const lim = this.limits(id)
      const cols = this.rt.cols
      let left = g0.x
      let right = g0.x + g0.w
      let top = g0.y
      let bottom = g0.y + g0.h
      // A widget n cells wide spans n·cell − gap px, so its right edge in cells is (x + w + gap) / cell.
      if (dir.includes('e')) right = Math.round((p.x + p.w + gap) / cw)
      if (dir.includes('w')) left = Math.round(p.x / cw)
      if (dir.includes('s')) bottom = Math.round((p.y + p.h + gap) / rh)
      if (dir.includes('n')) top = Math.round(p.y / rh)
      const minW = Math.min(cols, lim?.min.w ?? 1)
      const maxW = Math.min(cols, lim?.max.w ?? cols)
      const minH = lim?.min.h ?? 1
      const maxH = lim?.max.h ?? 1000
      let w = lim?.fib ? snapSpan(right - left, minW, maxW) : Math.max(minW, Math.min(maxW, right - left))
      let hh = lim?.fib ? snapSpan(bottom - top, minH, maxH) : Math.max(minH, Math.min(maxH, bottom - top))
      // Only Fibonacci sizes fit: never past the edge it's growing toward.
      if (lim?.fib && dir.includes('e')) while (left + w > cols && w > minW) w = stepSpan(w, -1, minW, maxW)
      if (lim?.fib && dir.includes('w')) while (right - w < 0 && w > minW) w = stepSpan(w, -1, minW, maxW)
      if (lim?.fib && dir.includes('n')) while (bottom - hh < 0 && hh > minH) hh = stepSpan(hh, -1, minH, maxH)
      if (dir.includes('w')) left = Math.max(0, right - w)
      else right = left + w
      if (right > cols) {
        right = cols
        w = right - left
      }
      if (dir.includes('n')) top = Math.max(0, bottom - hh)
      hh = Math.max(minH, Math.min(maxH, hh))
      if (lim?.fib && !Number.isInteger(left) && left * 2 + w !== cols) left = Math.max(0, Math.min(cols - w, dir.includes('w') ? Math.floor(left) : Math.round(left)))
      rect = { x: left, y: top, w: Math.max(1, w), h: hh }
    }
    const out = this.rt.freeform && this.rt.board.collision === 'overlap' ? this.items().map((o) => (o.id === id ? { ...o, rect } : o)) : this.rt.freeform ? moveMany(this.items(), new Map([[id, rect]])) : moveWithPush(this.items(), id, rect)
    // The widget follows the pointer's size exactly while the ghost shows the snapped size.
    const host = this.rt.hosts.get(id)
    if (host) {
      host.el.classList.add('dragging')
      const vis = this.rt.freeform ? this.rt.toPx(rect) : p
      Object.assign(host.el.style, { left: `${vis.x}px`, top: `${vis.y + this.rt.top}px`, width: `${Math.max(24, vis.w)}px`, height: `${Math.max(24, vis.h)}px` })
    }
    this.preview(out, [id])
  }

  /** Show where everything lands: other widgets slide aside, ghosts mark the targets, guides show alignment. */
  private preview(out: Item[] | null, active: string[]): void {
    const d = this.drag!
    this.ghosts.replaceChildren()
    if (!out) {
      for (const id of active) {
        const host = this.rt.hosts.get(id)
        const r = this.rt.px.get(id)
        if (host && r) this.ghosts.append(ghost(r, this.rt.top, true))
      }
      this.drawGuides(null)
      return
    }
    d.result = new Map(out.map((i) => [i.id, i.rect]))
    const set = new Set(active)
    const px = new Map<string, PxRect>()
    for (const it of out) {
      const p = this.rt.toPx(it.rect)
      px.set(it.id, p)
      if (!set.has(it.id)) this.rt.place(it.id, p)
      else this.ghosts.append(ghost(p, this.rt.top, false))
    }
    // Keep the board (and its grid) a couple of rows ahead of whatever is being dragged downward.
    const { rowH, gap } = this.rt.geometry()
    const lowest = Math.max(0, ...active.map((id) => (px.get(id) ? px.get(id)!.y + px.get(id)!.h : 0)))
    for (let guard = 0; guard < 50 && lowest + this.rt.top + 2 * (rowH + gap) > parseFloat(this.rt.root.style.height); guard++) this.extendBoard()
    const prim = px.get(d.primary)
    this.drawGuides(prim ? { moving: prim, others: [...px].filter(([id]) => !set.has(id)).map(([, r]) => r) } : null)
  }

  private drawGuides(g: { moving: PxRect; others: PxRect[] } | null): void {
    const svg = this.guides
    svg.replaceChildren()
    if (!g) return
    const res = guidesFor(g.moving, g.others, 0.5)
    const W = this.rt.root.clientWidth
    const H = this.rt.root.clientHeight
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`)
    svg.setAttribute('width', String(W))
    svg.setAttribute('height', String(H))
    const top = this.rt.top
    const add = (tag: string, attrs: Record<string, string | number>) => {
      const el = document.createElementNS('http://www.w3.org/2000/svg', tag)
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v))
      svg.append(el)
    }
    for (const x of res.v) add('line', { x1: x, y1: 0, x2: x, y2: H, class: 'gl' })
    for (const y of res.h) add('line', { x1: 0, y1: y + top, x2: W, y2: y + top, class: 'gl' })
    // The Vertex motif: where two guides cross, a small dot.
    for (const p of res.dots) add('circle', { cx: p.x, cy: p.y + top, r: 3, class: 'gd' })
  }

  private marqueeMove(dx: number, dy: number): void {
    const d = this.drag!
    const r0 = this.rt.root.getBoundingClientRect()
    const x0 = d.sx - r0.left
    const y0 = d.sy + (d.scroll0 - scrollY) - r0.top
    const box = { x: Math.min(x0, x0 + dx), y: Math.min(y0, y0 + dy), w: Math.abs(dx), h: Math.abs(dy) }
    Object.assign(this.marquee.style, { left: `${box.x}px`, top: `${box.y}px`, width: `${box.w}px`, height: `${box.h}px` })
    const hit = [...this.rt.px].filter(([, p]) => overlaps({ ...p, y: p.y + this.rt.top }, box)).map(([id]) => id)
    this.sel.clear()
    for (const id of d.base ?? []) this.sel.add(id)
    for (const id of hit) this.sel.add(id)
    this.drawSelection()
  }

  private dragEnd(cancelled: boolean): void {
    const d = this.drag!
    this.drag = null
    document.documentElement.classList.remove('board-dragging')
    this.marquee.hidden = true
    this.ghosts.replaceChildren()
    this.guides.replaceChildren()
    d.chip?.remove()
    for (const id of d.ids) {
      const host = this.rt.hosts.get(id)
      if (!host) continue
      host.el.style.transform = ''
      host.el.classList.remove('dragging')
    }
    if (d.kind === 'marquee') {
      // A plain click on empty space clears the selection.
      if (!d.started && !d.additive) this.select([])
      return
    }
    if (d.kind === 'add') {
      const r = d.result?.get('__new')
      if (!cancelled && d.started && r && d.addType && this.overBoard(d.lx, d.ly)) this.add(d.addType, r)
      else this.rt.layout()
      return
    }
    // A plain click (no drag) on one widget of a multi-selection selects just that one.
    if (!d.started && !cancelled && d.kind === 'move' && !d.additive && this.sel.size > 1) this.select([d.primary])
    if (!d.started || cancelled || !d.result) return this.rt.layout()
    const changed = [...d.result].some(([id, r]) => !sameRect(r, this.rt.grid.get(id)!))
    if (!changed) return this.rt.layout()
    this.commitRects(d.result, d.kind)
  }

  // ---------- drag a new widget from the gallery ----------
  private startAddDrag(type: string, e: PointerEvent): void {
    const def = widgetDef(type)
    if (!def) return
    e.preventDefault()
    const chip = h('div.drag-chip', h('span.ic', { html: icons[def.icon as keyof typeof icons] ?? icons.grid }), def.name)
    chip.style.left = `${e.clientX + 12}px`
    chip.style.top = `${e.clientY + 12}px`
    document.body.append(chip)
    this.beginDrag({ kind: 'add', pointerId: e.pointerId, sx: e.clientX, sy: e.clientY, scroll0: scrollY, started: false, ids: [], primary: '__new', start: new Map(), startGrid: new Map(), result: null, addType: type, chip, lx: e.clientX, ly: e.clientY })
  }

  private overBoard(x: number, y: number): boolean {
    const el = document.elementFromPoint(x, y)
    return !el?.closest('.gallery, .wpanel, .editbar, #dock')
  }

  private addMove(): void {
    const d = this.drag!
    const def = widgetDef(d.addType!)!
    if (d.chip) Object.assign(d.chip.style, { left: `${d.lx + 12}px`, top: `${d.ly + 12}px` })
    if (!this.overBoard(d.lx, d.ly)) {
      this.ghosts.replaceChildren()
      d.result = null
      this.rt.layout()
      return
    }
    const p = this.boardPoint({ clientX: d.lx, clientY: d.ly })
    let rect: Rect
    if (this.rt.freeform) rect = { x: Math.max(0, Math.round(p.x - 40)), y: Math.max(0, Math.round(p.y - 20)), w: def.size.default.w * 80, h: def.size.default.h * 72 }
    else {
      const { cw, rh } = this.cell()
      const w = Math.min(this.rt.cols, def.size.default.w)
      rect = { x: this.rt.fib ? snapX(p.x / cw - w / 2, w, this.rt.cols) : Math.max(0, Math.min(this.rt.cols - w, Math.floor(p.x / cw - w / 2 + 0.5))), y: Math.max(0, Math.floor(p.y / rh)), w, h: def.size.default.h }
    }
    const items = [...this.items(), { id: '__new', rect }]
    const out = this.rt.freeform && this.rt.board.collision === 'overlap' ? items : moveWithPush(items, '__new', rect)
    this.preview(out, ['__new'])
  }

  // ---------- keyboard ----------
  private key(e: KeyboardEvent): void {
    const mod = e.ctrlKey || e.metaKey
    const k = e.key.toLowerCase()
    if (mod && !e.altKey && k === 'e' && !e.shiftKey) {
      e.preventDefault()
      this.toggle()
      return
    }
    if (isTyping(e.target)) return
    if (!this.on) {
      // Outside edit mode, Ctrl+Z only brings back a widget removed from the menu.
      if (mod && k === 'z' && !e.shiftKey && this.history.canUndo) {
        e.preventDefault()
        this.undo()
      }
      return
    }
    if ((e.target as HTMLElement).closest?.('.wpanel, .gallery, .gpop, .vx-menu, dialog')) return
    const handled = () => {
      e.preventDefault()
      e.stopPropagation()
    }
    if (mod && !e.altKey) {
      if (k === 'z' && !e.shiftKey) return handled(), this.undo()
      if ((k === 'z' && e.shiftKey) || k === 'y') return handled(), this.redo()
      if (k === 'a') return handled(), this.select([...this.rt.hosts.keys()])
      if (k === 'c') return handled(), this.copy()
      if (k === 'x') return handled(), this.copy(true)
      if (k === 'v') return handled(), this.paste()
      if (k === 'd') return handled(), this.duplicate([...this.sel])
      return
    }
    switch (e.key) {
      case 'Escape':
        handled()
        if (boardPanelOpen()) closeBoardPanel()
        else if (panelOpen()) closePanel()
        else if (galleryOpen()) closeGallery()
        else if (this.sel.size) this.select([])
        else this.toggle(false)
        return
      case 'Delete':
      case 'Backspace':
        if (this.sel.size) {
          handled()
          this.remove([...this.sel])
        }
        return
      case 'Enter': {
        const w = (e.target as HTMLElement).closest?.('section.w') as HTMLElement | null
        if (w?.dataset.id) {
          handled()
          this.openPanel([w.dataset.id], 'settings')
        }
        return
      }
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'ArrowUp':
      case 'ArrowDown': {
        if (!this.sel.size) return
        handled()
        const dx = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
        const dy = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0
        this.nudge(dx, dy, e.shiftKey)
        return
      }
    }
  }

  // ---------- right-click ----------
  private context(e: MouseEvent): void {
    if (e.defaultPrevented) return
    const t = e.target as HTMLElement
    // Text fields, selected text and links keep the normal menu (copy, paste, open in new tab…).
    if (isTyping(t) || t.closest('a[href], .wpanel, .gallery, .gpop, .editbar, .vx-menu, dialog') || (getSelection()?.toString() ?? '') !== '') return
    const host = t.closest(TOP) as HTMLElement | null
    const id = host?.dataset.id
    e.preventDefault()
    if (id && this.rt.root.contains(host) && id !== CLEAN_SEARCH_ID) {
      const inst = this.rt.instance(id)
      if (!inst) return
      if (this.on && !this.sel.has(id)) this.select([id])
      const def = widgetDef(inst.type)
      const others = this.rt.doc.boards.filter((b) => b.id !== this.rt.board.id)
      const locked = this.rt.board.locked
      const items: MenuItem[] = [
        { label: 'Settings', icon: 'settings', run: () => this.openPanel([id], 'settings'), disabled: !def?.settings.length },
        { label: 'Style', icon: 'palette', run: () => this.openPanel([id], 'style') },
        ...(this.rt.settings().newTab.glass.enabled
          ? [
              {
                label: 'Glass',
                icon: 'sparkle' as const,
                sub: [
                  { label: 'Use page default', icon: inst.glass ? undefined : ('check' as const), run: () => inst.glass && this.update([id], withoutGlass, 'glass-reset') },
                  { label: 'Custom…', icon: inst.glass ? ('check' as const) : undefined, run: () => this.openGlass(id) }
                ]
              }
            ]
          : []),
        { label: 'Duplicate', icon: 'copy', run: () => this.duplicate([id]), disabled: !def?.multi || locked },
        { label: 'Move to board', icon: 'layers', sub: others.map((b) => ({ label: b.name, run: () => this.moveToBoard(id, b.id) })), disabled: locked },
        { label: inst.pinned ? 'Unpin from screen' : 'Pin to screen', icon: 'pin', run: () => this.update([id], (w) => ({ ...w, pinned: !w.pinned || undefined }), 'pin'), disabled: locked },
        { label: inst.locked ? 'Unlock' : 'Lock', icon: inst.locked ? 'lock' : 'unlock', run: () => this.update([id], (w) => ({ ...w, locked: !w.locked || undefined }), 'lock'), disabled: locked },
        ...(this.rt.fib && !memberIds(this.rt.board.widgets).has(id) ? [{ label: 'Size', icon: 'grid', sub: this.sizeMenu(id), disabled: locked || !!inst.locked } as MenuItem] : []),
        { separator: true, label: '' },
        { label: 'Remove', icon: 'trash', danger: true, run: () => this.remove([id]), disabled: locked }
      ]
      const grouping: MenuItem[] = []
      if (isContainer(inst)) grouping.push({ label: 'Ungroup', icon: 'grid', run: () => this.ungroup(id), disabled: locked })
      else if (this.on && this.sel.size >= 2 && this.sel.has(id))
        grouping.push({ label: 'Group', icon: 'group', run: () => this.group('group'), disabled: locked || !this.canGroup() }, { label: 'Stack', icon: 'stack', run: () => this.group('stack'), disabled: locked || !this.canGroup() })
      if (grouping.length) items.splice(items.length - 2, 0, { separator: true, label: '' }, ...grouping)
      showMenu(e.clientX, e.clientY, items, `${def?.name ?? 'Widget'} menu`)
      return
    }
    if (this.rt.isPrivate) return
    const items: MenuItem[] = this.on
      ? [
          { label: 'Add widget…', icon: 'plus', run: () => this.openGallery(), disabled: this.rt.board.locked },
          { label: 'Paste', icon: 'copy', run: () => this.paste(), disabled: this.rt.board.locked },
          { label: 'Select all', icon: 'check', run: () => this.select([...this.rt.hosts.keys()]) },
          { separator: true, label: '' },
          { label: 'Done editing', icon: 'check', run: () => this.toggle(false) }
        ]
      : [
          { label: 'Customize board', icon: 'grid', run: () => this.toggle(true) },
          { label: 'Add widget…', icon: 'plus', run: () => this.openGallery() }
        ]
    showMenu(e.clientX, e.clientY, items, 'Board menu')
  }
}

function dropKey<T extends object>(o: T, k: keyof T): T | undefined {
  const c = { ...o }
  delete c[k]
  return Object.keys(c).length ? c : undefined
}

const sameRect = (a: Rect, b: Rect) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h

function ghost(p: PxRect, top: number, bad: boolean): HTMLElement {
  return h(`div.ghost${bad ? '.bad' : ''}`, { style: `left:${p.x}px;top:${p.y + top}px;width:${p.w}px;height:${p.h}px` })
}

/** Aligned rects that now overlap each other are stacked downward in reading order. */
function settle(targets: Map<string, Rect>): Map<string, Rect> {
  const out = new Map<string, Rect>()
  const order = [...targets].sort((a, b) => a[1].y - b[1].y || a[1].x - b[1].x)
  for (const [id, r] of order) {
    const n = { ...r }
    let hit: Rect | undefined
    let guard = 0
    while ((hit = [...out.values()].find((o) => overlaps(o, n))) && guard++ < 1000) n.y = hit.y + hit.h
    out.set(id, n)
  }
  return out
}
