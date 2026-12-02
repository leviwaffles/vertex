// Applies settings to the current document: theme variables, font weight, UI scale, custom CSS.
import { resolveTheme, type ResolvedTheme } from '@shared/theme'
import type { Settings } from '@shared/types'
import { vx } from './vx'

export interface ThemeState {
  settings: Settings
  system: { systemDark: boolean; reduceMotion: boolean; reduceTransparency?: boolean; onBattery?: boolean }
  workspaceId?: string
}

let customStyle: HTMLStyleElement | null = null
let lastLook = ''
let fadeTimer: ReturnType<typeof setTimeout> | undefined

/**
 * Cross-fade colors when the look switches (light/dark, theme, palette, workspace), but not while
 * dragging a color picker, where a fade would feel laggy.
 */
function crossfade(st: ThemeState, t: ResolvedTheme): void {
  const s = st.settings
  const ws = s.workspaces.find((w) => w.id === (st.workspaceId ?? s.activeWorkspaceId))
  const look = [t.dark, s.appearance.themeId, ws?.paletteId || s.accents.activePaletteId, st.workspaceId].join('|')
  const changed = lastLook !== '' && look !== lastLook
  lastLook = look
  if (!changed || t.vars['--dur'] === '0ms') return
  const root = document.documentElement
  root.classList.add('vx-theming')
  clearTimeout(fadeTimer)
  fadeTimer = setTimeout(() => root.classList.remove('vx-theming'), 420)
}

export function applyTheme(st: ThemeState, opts: { customCss?: boolean } = {}): ResolvedTheme {
  const t = resolveTheme(st.settings, st.system.systemDark, st.workspaceId, st.system.reduceMotion)
  crossfade(st, t)
  const root = document.documentElement
  for (const [k, v] of Object.entries(t.vars)) root.style.setProperty(k, v)
  root.toggleAttribute('data-dark', t.dark)
  root.dataset.density = st.settings.layout.density
  if (opts.customCss !== false) {
    if (!customStyle) {
      customStyle = document.createElement('style')
      customStyle.id = 'vx-custom-css'
      document.head.appendChild(customStyle)
    }
    customStyle.textContent = st.settings.appearance.customCss
  }
  return t
}

let adjust: ((s: Settings) => Settings) | null = null
let rerun: (() => void) | null = null

/**
 * Let a page change the settings the theme is computed from (the new tab uses this for a board's own
 * accent palette). Pages still read the real settings; only colors follow the adjusted ones.
 */
export function setThemeAdjust(fn: ((s: Settings) => Settings) | null): void {
  adjust = fn
  rerun?.()
}

/** Load settings + system info, apply the theme, and keep it updated. Calls back on every change. */
export async function bootTheme(onChange?: (st: ThemeState, theme: ResolvedTheme) => void, opts: { workspace?: boolean } = {}): Promise<ThemeState> {
  const [settings, info] = await Promise.all([vx.invoke('settings.get'), vx.invoke('system.info')])
  const ctx = opts.workspace ? await vx.invoke('page.context').catch(() => null) : null
  const st: ThemeState = { settings, system: { systemDark: info.systemDark, reduceMotion: info.reduceMotion, reduceTransparency: info.reduceTransparency, onBattery: info.onBattery }, workspaceId: ctx?.workspaceId }
  const run = () => {
    const t = applyTheme(adjust ? { ...st, settings: adjust(st.settings) } : st)
    onChange?.(st, t)
  }
  rerun = run
  vx.on('settings', (s) => {
    st.settings = s
    run()
  })
  vx.on('system', (sys) => {
    st.system = sys
    run()
  })
  run()
  await document.fonts.ready.catch(() => {})
  return st
}
