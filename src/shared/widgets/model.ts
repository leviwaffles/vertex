// Board data model: types, defaults, validation (every loaded or imported board goes through it) and
// migrations, including the one-time move from the old fixed new tab layout.
import { FIB_COLS, FIB_GAPS, FIB_ROWS, nearestOf, snapSpan, stepCols, toFibonacci } from './fibsize'
import type { AccentChoice } from './schema'
import { validateSettings, defaultsFor } from './schema'
import { widgetDef, type Size } from './catalog'
import { cleanMembership } from './groups'
import type { BackgroundSettings, WidgetLayout } from '../types'
import { cleanGlassOverrides, type GlassOverrides } from '../glass'
import { WALLPAPER_KINDS, cleanSolid } from '../wallpaper'

export const BOARD_SCHEMA_VERSION = 1

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export type Breakpoint = 'narrow' | 'normal' | 'wide'
export type Surface = 'solid' | 'soft' | 'glass' | 'outline' | 'ghost'
export type ShadowColor = 'black' | 'accent'
export type ShadowDir = 'below' | 'around' | 'left' | 'right'

/** Per-widget look. Every field is optional: unset means "inherit the global default". */
export interface WidgetStyle {
  surface?: Surface
  accent?: AccentChoice
  radius?: number
  padding?: number
  border?: number
  /** Shadow size, 0 (none) to 6. */
  elevation?: number
  /** Shadow darkness: 1 is normal, 0 invisible, 3 three times as dark. */
  shadowStrength?: number
  shadowColor?: ShadowColor
  shadowDir?: ShadowDir
  opacity?: number
  showTitle?: boolean
  title?: string
  textScale?: number
  align?: 'start' | 'center' | 'end'
  hoverOnly?: boolean
  readability?: boolean
}

export interface WidgetInstance {
  id: string
  type: string
  /** Grid units (grid mode) or px (freeform). This is the "normal" layout. */
  rect: Rect
  /** Only present when the widget was placed by hand at that width; otherwise derived. */
  layouts?: Partial<Record<'narrow' | 'wide', Rect>>
  z: number
  locked?: boolean
  /** Stays put while the board scrolls. */
  pinned?: boolean
  settings: Record<string, unknown>
  style: WidgetStyle
  /** Its own Liquid Glass: only the keys it overrides. Absent = the page's settings. */
  glass?: GlassOverrides
  /** Group / Stack members (instance ids). */
  children?: string[]
  /** Imported custom code stays off until approved. */
  approved?: boolean
  /** Imported, with web addresses in its settings: loads nothing until you say so. */
  held?: boolean
}

export interface Board {
  id: string
  name: string
  /** Workspace ids this board belongs to, or 'all'. */
  workspaces: string[] | 'all'
  mode: 'grid' | 'freeform'
  grid: { cols: number; row: number; gap: number }
  /** Widget sizes: Fibonacci numbers of cells (the default), or any size. Boards from before this have none and are converted. */
  sizing: 'fib' | 'free'
  /** Use the narrow and wide layouts as the window changes size. Off: the layout stays, widgets just get narrower or wider. */
  reflow?: boolean
  collision: 'push' | 'swap' | 'overlap'
  compact: boolean
  align: 'top' | 'center'
  maxWidth: number
  margin: number
  fit: 'scroll' | 'fit'
  snapScroll: boolean
  rememberScroll: boolean
  background: { mode: 'fixed' | 'scroll' | 'parallax'; settings?: Partial<BackgroundSettings> }
  paletteId?: string
  locked: boolean
  widgets: WidgetInstance[]
}

export interface StylePreset {
  id: string
  name: string
  style: WidgetStyle
}

export interface BoardsDoc {
  version: number
  boards: Board[]
  openOn: { mode: 'last' | 'fixed' | 'schedule'; boardId?: string; schedule?: { from: string; boardId: string }[] }
  /** Last board used per workspace id. */
  lastBoard: Record<string, string>
  styleDefaults: Required<Pick<WidgetStyle, 'surface' | 'radius' | 'padding' | 'border' | 'elevation' | 'shadowStrength' | 'shadowColor' | 'shadowDir' | 'opacity' | 'textScale' | 'readability'>>
  stylePresets: StylePreset[]
}

export const GLOBAL_STYLE_DEFAULTS: BoardsDoc['styleDefaults'] = {
  surface: 'soft',
  radius: 8,
  padding: 12,
  border: 0,
  elevation: 1,
  shadowStrength: 1,
  shadowColor: 'black',
  shadowDir: 'below',
  opacity: 1,
  textScale: 1,
  readability: true
}

export const BOARD_DEFAULTS: Omit<Board, 'id' | 'name' | 'widgets'> = {
  workspaces: 'all',
  mode: 'grid',
  grid: { cols: 13, row: 55, gap: 13 },
  sizing: 'fib',
  collision: 'push',
  compact: false,
  align: 'center',
  maxWidth: 1100,
  margin: 24,
  fit: 'scroll',
  snapScroll: false,
  rememberScroll: false,
  background: { mode: 'fixed' },
  locked: false
}

let counter = 0
/** Short random id (not security-sensitive). */
export function newId(prefix: string): string {
  counter = (counter + 1) % 1e6
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}${counter.toString(36)}`
}

export function newBoard(name: string, widgets: WidgetInstance[] = []): Board {
  return { id: newId('b'), name, ...structuredClone(BOARD_DEFAULTS), widgets }
}

/** A fresh instance of a widget type at a position (size = the type's default). */
export function newInstance(type: string, at: { x: number; y: number }, extra: Partial<WidgetInstance> = {}): WidgetInstance {
  const def = widgetDef(type)
  const size: Size = def?.size.default ?? { w: 4, h: 2 }
  return {
    id: newId('w'),
    type,
    rect: { x: at.x, y: at.y, w: size.w, h: size.h },
    z: 0,
    settings: def ? defaultsFor(def.settings) : {},
    style: def?.defaultStyle ? { ...def.defaultStyle } : {},
    ...extra
  }
}

// ---------------- validation ----------------
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const num = (v: unknown, d: number, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d)
const oneOf = <T extends string>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d)
const str = (v: unknown, d: string, max: number) => (typeof v === 'string' ? v.slice(0, max) : d)
const ID = /^[A-Za-z0-9_-]{1,64}$/

function cleanRect(v: unknown, freeform: boolean): Rect | null {
  if (!isObj(v)) return null
  const lim = freeform ? 100_000 : 10_000
  const r = { x: num(v.x, 0, 0, lim), y: num(v.y, 0, 0, lim), w: num(v.w, 1, 1, lim), h: num(v.h, 1, 1, lim) }
  return freeform ? r : { x: Math.round(r.x * 2) / 2, y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) }
}

export function cleanStyle(v: unknown): WidgetStyle {
  if (!isObj(v)) return {}
  const s: WidgetStyle = {}
  if (v.surface !== undefined) s.surface = oneOf(v.surface, ['solid', 'soft', 'glass', 'outline', 'ghost'] as const, 'soft')
  if (v.accent === 'inherit' || v.accent === 1 || v.accent === 2 || v.accent === 3) s.accent = v.accent
  if (typeof v.radius === 'number') s.radius = num(v.radius, 8, 0, 40)
  if (typeof v.padding === 'number') s.padding = num(v.padding, 12, 0, 48)
  if (typeof v.border === 'number') s.border = num(v.border, 0, 0, 4)
  if (typeof v.elevation === 'number') s.elevation = num(v.elevation, 1, 0, 6)
  if (typeof v.shadowStrength === 'number') s.shadowStrength = num(v.shadowStrength, 1, 0, 3)
  if (v.shadowColor !== undefined) s.shadowColor = oneOf(v.shadowColor, ['black', 'accent'] as const, 'black')
  if (v.shadowDir !== undefined) s.shadowDir = oneOf(v.shadowDir, ['below', 'around', 'left', 'right'] as const, 'below')
  if (typeof v.opacity === 'number') s.opacity = num(v.opacity, 1, 0.2, 1)
  if (typeof v.showTitle === 'boolean') s.showTitle = v.showTitle
  if (typeof v.title === 'string') s.title = v.title.slice(0, 80)
  if (typeof v.textScale === 'number') s.textScale = num(v.textScale, 1, 0.6, 2)
  if (v.align !== undefined) s.align = oneOf(v.align, ['start', 'center', 'end'] as const, 'start')
  if (typeof v.hoverOnly === 'boolean') s.hoverOnly = v.hoverOnly
  if (typeof v.readability === 'boolean') s.readability = v.readability
  return s
}

/** A widget instance from untrusted JSON; null if its type is unknown or it's malformed. */
export function cleanInstance(v: unknown, freeform: boolean): WidgetInstance | null {
  if (!isObj(v) || typeof v.id !== 'string' || !ID.test(v.id) || typeof v.type !== 'string') return null
  const def = widgetDef(v.type)
  if (!def) return null
  const rect = cleanRect(v.rect, freeform)
  if (!rect) return null
  if (!freeform) {
    rect.w = Math.min(def.size.max.w, Math.max(def.size.min.w, rect.w))
    rect.h = Math.min(def.size.max.h, Math.max(def.size.min.h, rect.h))
  }
  const w: WidgetInstance = { id: v.id, type: v.type, rect, z: num(v.z, 0, -1000, 1000), settings: validateSettings(def.settings, v.settings), style: cleanStyle(v.style) }
  if (isObj(v.layouts)) {
    const l: WidgetInstance['layouts'] = {}
    for (const bp of ['narrow', 'wide'] as const) {
      const r = cleanRect(v.layouts[bp], freeform)
      if (r) l[bp] = r
    }
    if (Object.keys(l).length) w.layouts = l
  }
  const glass = cleanGlassOverrides(v.glass)
  if (glass) w.glass = glass
  if (v.locked === true) w.locked = true
  if (v.pinned === true) w.pinned = true
  if (Array.isArray(v.children)) w.children = v.children.filter((c): c is string => typeof c === 'string' && ID.test(c)).slice(0, 12)
  if (v.approved === true) w.approved = true
  if (v.held === true) w.held = true
  return w
}

const SHAPES = ['vertices', 'circles', 'triangles', 'hexagons', 'squares', 'lines', 'arcs', 'blobs', 'dots', 'topo', 'mixed'] as const

/** A board's own background: known fields only, each in range. Image names are plain file names. */
export function cleanBgPartial(v: Record<string, unknown>): Partial<BackgroundSettings> {
  const o: Partial<BackgroundSettings> = {}
  const n = (k: keyof BackgroundSettings, min: number, max: number) => {
    if (typeof v[k] === 'number' && Number.isFinite(v[k])) (o as Record<string, number>)[k] = Math.min(max, Math.max(min, v[k] as number))
  }
  if (WALLPAPER_KINDS.includes(v.kind as BackgroundSettings['kind'])) o.kind = v.kind as BackgroundSettings['kind']
  if (v.gradientStops === 2 || v.gradientStops === 3) o.gradientStops = v.gradientStops
  const solid = cleanSolid(v.solidColor)
  if (solid) o.solidColor = solid
  if (SHAPES.includes(v.style as (typeof SHAPES)[number])) o.style = v.style as BackgroundSettings['style']
  if (v.colorMode === 'accents' || v.colorMode === 'white') o.colorMode = v.colorMode
  n('seed', 0, 1e9)
  n('density', 0, 1)
  n('sizeMin', 1, 800)
  n('sizeMax', 1, 1600)
  n('rotation', 0, 180)
  n('intensityMin', 0.05, 1)
  n('intensityMax', 0.05, 1)
  n('blur', 0, 60)
  n('spacing', 0, 1)
  n('connectDistance', 0, 1000)
  n('lineWidth', 0, 20)
  n('imageFilterStrength', 0, 1)
  if (typeof v.animate === 'boolean') o.animate = v.animate
  if (typeof v.daily === 'boolean') o.daily = v.daily
  if (typeof v.imagePath === 'string' && /^[A-Za-z0-9_-]{1,80}\.(png|jpe?g|webp|gif|avif)$/i.test(v.imagePath)) o.imagePath = v.imagePath
  if (v.imageFilter === 'none' || v.imageFilter === 'tint' || v.imageFilter === 'duotone') o.imageFilter = v.imageFilter
  if (o.kind === 'image' && !o.imagePath) delete o.kind
  return o
}

/** A freely sized grid board as a Fibonacci one (see fibsize.ts). Freeform boards only get the setting. */
export function fibBoard(b: Board): Board {
  const out: Board = { ...b, sizing: 'fib' }
  if (b.mode === 'freeform') return out
  const from = b.grid.cols
  const cols = nearestOf(FIB_COLS, from)
  const spacious = b.grid.row === 60 && b.grid.gap === 12
  out.grid = spacious ? { cols, row: 55, gap: 13 } : { cols, row: nearestOf(FIB_ROWS, b.grid.row), gap: nearestOf(FIB_GAPS, b.grid.gap) }
  const inside = new Set(b.widgets.flatMap((w) => w.children ?? []))
  const free = { min: { w: 1, h: 1 }, max: { w: 13, h: 13 } }
  const convert = (rects: [string, string, Rect][], a: number, z: number) =>
    toFibonacci(rects.map(([id, type, rect]) => ({ id, rect, min: widgetDef(type)?.size.min ?? free.min, max: widgetDef(type)?.size.max ?? free.max })), a, z)
  const top = b.widgets.filter((w) => !inside.has(w.id))
  const main = convert(top.map((w) => [w.id, w.type, w.rect]), from, cols)
  const oldCols = { narrow: Math.max(4, Math.round(from / 2)), wide: Math.round((from * 4) / 3) }
  const sides = Object.fromEntries(
    (['narrow', 'wide'] as const).map((bp) => [bp, convert(top.filter((w) => w.layouts?.[bp]).map((w) => [w.id, w.type, w.layouts![bp]!]), oldCols[bp], stepCols(cols, bp === 'narrow' ? -1 : 1))])
  )
  out.widgets = b.widgets.map((w) => {
    if (inside.has(w.id)) return w
    const layouts: WidgetInstance['layouts'] = {}
    for (const bp of ['narrow', 'wide'] as const) if (sides[bp].has(w.id)) layouts[bp] = sides[bp].get(w.id)
    const { layouts: _old, ...rest } = w
    void _old
    return { ...rest, rect: main.get(w.id) ?? w.rect, ...(Object.keys(layouts).length ? { layouts } : {}) }
  })
  return out
}

export function cleanBoard(v: unknown): Board | null {
  if (!isObj(v) || typeof v.id !== 'string' || !ID.test(v.id)) return null
  const d = BOARD_DEFAULTS
  const mode = oneOf(v.mode, ['grid', 'freeform'] as const, d.mode)
  const g = isObj(v.grid) ? v.grid : {}
  const bg = isObj(v.background) ? v.background : {}
  const seen = new Set<string>()
  const widgets = (Array.isArray(v.widgets) ? v.widgets : [])
    .slice(0, 400)
    .map((w) => cleanInstance(w, mode === 'freeform'))
    .filter((w): w is WidgetInstance => !!w && !seen.has(w.id) && !!seen.add(w.id))
  const ws = v.workspaces === 'all' ? 'all' : Array.isArray(v.workspaces) ? v.workspaces.filter((x): x is string => typeof x === 'string').slice(0, 50) : 'all'
  const b: Board = {
    id: v.id,
    name: str(v.name, 'Board', 40) || 'Board',
    workspaces: ws,
    mode,
    grid: { cols: Math.round(num(g.cols, d.grid.cols, 4, 24)), row: Math.round(num(g.row, d.grid.row, 24, 240)), gap: Math.round(num(g.gap, d.grid.gap, 0, 48)) },
    sizing: v.sizing === 'free' ? 'free' : 'fib',
    collision: mode === 'grid' && v.collision === 'overlap' ? 'push' : oneOf(v.collision, ['push', 'swap', 'overlap'] as const, d.collision),
    compact: v.compact === true,
    ...(v.reflow === true ? { reflow: true } : {}),
    align: oneOf(v.align, ['top', 'center'] as const, d.align),
    maxWidth: Math.round(num(v.maxWidth, d.maxWidth, 480, 4000)),
    margin: Math.round(num(v.margin, d.margin, 0, 200)),
    fit: oneOf(v.fit, ['scroll', 'fit'] as const, d.fit),
    snapScroll: v.snapScroll === true,
    rememberScroll: v.rememberScroll === true,
    background: { mode: oneOf(bg.mode, ['fixed', 'scroll', 'parallax'] as const, 'fixed') },
    locked: v.locked === true,
    widgets: cleanMembership(widgets)
  }
  if (isObj(bg.settings)) {
    const s = cleanBgPartial(bg.settings)
    if (Object.keys(s).length) b.background.settings = s
  }
  if (typeof v.paletteId === 'string' && v.paletteId.length <= 64) b.paletteId = v.paletteId
  // Boards (and imports) from before Fibonacci sizes are converted; later ones are only checked.
  if (v.sizing !== 'fib' && v.sizing !== 'free') return fibBoard(b)
  if (b.sizing === 'fib' && mode === 'grid') {
    b.grid = { cols: nearestOf(FIB_COLS, b.grid.cols), row: nearestOf(FIB_ROWS, b.grid.row), gap: nearestOf(FIB_GAPS, b.grid.gap) }
    const inside = new Set(b.widgets.flatMap((w) => w.children ?? []))
    for (const w of b.widgets) {
      const size = widgetDef(w.type)?.size
      if (!size || inside.has(w.id)) continue
      w.rect = { ...w.rect, w: snapSpan(w.rect.w, size.min.w, Math.min(b.grid.cols, size.max.w)), h: snapSpan(w.rect.h, size.min.h, size.max.h) }
    }
  }
  return b
}

export function cleanDoc(v: unknown): BoardsDoc | null {
  if (!isObj(v)) return null
  const seen = new Set<string>()
  const boards = (Array.isArray(v.boards) ? v.boards : [])
    .slice(0, 60)
    .map(cleanBoard)
    .filter((b): b is Board => !!b && !seen.has(b.id) && !!seen.add(b.id))
  if (!boards.length) return null
  const oo = isObj(v.openOn) ? v.openOn : {}
  const sd = isObj(v.styleDefaults) ? v.styleDefaults : {}
  const defaults = { ...GLOBAL_STYLE_DEFAULTS, ...cleanStyle(sd) } as BoardsDoc['styleDefaults']
  const lastBoard: Record<string, string> = {}
  if (isObj(v.lastBoard)) for (const [k, b] of Object.entries(v.lastBoard)) if (typeof b === 'string' && seen.has(b)) lastBoard[k.slice(0, 64)] = b
  return {
    version: BOARD_SCHEMA_VERSION,
    boards,
    openOn: {
      mode: oneOf(oo.mode, ['last', 'fixed', 'schedule'] as const, 'last'),
      boardId: typeof oo.boardId === 'string' && seen.has(oo.boardId) ? oo.boardId : undefined,
      schedule: Array.isArray(oo.schedule)
        ? oo.schedule
            .filter((x): x is { from: string; boardId: string } => isObj(x) && typeof x.from === 'string' && /^\d\d:\d\d$/.test(x.from) && typeof x.boardId === 'string' && seen.has(x.boardId))
            .slice(0, 24)
        : undefined
    },
    lastBoard,
    styleDefaults: defaults,
    stylePresets: (Array.isArray(v.stylePresets) ? v.stylePresets : [])
      .filter((p): p is Record<string, unknown> => isObj(p) && typeof p.id === 'string' && ID.test(p.id))
      .slice(0, 50)
      .map((p) => ({ id: p.id as string, name: str(p.name, 'Style', 40), style: cleanStyle(p.style) }))
  }
}

// ---------------- migrations ----------------
type Migration = (doc: Record<string, unknown>) => Record<string, unknown>
/** Schema migrations, keyed by the version they upgrade from. (None yet: version 1 is the first.) */
const MIGRATIONS: Record<number, Migration> = {}

/** Load any stored boards file: run migrations, then validate. Null means "start fresh". */
export function loadDoc(raw: unknown): BoardsDoc | null {
  if (!isObj(raw)) return null
  let doc = raw
  let v = typeof raw.version === 'number' ? raw.version : 1
  if (v > BOARD_SCHEMA_VERSION) return cleanDoc(doc) // newer file: keep what we understand
  while (v < BOARD_SCHEMA_VERSION) {
    doc = MIGRATIONS[v]?.(doc) ?? doc
    v++
  }
  return cleanDoc(doc)
}

/** What the old fixed new tab stored (settings.newTab), for the one-time migration. */
export interface LegacyNewTab {
  widgets: WidgetLayout[]
  clockStyle: 'minimal' | 'stacked' | 'analog'
  hour24: boolean
  greeting: string
  greetingByTime: boolean
  notes: string
}

/**
 * The old new tab → a board: every enabled widget keeps its place (at the nearest Fibonacci size, see
 * fibsize.ts); each one's options move into its settings. Disabled widgets aren't placed
 * (they weren't shown), and the old notes text stays where it was, so nothing is lost: the first
 * Notes widget picks it up.
 */
export function migrateLegacy(nt: LegacyNewTab): BoardsDoc {
  const widgets: WidgetInstance[] = []
  for (const w of nt.widgets) {
    if (!w.enabled || !widgetDef(w.id)) continue
    const extra: Partial<WidgetInstance> = { rect: { x: w.x, y: w.y, w: w.w, h: w.h }, style: legacyStyle(w.id) }
    const inst = newInstance(w.id, { x: w.x, y: w.y }, extra)
    if (w.id === 'clock') inst.settings = { ...inst.settings, style: nt.clockStyle, hour: 'global' }
    if (w.id === 'greeting') inst.settings = { ...inst.settings, text: nt.greeting, byTime: nt.greetingByTime }
    widgets.push(inst)
  }
  const board = fibBoard({ ...newBoard('Home', widgets), grid: { cols: 12, row: 60, gap: 12 }, align: 'center' })
  return {
    version: BOARD_SCHEMA_VERSION,
    boards: [board],
    openOn: { mode: 'last' },
    lastBoard: {},
    styleDefaults: { ...GLOBAL_STYLE_DEFAULTS },
    stylePresets: []
  }
}

/** The old page drew clock, search, greeting and logo straight on the background, and notes/recent on a glass panel. */
function legacyStyle(id: string): WidgetStyle {
  if (id === 'notes' || id === 'recent') return { surface: 'glass' }
  return { surface: 'ghost', padding: 0 }
}
