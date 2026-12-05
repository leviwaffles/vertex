// Settings loading: migrations + type-safe merge onto defaults so a damaged or old file always loads.
import { defaultSettings, SETTINGS_VERSION, DEFAULT_WIDGETS, DEFAULT_SHORTCUTS, PEEK_KEYS, DEFAULT_AI_MODEL } from './defaults'
import { isHex, normalizeHex } from './color'
import type { Palette, Settings, Theme, SiteSettings } from './types'
import { cleanBoard, cleanStyle } from './widgets/model'
import { cleanBibleSettings } from './bible/settings'
import { cleanGlass } from './glass'
import { cleanWallpaper } from './wallpaper'

type Json = null | boolean | number | string | Json[] | { [k: string]: Json }
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** Recursively take values from `input` only where their type matches the default's type. */
export function mergeTyped<T>(def: T, input: unknown): T {
  if (Array.isArray(def)) return (Array.isArray(input) ? input : def) as T
  if (isObj(def)) {
    const out: Record<string, unknown> = {}
    const src = isObj(input) ? input : {}
    for (const k of Object.keys(def)) out[k] = mergeTyped((def as Record<string, unknown>)[k], src[k])
    // Keep optional keys that the default doesn't list (e.g. imagePath) when they're primitives.
    for (const k of Object.keys(src)) if (!(k in out) && typeof src[k] !== 'object') out[k] = src[k]
    return out as T
  }
  if (typeof def === typeof input && input !== null) {
    if (typeof def === 'number' && !Number.isFinite(input as number)) return def
    return input as T
  }
  return def
}

const MIGRATIONS: Record<number, (s: Record<string, Json>) => Record<string, Json>> = {
  // 1 -> 2: early builds shipped tiny default shape sizes (2–5px).
  1: (s) => {
    const bg = isObj(s.background) ? { ...(s.background as Record<string, Json>) } : null
    if (bg && typeof bg.sizeMax === 'number' && bg.sizeMax <= 5) {
      bg.sizeMin = 20
      bg.sizeMax = 60
    }
    return bg ? { ...s, background: bg } : s
  },
  // 2 -> 3: Ctrl+Shift+A now opens the AI panel (tab search moves to Ctrl+Shift+E), and the toolbar
  // gets the AI button before the menu.
  2: (s) => {
    const out = { ...s }
    if (isObj(s.shortcuts) && s.shortcuts['tab.search'] === 'Ctrl+Shift+A') out.shortcuts = { ...(s.shortcuts as Record<string, Json>), 'tab.search': 'Ctrl+Shift+E' }
    const layout = isObj(s.layout) ? (s.layout as Record<string, Json>) : null
    if (layout && Array.isArray(layout.toolbar) && !layout.toolbar.includes('ai')) {
      const bar = [...layout.toolbar]
      const at = bar.indexOf('menu')
      bar.splice(at < 0 ? bar.length : at, 0, 'ai')
      out.layout = { ...layout, toolbar: bar }
    }
    return out
  },
  // 3 -> 4: the widget platform. 24-hour time becomes a widget-wide global; the old new tab layout
  // fields stay in place (read once by the board migration in main), so nothing is lost.
  3: (s) => {
    const nt = isObj(s.newTab) ? (s.newTab as Record<string, Json>) : null
    if (!nt || typeof nt.hour24 !== 'boolean') return s
    const g = isObj(s.widgetGlobals) ? (s.widgetGlobals as Record<string, Json>) : {}
    return { ...s, widgetGlobals: { ...g, hour24: nt.hour24 } }
  }
}

const MODEL_ID = /^[a-z0-9][a-z0-9.\-]{1,62}$/i

/** Never-send patterns: trimmed, lower-case, no blanks or duplicates, sane lengths. */
export function cleanPatterns(list: unknown[]): string[] {
  const seen = new Set<string>()
  for (const p of list) {
    if (typeof p !== 'string') continue
    const t = p.trim().toLowerCase().replace(/^https?:\/\//, '')
    if (t && t.length <= 200 && !/\s/.test(t)) seen.add(t)
    if (seen.size >= 500) break
  }
  return [...seen]
}

export function migrate(raw: unknown): Record<string, Json> {
  let s = (isObj(raw) ? raw : {}) as Record<string, Json>
  let v = typeof s.version === 'number' ? s.version : isObj(raw) && Object.keys(raw).length ? 1 : SETTINGS_VERSION
  while (v < SETTINGS_VERSION) {
    const m = MIGRATIONS[v]
    if (m) s = m(s)
    v++
    s.version = v
  }
  return s
}

function cleanPalette(p: unknown): Palette | null {
  if (!isObj(p) || typeof p.id !== 'string' || !Array.isArray(p.accents) || p.accents.length !== 3) return null
  if (!p.accents.every(isHex)) return null
  const def = defaultSettings()
  const base: Palette = {
    id: p.id,
    name: typeof p.name === 'string' ? p.name.slice(0, 60) : 'Palette',
    accents: p.accents.map((a) => normalizeHex(a as string)) as [string, string, string],
    mode: p.mode === 'single' ? 'single' : 'three',
    roles: { ...mergeTyped(BUILT_ROLES, legacyRoles(p.roles)) },
    bgMix: Array.isArray(p.bgMix) && p.bgMix.length === 3 ? (p.bgMix.map((n) => clamp01(Number(n))) as [number, number, number]) : [0.5, 0.3, 0.2]
  }
  for (const k of Object.keys(base.roles) as (keyof Palette['roles'])[]) {
    if (![1, 2, 3].includes(base.roles[k])) base.roles[k] = 1
  }
  void def
  return base
}

/** Palettes saved before the widget roles existed used one "widgets" role: it becomes "Widget primary". */
function legacyRoles(r: unknown): unknown {
  if (!isObj(r)) return r
  const { widgets, ...rest } = r as Record<string, unknown>
  return widgets !== undefined && rest.widgetPrimary === undefined ? { ...rest, widgetPrimary: widgets } : rest
}

const BUILT_ROLES = {
  primaryButtons: 1,
  activeTab: 1,
  progress: 2,
  focus: 2,
  controls: 1,
  links: 2,
  badges: 3,
  commandPalette: 2,
  siteIcons: 1,
  widgetPrimary: 1,
  widgetData: 2,
  widgetHighlight: 3,
  aiPanel: 2
} as Palette['roles']

const clamp01 = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0)

/** A theme's optional board and widget style, validated like an import. */
function themeExtras(t: Record<string, unknown>): Pick<Theme, 'board' | 'widgetStyle'> {
  const out: Pick<Theme, 'board' | 'widgetStyle'> = {}
  const b = isObj(t.board) ? cleanBoard(t.board) : null
  if (b) out.board = b
  const ws = isObj(t.widgetStyle) ? cleanStyle(t.widgetStyle) : {}
  if (Object.keys(ws).length) out.widgetStyle = ws
  return out
}

function cleanTheme(t: unknown): Theme | null {
  if (!isObj(t) || typeof t.id !== 'string' || !isObj(t.light) || !isObj(t.dark)) return null
  const tok = (o: Record<string, unknown>) => {
    const keys = ['background', 'surface', 'text', 'textSecondary', 'border'] as const
    const out: Record<string, string> = {}
    for (const k of keys) {
      if (!isHex(o[k])) return null
      out[k] = normalizeHex(o[k] as string)
    }
    return out as unknown as Theme['light']
  }
  const light = tok(t.light), dark = tok(t.dark)
  if (!light || !dark) return null
  return {
    id: t.id,
    name: typeof t.name === 'string' ? t.name.slice(0, 60) : 'Theme',
    light,
    dark,
    paletteId: typeof t.paletteId === 'string' ? t.paletteId : undefined,
    background: isObj(t.background) ? (t.background as Theme['background']) : undefined,
    ...themeExtras(t)
  }
}

export { cleanPalette, cleanTheme }

/** Load anything (possibly corrupt or old) into a valid Settings object. */
const PERMISSION_KINDS = ['media', 'geolocation', 'notifications', 'clipboard-read', 'display-capture'] as const
const SITE_KEY = /^[a-z0-9.\-_:[\]]{1,260}$/

/** Site settings from anywhere (saved file, backup, a page's request): known fields only, in range. */
export function cleanSites(raw: unknown): Record<string, SiteSettings> {
  const out: Record<string, SiteSettings> = {}
  if (!isObj(raw)) return out
  for (const [host, v] of Object.entries(raw).slice(0, 2000)) {
    const key = host.toLowerCase()
    if (!SITE_KEY.test(key) || !isObj(v)) continue
    const o = v as Record<string, unknown>
    const s: SiteSettings = {}
    if (typeof o.zoom === 'number' && Number.isFinite(o.zoom) && o.zoom >= 0.25 && o.zoom <= 5 && o.zoom !== 1) s.zoom = o.zoom
    for (const k of ['forceDark', 'blocked', 'originalIcon'] as const) if (o[k] === true) s[k] = true
    if (o.adblock === false) s.adblock = false
    if (typeof o.css === 'string' && o.css.trim()) s.css = o.css.slice(0, 50_000)
    if (isObj(o.permissions)) {
      const p: NonNullable<SiteSettings['permissions']> = {}
      for (const k of PERMISSION_KINDS) {
        const g = (o.permissions as Record<string, unknown>)[k]
        if (g === 'allow' || g === 'deny') p[k] = g
      }
      if (Object.keys(p).length) s.permissions = p
    }
    if (Array.isArray(o.apps)) {
      const apps = [...new Set(o.apps.filter((a): a is string => typeof a === 'string' && /^[a-z][a-z0-9+.-]{0,40}$/.test(a)))].slice(0, 50)
      if (apps.length) s.apps = apps
    }
    if (Object.keys(s).length) out[key] = s
  }
  return out
}

export function normalizeSettings(raw: unknown): Settings {
  const def = defaultSettings()
  const migrated = migrate(raw)
  const s = mergeTyped(def, migrated)
  // Per-site entries are objects under arbitrary host keys, which mergeTyped can't keep: cleaned here.
  s.sites = cleanSites(isObj(migrated) ? (migrated as Record<string, unknown>).sites : undefined)
  s.version = SETTINGS_VERSION
  s.palettes = s.palettes.map(cleanPalette).filter((p): p is Palette => !!p)
  s.themes = s.themes.map(cleanTheme).filter((t): t is Theme => !!t)
  // Widgets: keep known ids, add any missing ones.
  const known = new Map(DEFAULT_WIDGETS.map((w) => [w.id, w]))
  const seen = new Set<string>()
  s.newTab.widgets = s.newTab.widgets
    .filter((w) => isObj(w) && known.has(w.id) && !seen.has(w.id) && seen.add(w.id))
    .map((w) => mergeTyped({ ...known.get(w.id)! }, w))
  for (const w of DEFAULT_WIDGETS) if (!seen.has(w.id)) s.newTab.widgets.push({ ...w })
  s.bible = cleanBibleSettings(s.bible)
  s.background = cleanWallpaper(s.background, def.background)
  s.newTab.glass = cleanGlass(s.newTab.glass)
  if (!PEEK_KEYS.some((k) => k.value === s.newTab.peekKey)) s.newTab.peekKey = 'Backquote'
  s.shortcuts = { ...DEFAULT_SHORTCUTS, ...Object.fromEntries(Object.entries(s.shortcuts).filter(([, v]) => typeof v === 'string')) }
  if (!s.workspaces.length) s.workspaces = def.workspaces
  s.workspaces = s.workspaces.filter((w) => isObj(w) && typeof w.id === 'string').map((w) => mergeTyped({ ...def.workspaces[0], pinned: [] }, w))
  if (!s.workspaces.some((w) => w.id === s.activeWorkspaceId)) s.activeWorkspaceId = s.workspaces[0].id
  s.appearance.uiScale = Math.min(1.5, Math.max(0.8, s.appearance.uiScale))
  if (![300, 400, 500].includes(s.appearance.fontWeight)) s.appearance.fontWeight = 400
  if (s.appearance.font !== 'system' && s.appearance.font !== 'plex') s.appearance.font = 'system'
  s.layout.radius = Math.min(20, Math.max(0, Math.round(s.layout.radius)))
  s.layout.elevation = Math.min(4, Math.max(0, Math.round(s.layout.elevation)))
  if (!MODEL_ID.test(s.ai.model)) s.ai.model = DEFAULT_AI_MODEL
  if (!['text', 'visual', 'both'].includes(s.ai.defaultMode)) s.ai.defaultMode = 'text'
  if (s.ai.speed !== 'quick' && s.ai.speed !== 'thorough') s.ai.speed = 'quick'
  s.ai.neverSend = cleanPatterns(s.ai.neverSend)
  s.ai.panelWidth = Math.min(720, Math.max(300, Math.round(s.ai.panelWidth)))
  const g = s.widgetGlobals
  g.name = g.name.slice(0, 60)
  if (!['metric', 'imperial'].includes(g.units)) g.units = 'metric'
  if (!['monday', 'sunday'].includes(g.weekStart)) g.weekStart = 'monday'
  const loc = g.location
  if (!Number.isFinite(loc.lat) || Math.abs(loc.lat) > 90 || !Number.isFinite(loc.lon) || Math.abs(loc.lon) > 180) g.location = { label: '', lat: 0, lon: 0, timezone: '' }
  loc.label = loc.label.slice(0, 120)
  if (!/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)*$|^$/.test(loc.timezone)) loc.timezone = ''
  return s
}

/** Deep-set a value by path ("layout.radius") returning a new object. */
export function setPath<T extends object>(obj: T, path: string, value: unknown): T {
  const keys = path.split('.')
  const clone = (Array.isArray(obj) ? [...obj] : { ...obj }) as unknown as Record<string, unknown>
  let cur = clone
  for (let i = 0; i < keys.length - 1; i++) {
    const k = keys[i]
    const next = cur[k]
    cur[k] = Array.isArray(next) ? [...next] : { ...(next as object) }
    cur = cur[k] as Record<string, unknown>
  }
  cur[keys[keys.length - 1]] = value
  return clone as T
}

export function getPath(obj: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((o, k) => (isObj(o) || Array.isArray(o) ? (o as Record<string, unknown>)[k] : undefined), obj)
}
