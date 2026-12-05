// Turns settings into concrete colors and CSS variables. Every surface (chrome, overlay, internal pages)
// applies the same variables, so the accent system is the single source of truth.
import { BUILTIN_PALETTES, BUILTIN_THEMES } from './defaults'
import { ensureContrast, mix, onColor, rgba } from './color'
import { ACCENT_ROLES, type AccentRole, type BackgroundSettings, type ColorTokens, type Palette, type Settings, type Theme } from './types'

export function allPalettes(s: Settings): Palette[] {
  return [...BUILTIN_PALETTES, ...s.palettes]
}
export function allThemes(s: Settings): Theme[] {
  return [...BUILTIN_THEMES, ...s.themes]
}

export function findPalette(s: Settings, id?: string): Palette {
  const list = allPalettes(s)
  return list.find((p) => p.id === id) ?? list.find((p) => p.id === s.accents.activePaletteId) ?? BUILTIN_PALETTES[0]
}

export function activeTheme(s: Settings): Theme {
  return allThemes(s).find((t) => t.id === s.appearance.themeId) ?? BUILTIN_THEMES[0]
}

/** The palette in effect: the active workspace's palette if it has one, else the global one. */
export function activePalette(s: Settings, workspaceId = s.activeWorkspaceId): Palette {
  const ws = s.workspaces.find((w) => w.id === workspaceId)
  return findPalette(s, ws?.paletteId || s.accents.activePaletteId)
}

export function activeBackground(s: Settings, workspaceId = s.activeWorkspaceId): BackgroundSettings {
  const ws = s.workspaces.find((w) => w.id === workspaceId)
  return { ...s.background, ...(ws?.background ?? {}) }
}

/** Is dark mode in effect right now? */
export function isDark(s: Settings, systemDark: boolean, now = new Date()): boolean {
  const m = s.appearance.mode
  if (m === 'dark') return true
  if (m === 'light') return false
  if (m === 'auto') return systemDark
  const mins = now.getHours() * 60 + now.getMinutes()
  const p = (t: string) => {
    const [h, mm] = t.split(':').map(Number)
    return (h || 0) * 60 + (mm || 0)
  }
  const d = p(s.appearance.darkFrom), l = p(s.appearance.lightFrom)
  return d > l ? mins >= d || mins < l : mins >= d && mins < l
}

export interface ResolvedAccents {
  accents: [string, string, string]
  roles: Record<AccentRole, string>
  bgMix: [number, number, number]
}

export function resolveAccents(palette: Palette, tokens: ColorTokens, dark: boolean, adjust: boolean): ResolvedAccents {
  const raw = palette.mode === 'single' ? ([palette.accents[0], palette.accents[0], palette.accents[0]] as [string, string, string]) : palette.accents
  const accents = raw.map((a) => (dark && adjust ? ensureContrast(a, tokens.background, 3) : a)) as [string, string, string]
  const roles = {} as Record<AccentRole, string>
  for (const r of ACCENT_ROLES) roles[r] = accents[(palette.mode === 'single' ? 1 : palette.roles[r]) - 1]
  const bgMix: [number, number, number] = palette.mode === 'single' ? [1, 0, 0] : palette.bgMix
  return { accents, roles, bgMix }
}

export interface ResolvedTheme {
  dark: boolean
  tokens: ColorTokens
  accents: ResolvedAccents
  vars: Record<string, string>
  /** Color behind the tabs and toolbar (the page floats on it). */
  frame: string
}

/** The interface typefaces (appearance.font). The system one is Segoe UI on Windows, the desktop's sans on Linux. */
export const FONT_SYSTEM = "'Segoe UI Variable Text', 'Segoe UI', system-ui, -apple-system, 'Cantarell', 'Noto Sans', 'Ubuntu', sans-serif"
export const FONT_PLEX = "'IBM Plex Mono', ui-monospace, monospace"

const DENSITY = {
  compact: { tabH: 30, barH: 34, pad: 6, gap: 4 },
  comfortable: { tabH: 36, barH: 40, pad: 10, gap: 6 },
  spacious: { tabH: 42, barH: 46, pad: 14, gap: 8 }
}

const SHADOWS = [
  'none',
  '0 1px 2px rgba(0,0,0,0.04), 0 1px 6px rgba(0,0,0,0.04)',
  '0 1px 3px rgba(0,0,0,0.06), 0 4px 14px rgba(0,0,0,0.06)',
  '0 2px 6px rgba(0,0,0,0.08), 0 8px 24px rgba(0,0,0,0.09)',
  '0 4px 10px rgba(0,0,0,0.12), 0 14px 40px rgba(0,0,0,0.14)'
]

export function resolveTheme(s: Settings, systemDark: boolean, workspaceId?: string, reduceMotionSystem = false): ResolvedTheme {
  const dark = isDark(s, systemDark)
  const theme = activeTheme(s)
  const tokens = dark ? theme.dark : theme.light
  const palette = activePalette(s, workspaceId)
  const acc = resolveAccents(palette, tokens, dark, s.accents.adjustDarkContrast)
  const d = DENSITY[s.layout.density]
  const reduce = s.appearance.reduceMotion === 'on' || (s.appearance.reduceMotion === 'system' && reduceMotionSystem)
  const shadowBase = SHADOWS[s.layout.elevation] ?? SHADOWS[1]
  const vars: Record<string, string> = {
    '--bg': tokens.background,
    '--surface': tokens.surface,
    '--text': tokens.text,
    '--text-2': tokens.textSecondary,
    '--border': tokens.border,
    '--hover': rgba(tokens.text, dark ? 0.08 : 0.05),
    '--active': rgba(tokens.text, dark ? 0.13 : 0.09),
    '--surface-2': mix(tokens.surface, tokens.background, 0.5),
    '--scrim': dark ? 'rgba(0,0,0,0.45)' : 'rgba(20,20,10,0.18)',
    '--accent-1': acc.accents[0],
    '--accent-2': acc.accents[1],
    '--accent-3': acc.accents[2],
    '--on-accent-1': onColor(acc.accents[0]),
    '--on-accent-2': onColor(acc.accents[1]),
    '--on-accent-3': onColor(acc.accents[2]),
    '--radius': `${s.layout.radius}px`,
    '--radius-sm': `${Math.max(0, Math.round(s.layout.radius * 0.6))}px`,
    '--shadow': dark ? shadowBase.replace(/rgba\(0,0,0,([\d.]+)\)/g, (_, a) => `rgba(0,0,0,${Math.min(0.6, Number(a) * 3).toFixed(2)})`) : shadowBase,
    '--tab-h': `${d.tabH}px`,
    '--bar-h': `${d.barH}px`,
    '--pad': `${d.pad}px`,
    '--gap': `${d.gap}px`,
    '--font-ui': s.appearance.font === 'plex' ? FONT_PLEX : FONT_SYSTEM,
    '--font-mono': FONT_PLEX,
    '--font-weight': String(s.appearance.fontWeight),
    '--font-weight-strong': String(Math.min(600, s.appearance.fontWeight + 100)),
    '--ui-scale': String(s.appearance.uiScale),
    '--dur': reduce ? '0ms' : '170ms',
    '--ease': 'cubic-bezier(0.2, 0, 0, 1)'
  }
  // Accents as text in widgets: nudged only as far as needed to read on cards and on the page. Big
  // numbers need 3:1 (--ink-…), small text 4.5:1 (--ink-s-…). Off in dark mode if you turned adjusting off.
  const ink = (c: string, ratio: number) => (dark && !s.accents.adjustDarkContrast ? c : ensureContrast(ensureContrast(c, tokens.surface, ratio), tokens.background, ratio))
  ;[acc.accents[0], acc.accents[1], acc.accents[2], acc.roles.widgetPrimary, acc.roles.widgetData, acc.roles.widgetHighlight].forEach((c, i) => {
    const name = ['1', '2', '3', 'widgetPrimary', 'widgetData', 'widgetHighlight'][i]
    vars[`--ink-${name}`] = ink(c, 3)
    vars[`--ink-s-${name}`] = ink(c, 4.5)
  })
  for (const r of ACCENT_ROLES) {
    vars[`--a-${r}`] = acc.roles[r]
    vars[`--on-a-${r}`] = onColor(acc.roles[r])
  }
  vars['--selection'] = rgba(acc.roles.focus, dark ? 0.45 : 0.25)
  // The frame the browser UI sits on: a shade deeper than the page background, so the page reads as a
  // card floating on it.
  const frame = dark ? mix(tokens.background, '#000000', 0.32) : mix(tokens.background, tokens.text, 0.055)
  vars['--frame'] = frame
  vars['--frame-hover'] = rgba(tokens.text, dark ? 0.07 : 0.05)
  vars['--frame-active'] = rgba(tokens.text, dark ? 0.11 : 0.08)
  vars['--card-shadow'] = dark ? '0 0 0 1px rgba(255,255,255,0.05), 0 2px 8px rgba(0,0,0,0.45), 0 12px 32px rgba(0,0,0,0.35)' : '0 0 0 1px rgba(0,0,0,0.045), 0 1px 3px rgba(0,0,0,0.05), 0 8px 28px rgba(0,0,0,0.07)'
  return { dark, tokens, accents: acc, vars, frame }
}

export function varsToCss(vars: Record<string, string>): string {
  return ':root{' + Object.entries(vars).map(([k, v]) => `${k}:${v};`).join('') + '}'
}
