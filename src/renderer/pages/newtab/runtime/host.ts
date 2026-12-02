// The frame around one widget instance: surface and style, title, size class, the four states
// (loading / empty / offline / error), an error boundary, lazy mounting near the viewport, and pausing
// when scrolled away. A widget that throws never takes the page down: it becomes a calm card with
// Reload and Remove.
import { h } from '../../../common/dom'
import { icons } from '../../../common/icons'
import { vx } from '../../../common/vx'
import { widgetDef, type WidgetDef } from '@shared/widgets/catalog'
import { settingsUrls, validateSettings } from '@shared/widgets/schema'
import type { BoardsDoc, WidgetInstance, WidgetStyle } from '@shared/widgets/model'
import type { MemberInfo, SizeClass, WidgetContext, WidgetHandle } from '../../../widgets/api'
import { isContainer } from '@shared/widgets/groups'
import { glassStyle, isHero, type GlassLookStyle } from '@shared/glass'
import { isOverlay } from '../overlay'
import { loadWidget } from './registry'
import { refreshLoop, widgetFetch } from './net'
import type { Runtime } from './runtime'

const SHADOWS = ['none', '0 1px 2px rgba(0,0,0,.04), 0 1px 6px rgba(0,0,0,.04)', '0 1px 3px rgba(0,0,0,.06), 0 4px 14px rgba(0,0,0,.06)', '0 2px 6px rgba(0,0,0,.08), 0 8px 24px rgba(0,0,0,.09)', '0 4px 10px rgba(0,0,0,.12), 0 14px 40px rgba(0,0,0,.14)']

export function sizeClassFor(width: number, height: number): SizeClass {
  if (width < 150 || height < 64) return 'tiny'
  if (width < 300 || height < 150) return 'small'
  if (width < 560 || height < 320) return 'medium'
  return 'large'
}

/** Inline CSS variables + classes for an instance's style over the global defaults. */
export function styleOf(style: WidgetStyle, defaults: BoardsDoc['styleDefaults']): { cls: string[]; vars: Record<string, string> } {
  const surface = style.surface ?? defaults.surface
  const accent = style.accent === 1 || style.accent === 2 || style.accent === 3 ? `var(--accent-${style.accent})` : 'var(--a-widgetPrimary)'
  const onAccent = style.accent === 1 || style.accent === 2 || style.accent === 3 ? `var(--on-accent-${style.accent})` : 'var(--on-a-widgetPrimary)'
  const inkOf = style.accent === 1 || style.accent === 2 || style.accent === 3 ? String(style.accent) : 'widgetPrimary'
  const elevation = style.elevation ?? (surface === 'ghost' || surface === 'outline' ? 0 : defaults.elevation)
  const border = style.border ?? (surface === 'outline' ? Math.max(1, defaults.border) : defaults.border)
  const vars: Record<string, string> = {
    '--w-accent': accent,
    '--w-on-accent': onAccent,
    // The accent as text: big (3:1) and small (4.5:1).
    '--w-ink': `var(--ink-${inkOf})`,
    '--w-ink-s': `var(--ink-s-${inkOf})`,
    '--w-radius': `${style.radius ?? defaults.radius}px`,
    '--w-pad': `${style.padding ?? defaults.padding}px`,
    '--w-border': `${border}px`,
    '--w-shadow': SHADOWS[Math.round(elevation)] ?? SHADOWS[1],
    '--w-opacity': String(style.opacity ?? defaults.opacity),
    '--w-scale': String(style.textScale ?? defaults.textScale),
    '--w-align': style.align ?? 'start'
  }
  const cls = [`surface-${surface}`]
  if (style.hoverOnly) cls.push('hover-only')
  if ((style.readability ?? defaults.readability) && (surface === 'ghost' || surface === 'glass')) cls.push('readable')
  if (style.align) cls.push(`align-${style.align}`)
  return { cls, vars }
}

const ago = (t: number): string => {
  const m = Math.round((Date.now() - t) / 60_000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  const hrs = Math.round(m / 60)
  return hrs < 48 ? `${hrs} h ago` : `${Math.round(hrs / 24)} days ago`
}

export class WidgetHost {
  readonly el: HTMLElement
  readonly frame: HTMLElement
  private dot = h('i.g-dot', { hidden: true, 'aria-hidden': 'true' })
  private varKeys: string[] = []
  /** The light on the glass: the rim and the glint. */
  readonly light = [h('i.g-rim', { 'aria-hidden': 'true' }), h('i.g-glint', { 'aria-hidden': 'true' })]
  /** How its glass looks; null when it isn't glass. */
  glassLook: GlassLookStyle | null = null
  /** The compositor draws its glass. */
  private lens = false
  private lights = false
  private titleEl: HTMLElement
  private body: HTMLElement
  private content: HTMLElement
  private stateEl: HTMLElement
  private handle: WidgetHandle | null = null
  private ctx: WidgetContext | null = null
  private mounted = false
  private mounting = false
  private crashed = false
  private destroyed = false
  private inView = false
  private cancels: (() => void)[] = []
  private ro: ResizeObserver
  private size: SizeClass = 'medium'
  private saveTimer: ReturnType<typeof setTimeout> | null = null
  private pending: unknown = undefined
  private watchers = new Set<(v: unknown) => void>()
  readonly def: WidgetDef | undefined
  /** Group / Stack: hosts of the widgets inside this one, in order. */
  readonly members = new Map<string, WidgetHost>()
  private memberOrder: string[] = []
  /** Members the container is showing right now (a Stack shows one at a time). */
  private memberShown = new Set<string>()
  private memberFns = new Set<() => void>()
  // "mounting" counts too, so a widget's first `every(..., { immediate })` inside mount() runs right away.
  readonly active = (): boolean => this.inView && (this.mounted || this.mounting) && !this.crashed && !this.destroyed

  constructor(
    public inst: WidgetInstance,
    private rt: Runtime,
    /** Gallery preview: real widget, but it never reads or writes saved data and links do nothing. */
    readonly preview = false,
    /** The Group or Stack this widget sits in. */
    readonly parent: WidgetHost | null = null
  ) {
    this.def = widgetDef(inst.type)
    const label = this.def?.name ?? inst.type
    this.content = h('div.w-content')
    this.stateEl = h('div.w-state', { hidden: true })
    this.body = h('div.w-body', this.content, this.stateEl)
    this.titleEl = h('div.w-title')
    this.frame = h('div.w-frame', this.titleEl, this.body)
    this.el = h('section.w', { role: 'region', 'aria-label': label, dataset: { id: inst.id, type: inst.type } }, this.frame, this.dot)
    this.applyStyle()
    this.ro = new ResizeObserver(() => this.measure())
    this.ro.observe(this.body)
    this.state('loading')
  }

  // ---------- style ----------
  applyStyle(): void {
    const defaults = this.rt.styleDefaults()
    // Members sit on their container's glass; previews and the board over a page have no wallpaper behind them.
    const glass = this.parent || this.preview || isOverlay ? null : glassStyle(this.inst, this.rt.glass(), defaults.surface)
    const { cls, vars } = styleOf(glass ? { ...this.inst.style, surface: 'glass' } : this.inst.style, defaults)
    const all = { ...vars, ...glass?.vars }
    const classes = glass ? [...cls.filter((c) => !c.startsWith('surface-')), ...glass.cls] : cls
    this.glassLook = glass
    this.lens &&= !!glass
    this.el.className = ['w', ...classes, ...(this.lens ? ['g-lens'] : []), ...(this.parent ? ['w-member'] : [])].join(' ')
    for (const k of this.varKeys) if (!(k in all)) this.el.style.removeProperty(k)
    this.varKeys = Object.keys(all)
    for (const [k, val] of Object.entries(all)) this.el.style.setProperty(k, val)
    this.placeLight()
    this.lights = !!glass && glass.settings.highlights && glass.settings.variant !== 'solid'
    this.dot.hidden = !glass || !this.inst.glass
    const s = this.inst.style
    const title = s.title?.trim() || this.def?.name || ''
    this.titleEl.textContent = title
    this.titleEl.hidden = !s.showTitle
    this.el.setAttribute('aria-label', title || this.inst.type)
    for (const m of this.members.values()) m.applyStyle()
    this.rt.onGlass?.()
  }

  /** Its glass while it's glass and in view (or near). */
  glassBox(): HTMLElement | null {
    return this.glassLook && this.inView ? this.glassEl() : null
  }

  /** The glass itself: a Search widget's bar, any other widget's frame. */
  private glassEl(): HTMLElement | null {
    return this.inst.type === 'search' ? this.content.querySelector<HTMLElement>('.search') : this.frame
  }

  private placeLight(): void {
    const el = this.glassLook && !this.lens ? this.glassEl() : null
    for (const l of this.light) {
      if (!el) l.remove()
      else if (l.parentElement !== el) el.append(l)
    }
  }

  /** The element the cursor's light plays on, while this widget is glass with highlights and in view. */
  lightBox(): HTMLElement | null {
    return this.lights && !this.lens && this.inView ? this.light[0] : null
  }

  /**
   * What the compositor draws for this widget, if it can: not for Solid, nor for widgets that blur what's
   * under them (pinned) or fade by themselves (shown on hover).
   */
  lensBox(): { el: HTMLElement; frame: HTMLElement } | null {
    if (!this.glassLook || !this.inView || this.glassLook.settings.variant === 'solid' || this.inst.style.hoverOnly || this.el.classList.contains('w-pinned')) return null
    const el = this.glassEl()
    return el ? { el, frame: this.frame } : null
  }

  setLens(on: boolean): void {
    if (this.lens === on || this.destroyed) return
    this.lens = on
    this.el.classList.toggle('g-lens', on)
    this.placeLight()
  }

  private measure(): void {
    const r = this.body.getBoundingClientRect()
    if (!r.width || !r.height) return
    const next = sizeClassFor(r.width, r.height)
    this.body.dataset.size = next
    const changed = next !== this.size
    this.size = next
    if (this.handle?.resize && (changed || this.mounted)) this.safe(() => this.handle!.resize!(next, { width: r.width, height: r.height }))
  }

  // ---------- visibility & lifecycle ----------
  setInView(on: boolean): void {
    if (this.destroyed) return
    const was = this.inView
    this.inView = on
    if (was !== on) this.rt.onGlass?.()
    if (on && !this.mounted && !this.mounting && !this.crashed) void this.mount()
    else if (on && !was && this.mounted) {
      this.safe(() => this.handle?.show?.())
      this.rt.scheduler.wake(this.active)
    } else if (!on && was && this.mounted) this.safe(() => this.handle?.hide?.())
    for (const [id, m] of this.members) m.setInView(this.active() && this.memberShown.has(id))
  }

  // ---------- Group / Stack members ----------
  /** The widgets inside this container (from the board). Creates, updates and removes member hosts. */
  setMembers(list: WidgetInstance[]): void {
    const ids = new Set(list.map((w) => w.id))
    let changed = false
    for (const [id, m] of this.members) {
      if (ids.has(id)) continue
      m.destroy()
      this.members.delete(id)
      this.memberShown.delete(id)
      changed = true
    }
    for (const inst of list) {
      const m = this.members.get(inst.id)
      if (m) m.update(inst)
      else {
        this.members.set(inst.id, new WidgetHost(inst, this.rt, this.preview, this))
        changed = true
      }
    }
    const order = list.map((w) => w.id)
    if (order.join() !== this.memberOrder.join()) changed = true
    this.memberOrder = order
    if (changed && this.mounted) for (const fn of [...this.memberFns]) this.safe(fn)
  }

  private memberList(): MemberInfo[] {
    return this.memberOrder
      .map((id) => this.members.get(id))
      .filter((m): m is WidgetHost => !!m)
      .map((m) => ({ id: m.inst.id, type: m.inst.type, name: m.inst.style.title?.trim() || m.def?.name || m.inst.type, el: m.el }))
  }

  private showMember(id: string, on: boolean): void {
    if (on) this.memberShown.add(id)
    else this.memberShown.delete(id)
    this.members.get(id)?.setInView(on && this.active())
  }

  private async mount(): Promise<void> {
    this.mounting = true
    try {
      if (!this.def) throw new Error(`Unknown widget type “${this.inst.type}”`)
      if (this.inst.held && !this.preview) return this.showHeld()
      const mod = await loadWidget(this.inst.type)
      if (this.destroyed) return
      this.content.replaceChildren()
      this.ctx = this.makeContext()
      this.state('ready')
      this.handle = mod.mount(this.ctx) ?? null
      this.mounted = true
      this.placeLight()
      this.rt.onGlass?.()
      this.measure()
    } catch (err) {
      this.crash(err)
    } finally {
      this.mounting = false
    }
  }

  /** Imported, with addresses in its settings: say which sites it would load, and wait. */
  private showHeld(): void {
    const hosts = new Set<string>()
    for (const u of settingsUrls(this.def!.settings, this.inst.settings)) {
      try {
        hosts.add(new URL(u).host)
      } catch {
        /* not an address */
      }
    }
    const list = [...hosts]
    const sites = list.slice(0, 3).join(', ') + (list.length > 3 ? ` and ${list.length - 3} more` : '')
    this.state('empty', `Imported ${this.def!.name}. It loads ${sites || 'nothing yet'}.`, { label: 'Turn on', run: () => void vx.invoke('board.approve', this.inst.id) })
  }

  private makeContext(): WidgetContext {
    const rt = this.rt
    const id = this.inst.id
    const onError = (err: unknown) => this.crash(err)
    const ctx: WidgetContext = {
      id,
      type: this.inst.type,
      el: this.content,
      settings: this.inst.settings,
      globals: () => rt.globals(),
      appSettings: () => rt.settings(),
      theme: () => rt.theme(),
      app: () => rt.appData(),
      size: () => this.size,
      private: rt.isPrivate,
      workspaceId: () => rt.workspaceId(),
      bus: {
        emit: (ch, v) => rt.bus.emit(ch, v),
        // Subscriptions end with the widget; a throwing listener crashes only this widget.
        on: (ch, fn) =>
          this.track(
            rt.bus.on(ch, (v) => {
              if (!this.destroyed && !this.crashed) this.safe(() => fn(v as never))
            })
          ),
        peek: (ch) => rt.bus.peek(ch)
      },
      data: {
        get: async <T,>() => (this.preview || (rt.isPrivate && this.def?.personal) ? null : ((await vx.invoke('wdata.get', id)) as T | null)),
        watch: <T,>(fn: (value: T) => void) => {
          this.watchers.add(fn as (v: unknown) => void)
          return this.track(() => this.watchers.delete(fn as (v: unknown) => void))
        },
        set: (value: unknown) => {
          if (rt.isPrivate || this.preview) return // private windows record nothing
          this.pending = value
          if (this.saveTimer) clearTimeout(this.saveTimer)
          this.saveTimer = setTimeout(() => this.flushData(), 500)
        }
      },
      every: (ms, fn, opts) => this.track(rt.scheduler.every(ms, fn, this.active, onError, opts)),
      frame: (fn) => this.track(rt.scheduler.frame(fn, this.active, onError)),
      state: {
        loading: () => this.state('loading'),
        ready: () => this.state('ready'),
        empty: (msg, action) => this.state('empty', msg, action),
        offline: (at) => this.state('offline', ago(at)),
        error: (msg, retry) => this.state('error', msg, retry ? { label: 'Try again', run: retry } : undefined)
      },
      preview: this.preview,
      fetch: (url, opts) => widgetFetch(id, this.preview, url, opts),
      refresh: (fn, opts) =>
        this.track(
          refreshLoop(
            rt.scheduler,
            this.active,
            opts?.every ?? (this.def?.refresh || 15 * 60_000),
            fn,
            (err, retry) => this.state('error', err instanceof Error ? err.message : 'Something went wrong', { label: 'Try again', run: retry }),
            onError
          )
        ),
      permission: async (perm) => {
        if (this.preview || this.destroyed) return false
        const r = this.el.getBoundingClientRect()
        const anchor = { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) }
        return vx.invoke('wperm.request', id, perm, anchor)
      },
      hasPermission: async (perm) => (this.preview ? false : vx.invoke('wperm.has', id, perm)),
      sys: async <T,>(op: Parameters<WidgetContext['sys']>[0], ...args: unknown[]) => {
        if (this.preview) throw new Error('Not in previews')
        return (await vx.invoke('wsys', id, op, args)) as T
      },
      approved: () => this.inst.approved === true,
      open: (url, newTab) => {
        // Board files can carry any address; links only ever go somewhere, never run anything.
        if (this.preview || /^\s*(javascript|data|vbscript|blob):/i.test(url)) return
        if (newTab) void vx.invoke('tab.open', url, { background: true })
        else location.assign(url)
      }
    }
    if (isContainer(this.inst))
      ctx.members = {
        list: () => this.memberList(),
        show: (mid, on) => this.showMember(mid, on),
        onChange: (fn) => {
          this.memberFns.add(fn)
          return this.track(() => this.memberFns.delete(fn))
        }
      }
    return ctx
  }

  private flushData(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = null
    if (this.pending === undefined) return
    const v = this.pending
    this.pending = undefined
    void vx.invoke('wdata.set', this.inst.id, v).catch((err) => console.error('[widget] save failed', err))
  }

  private track(cancel: () => void): () => void {
    this.cancels.push(cancel)
    return () => {
      cancel()
      this.cancels = this.cancels.filter((c) => c !== cancel)
    }
  }

  private safe(fn: () => void): void {
    try {
      fn()
    } catch (err) {
      this.crash(err)
    }
  }

  /** New settings/style/placement from the board (live sync, edits). */
  update(next: WidgetInstance): void {
    const settingsChanged = JSON.stringify(next.settings) !== JSON.stringify(this.inst.settings)
    const styleChanged = JSON.stringify(next.style) !== JSON.stringify(this.inst.style)
    const approvalChanged = !!next.approved !== !!this.inst.approved
    const heldChanged = !!next.held !== !!this.inst.held
    const glassChanged = JSON.stringify(next.glass) !== JSON.stringify(this.inst.glass)
    // A widget can become a hero element by its size (Verse of the Day at 5×3).
    const heroChanged = isHero(next) !== isHero(this.inst)
    this.inst = next
    if (styleChanged || glassChanged || heroChanged) this.applyStyle()
    if (heldChanged) {
      void this.reload()
      return
    }
    // Approving (or un-approving) custom code restarts the widget.
    if (approvalChanged && this.ctx) {
      this.ctx.settings = this.def ? validateSettings(this.def.settings, next.settings) : next.settings
      void this.reload()
      return
    }
    if (settingsChanged && this.ctx && this.mounted) {
      this.ctx.settings = this.def ? validateSettings(this.def.settings, next.settings) : next.settings
      if (this.handle?.update) this.safe(() => this.handle!.update!())
      else void this.reload()
    }
  }

  /** Another new tab saved this widget's data. */
  dataChanged(value: unknown): void {
    if (!this.mounted || this.preview || this.pending !== undefined) return
    for (const fn of this.watchers) this.safe(() => fn(value))
  }

  themeChanged(): void {
    this.applyStyle()
    if (this.mounted) this.safe(() => this.handle?.theme?.())
    for (const m of this.members.values()) m.themeChanged()
  }

  // ---------- states ----------
  private state(kind: 'loading' | 'ready' | 'empty' | 'offline' | 'error', msg?: string, action?: { label: string; run: () => void }): void {
    const st = this.stateEl
    st.className = `w-state ${kind}`
    this.body.dataset.state = kind
    if (kind === 'ready') {
      st.hidden = true
      st.replaceChildren()
      return
    }
    st.hidden = false
    if (kind === 'loading') {
      st.replaceChildren(h('div.sk', h('i'), h('i'), h('i')))
      st.setAttribute('aria-label', 'Loading')
      return
    }
    if (kind === 'offline') {
      st.replaceChildren(h('span.offline-note', { title: 'Showing saved data' }, `Updated ${msg}`))
      return
    }
    st.replaceChildren(
      h('div.msg', { role: kind === 'error' ? 'alert' : undefined }, h('span', msg ?? ''), action ? h('button.btn.small', { type: 'button', onclick: action.run }, action.label) : null)
    )
  }

  /** The error boundary: stop the widget and show a calm card instead. */
  crash(err: unknown): void {
    if (this.destroyed) return
    console.error(`[widget ${this.inst.type}]`, err)
    this.crashed = true
    for (const c of this.cancels) c()
    this.cancels = []
    try {
      this.handle?.unmount?.()
    } catch {
      /* already broken */
    }
    this.handle = null
    this.mounted = false
    this.hideMembers()
    this.content.replaceChildren()
    this.stateEl.hidden = false
    this.stateEl.className = 'w-state crashed'
    this.body.dataset.state = 'crashed'
    this.stateEl.replaceChildren(
      h(
        'div.msg',
        { role: 'alert' },
        h('span', { html: icons.warn, class: 'ic' }),
        h('span', `${this.def?.name ?? 'This widget'} stopped working.`),
        h('div.row', h('button.btn.small', { type: 'button', onclick: () => void this.reload() }, 'Reload'), h('button.btn.small.ghost', { type: 'button', onclick: () => this.rt.removeWidget(this.inst.id) }, 'Remove'))
      )
    )
  }

  async reload(): Promise<void> {
    this.teardown()
    this.crashed = false
    this.state('loading')
    if (this.inView) await this.mount()
  }

  private teardown(): void {
    this.flushData()
    for (const c of this.cancels) c()
    this.cancels = []
    if (this.mounted) {
      try {
        this.handle?.unmount?.()
      } catch (err) {
        console.error(err)
      }
    }
    this.handle = null
    this.ctx = null
    this.mounted = false
    this.hideMembers()
    this.content.replaceChildren()
  }

  /** The container's code stopped: its members pause until it shows them again. */
  private hideMembers(): void {
    this.memberShown.clear()
    for (const m of this.members.values()) m.setInView(false)
  }

  destroy(): void {
    for (const m of this.members.values()) m.destroy()
    this.members.clear()
    this.teardown()
    this.destroyed = true
    this.ro.disconnect()
    this.el.remove()
  }
}
