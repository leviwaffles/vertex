// The contract between the board and a widget. A widget module exports `mount(ctx)` and returns a
// handle; it never touches the board, other widgets, timers or the network directly — everything goes
// through `ctx`, so the board can pause it, restyle it, and keep a crash contained.
import type { NewTabData, WFetchOptions, WFetchResult, WsysOp } from '@shared/ipc'
import type { WidgetPermission } from '@shared/widgets/catalog'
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

/** Why a fetch failed. 'blocked': not allowed to reach that address; 'private': a local address the user hasn't allowed. */
export type FetchFailure = Extract<WFetchResult, { ok: false }>['kind']

export class WidgetFetchError extends Error {
  constructor(
    readonly kind: FetchFailure,
    message: string,
    readonly status = 0,
    /** For 'rate': when the site may be asked again. */
    readonly retryAt = 0
  ) {
    super(message)
  }
}

export interface FetchResponse {
  status: number
  contentType: string
  text: string
  json<T = unknown>(): T
  /** When the data was fetched (cached copies keep their original time). */
  fetchedAt: number
  /** An older copy, shown because the site couldn't be reached. Show ctx.state.offline(fetchedAt). */
  stale: boolean
  staleReason?: string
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
    /** Called when another new tab changes this widget's data (so open tabs stay in step). */
    watch<T>(fn: (value: T) => void): () => void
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
  /** Gallery preview: show sample content; fetch, permissions and saved data are unavailable. */
  readonly preview: boolean
  /**
   * Fetch through Vertex's widget network service (the only way a widget reaches the network). Allowed:
   * https to the hosts the widget type declares, or to a URL the user typed into this widget's settings.
   * Responses are cached for opts.ttl (default 5 min); when the site can't be reached, the last copy
   * comes back with stale = true. Throws WidgetFetchError.
   */
  fetch(url: string, opts?: WFetchOptions): Promise<FetchResponse>
  /**
   * Run `fn` now and then every `every` ms (default: the type's catalog refresh). Paused while the page is
   * hidden, the widget is scrolled away or the computer is offline; runs again when it comes back
   * online. After a failure it retries with backoff; an error thrown by `fn` shows the error state with
   * a Try again button (catch it yourself to keep showing older data). Returns a cancel function.
   */
  refresh(fn: () => Promise<void> | void, opts?: { every?: number }): () => void
  /** Ask for a permission the widget type declares. The user sees Vertex's prompt once; the answer is remembered. */
  permission(perm: WidgetPermission): Promise<boolean>
  /** Whether the permission is already granted (never prompts). */
  hasPermission(perm: WidgetPermission): Promise<boolean>
  /**
   * Browser and system data from main (open tabs, history, downloads, notifications…). Each operation
   * needs a permission the widget type declares; ask with ctx.permission first. Rejects in previews.
   */
  sys<T = unknown>(op: WsysOp, ...args: unknown[]): Promise<T>
  /** Open a URL in this tab, or a new background tab. */
  open(url: string, newTab?: boolean): void
  /** Custom code: whether this widget's code may run (imported code stays off until you approve it). */
  approved(): boolean
  /**
   * Group and Stack only: the widgets inside. Each member is a whole widget (its own frame, settings
   * and data); the container places member.el in its layout and says which ones are showing, so hidden
   * ones (other Stack cards) pause like widgets scrolled out of view.
   */
  members?: {
    list(): MemberInfo[]
    show(id: string, on: boolean): void
    onChange(fn: () => void): () => void
  }
}

export interface MemberInfo {
  id: string
  type: string
  /** Its title, or the widget's name. */
  name: string
  el: HTMLElement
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
