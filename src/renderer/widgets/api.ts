// The contract between the board and a widget. A widget module exports `mount(ctx)` and returns a
// handle; it never touches the board, other widgets, timers or the network directly — everything goes
// through `ctx`, so the board can pause it, restyle it, and keep a crash contained.
import type { NewTabData } from '@shared/ipc'
import type { Settings } from '@shared/types'
import type { ResolvedTheme } from '@shared/theme'

/** Size class from the widget's actual size; widgets redesign themselves per class. */
export type SizeClass = 'tiny' | 'small' | 'medium' | 'large'

export interface Globals {
  name: string
  location: Settings['widgetGlobals']['location']
  units: 'metric' | 'imperial'
  hour24: boolean
  weekStart: 'monday' | 'sunday'
}

export interface WidgetState {
  /** Skeleton placeholder while first data loads (never a spinner). */
  loading(): void
  ready(): void
  empty(message: string, action?: { label: string; run: () => void }): void
  /** Showing cached data: a small "updated 2 h ago" note. */
  offline(updatedAt: number): void
  error(message: string, retry?: () => void): void
}

export interface WidgetContext<S extends Record<string, unknown> = Record<string, unknown>> {
  readonly id: string
  readonly type: string
  /** The widget's content root. Style it with classes; the host owns the frame around it. */
  readonly el: HTMLElement
  /** Current settings (validated against the widget's schema). Updated before `update()` is called. */
  settings: S
  globals(): Globals
  /** Whole Vertex settings (read-only), for widgets that mirror browser settings (search engine, pinned sites). */
  appSettings(): Settings
  theme(): ResolvedTheme
  /** Data the board loads once for everyone (favicons, recently closed tabs). */
  app(): NewTabData
  size(): SizeClass
  /** Private window: show nothing personal, record nothing. */
  readonly private: boolean
  /** The workspace this new tab belongs to. */
  workspaceId(): string
  /** Shared channels between widgets and the board (see channels.ts). The last value is replayed on subscribe. */
  bus: {
    emit<T>(channel: string, value: T): void
    on<T>(channel: string, fn: (value: T) => void): () => void
    peek<T>(channel: string): T | undefined
  }
  /** This instance's own saved data (notes text, to-dos…), persisted in main. */
  data: {
    get<T>(): Promise<T | null>
    /** Saves after a short pause (several quick calls make one write). */
    set(value: unknown): void
  }
  /**
   * Run `fn` every `ms` from the board's single shared scheduler. `align: 'second' | 'minute'` fires on
   * the wall-clock boundary (clocks). Paused automatically while the page is hidden or the widget is
   * scrolled out of view; runs once right away on resume. Returns a cancel function.
   */
  every(ms: number, fn: (now: Date) => void, opts?: { align?: 'second' | 'minute'; immediate?: boolean }): () => void
  /** Per-frame callback for animations (paused like `every`). */
  frame(fn: (t: number) => void): () => void
  state: WidgetState
  /** Open a URL in this tab, or a new background tab. */
  open(url: string, newTab?: boolean): void
}

export interface WidgetHandle {
  /** Settings changed (ctx.settings already updated). Re-render what depends on them. */
  update?(): void
  /** Size class or pixel size changed. */
  resize?(size: SizeClass, box: { width: number; height: number }): void
  /** Theme or accents changed (CSS variables update by themselves; this is for canvases etc.). */
  theme?(): void
  /** Scrolled back into view / page shown. */
  show?(): void
  hide?(): void
  /** Removed from the board: release anything not created through ctx. */
  unmount?(): void
}

export interface WidgetModule {
  mount(ctx: WidgetContext): WidgetHandle | void
}
