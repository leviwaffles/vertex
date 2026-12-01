// New tab: the background plus the widget board. The board itself (layout, widgets, live sync) lives
// in runtime/; this file boots it and owns the page around it: the background (per-board, in one of
// three scroll modes), the board's own accent palette, and the corner dock.
import { vx } from '../../common/vx'
import { bootTheme, setThemeAdjust, type ThemeState } from '../../common/theme'
import { BackgroundRenderer, imageFilterCss } from '../../common/background'
import { h } from '../../common/dom'
import { icons } from '../../common/icons'
import { activeBackground, type ResolvedTheme } from '@shared/theme'
import type { BackgroundSettings, Settings } from '@shared/types'
import type { Board } from '@shared/widgets/model'
import { Runtime } from './runtime/runtime'
import type { Editor } from './edit/editor'
import { BoardChrome } from './scroll'
import { initPeek } from './peek'
import { initOverlay, isOverlay } from './overlay'

const board = document.getElementById('board')!
const dock = document.getElementById('dock')!
const canvas = document.getElementById('bg') as HTMLCanvasElement
const bgImage = document.getElementById('bg-image')!
const renderer = new BackgroundRenderer(canvas)
const root = document.documentElement

let st: ThemeState
let theme: ResolvedTheme
let rt: Runtime | null = null
let editor: Editor | null = null
let lastBg = ''
/** Parallax background moves at this fraction of the scroll speed. */
const PARALLAX = 0.35

/** The board's own accent palette, if it has one, replaces the workspace palette while it's shown. */
function withBoardPalette(s: Settings): Settings {
  const pid = rt?.board?.paletteId
  if (!pid) return s
  const ws = st.workspaceId ?? s.activeWorkspaceId
  return { ...s, accents: { ...s.accents, activePaletteId: pid }, workspaces: s.workspaces.map((w) => (w.id === ws ? { ...w, paletteId: pid } : w)) }
}

function backgroundFor(b: Board | undefined): BackgroundSettings {
  const base = activeBackground(st.settings, st.workspaceId)
  return b?.background.settings ? { ...base, ...b.background.settings } : base
}

const reduce = () => st.system.reduceMotion || st.settings.appearance.reduceMotion === 'on'

/** The tallest background canvas drawn (browsers limit canvas size; memory grows with it). */
const BG_MAX = () => Math.floor(30000 / Math.max(1, devicePixelRatio))

/**
 * Fixed (default), scroll with content (one seamless background as tall as the board), or parallax.
 * A board taller than the biggest background Vertex draws falls back to fixed rather than show a seam.
 */
function bgMode(): 'fixed' | 'scroll' | 'parallax' {
  const m = rt?.board?.background.mode ?? 'fixed'
  if (m === 'parallax' && reduce()) return 'fixed'
  const docH = document.documentElement.scrollHeight
  const need = m === 'scroll' ? Math.ceil(docH / innerHeight) * innerHeight : m === 'parallax' ? innerHeight + Math.max(0, docH - innerHeight) * PARALLAX : 0
  return need > BG_MAX() ? 'fixed' : m
}

function paintBackground(): void {
  if (isOverlay) return // the page under the board is the background
  const bg = backgroundFor(rt?.board)
  renderer.reduceMotion = reduce()
  root.dataset.bgmode = bgMode()
  sizeBackground()
  const key = JSON.stringify([bg, theme.accents.accents, theme.accents.bgMix, theme.dark, renderer.reduceMotion])
  if (key === lastBg) return
  lastBg = key
  if (bg.kind === 'image' && bg.imagePath) {
    canvas.hidden = true
    renderer.stop()
    bgImage.hidden = false
    const f = imageFilterCss(bg.imageFilter, bg.imageFilterStrength)
    bgImage.style.backgroundImage = `url("vertex://bg/${encodeURIComponent(bg.imagePath)}")`
    bgImage.style.filter = f.filter
    const tint = bgImage.firstElementChild as HTMLElement
    tint.style.background = f.overlay ?? 'transparent'
    tint.style.mixBlendMode = f.blend
    bgImage.style.setProperty('--tint-strength', String(bg.imageFilter === 'none' ? 0 : bg.imageFilterStrength))
    return
  }
  bgImage.hidden = true
  canvas.hidden = false
  renderer.update(bg, { accents: theme.accents.accents, mix: theme.accents.bgMix, dark: theme.dark })
}

/**
 * Background height per mode. Scroll-with-content draws one background as tall as the page (rounded
 * up to whole screens, so adding a row doesn't redraw it); parallax is a little taller than the window
 * and slides at a fraction of the scroll speed.
 */
function sizeBackground(): void {
  const mode = bgMode()
  root.dataset.bgmode = mode
  const docH = document.documentElement.scrollHeight
  let hgt = innerHeight
  if (mode === 'scroll') hgt = Math.ceil(docH / innerHeight) * innerHeight
  if (mode === 'parallax') hgt = Math.ceil(innerHeight + Math.max(0, docH - innerHeight) * PARALLAX)
  root.style.setProperty('--bg-h', `${hgt}px`)
  scrollBackground()
}

function scrollBackground(): void {
  root.style.setProperty('--bg-y', bgMode() === 'parallax' ? `${-Math.round(scrollY * PARALLAX)}px` : '0px')
}

function reshuffle(): void {
  const seed = Math.floor(Math.random() * 1_000_000)
  const b = rt?.board
  // A board with its own background gets a new seed of its own; otherwise the shared one changes.
  if (b?.background.settings && rt && editor) editor.apply({ ...b, background: { ...b.background, settings: { ...b.background.settings, seed } } }, '')
  else void vx.invoke('settings.set', 'background.seed', seed)
}

function renderDock(): void {
  dock.replaceChildren(
    ...(editor && !rt?.isPrivate ? [editor.dockButton()] : []),
    h('button.icon-btn', { type: 'button', title: 'New background (reshuffle)', 'aria-label': 'Reshuffle background', html: icons.shuffle, onclick: reshuffle }),
    h('button.icon-btn', { type: 'button', title: 'Settings', 'aria-label': 'Settings', html: icons.settings, onclick: () => vx.invoke('action.run', 'open.settings', 'newtab') })
  )
}

/**
 * The editor (edit mode, gallery, panels, widget menus) is its own chunk, loaded right after the first
 * paint, or at once when something asks for it. Ctrl+E or a right-click in between isn't lost.
 */
let editorLoad: Promise<Editor | null> | null = null
function loadEditor(): Promise<Editor | null> {
  if (isOverlay || !rt) return Promise.resolve(null)
  return (editorLoad ??= import('./edit/editor').then((m) => {
    editor = new m.Editor(rt!)
    renderDock()
    return editor
  }))
}

function earlyEditor(): void {
  const key = (e: KeyboardEvent) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'e') return
    e.preventDefault()
    void ready().then((ed) => ed?.toggle(true))
  }
  const menu = (e: MouseEvent) => {
    const t = e.target as HTMLElement
    if (t.closest('a[href], input, textarea, select, [contenteditable]') || (getSelection()?.toString() ?? '') !== '') return
    e.preventDefault()
    void ready().then(() => t.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY })))
  }
  document.addEventListener('keydown', key)
  document.addEventListener('contextmenu', menu)
  const ready = () =>
    loadEditor().then((ed) => {
      document.removeEventListener('keydown', key)
      document.removeEventListener('contextmenu', menu)
      return ed
    })
  // After the first paint, when the page is idle.
  requestAnimationFrame(() => setTimeout(() => requestIdleCallback(() => void ready(), { timeout: 1500 }), 0))
}

async function main(): Promise<void> {
  st = await bootTheme(
    (s, t) => {
      st = s
      theme = t
      if (!rt) return
      paintBackground()
      rt.setTheme(s, t)
    },
    { workspace: true }
  )
  const [ctx, docRes, data] = await Promise.all([vx.invoke('page.context').catch(() => ({ workspaceId: '', private: false })), vx.invoke('board.doc'), vx.invoke('newtab.data')])
  root.toggleAttribute('data-private', ctx.private)
  rt = new Runtime(board, st, data, ctx.private)
  // Colors follow the shown board's palette; this re-applies the theme (and calls back above).
  rt.onBoard.add(() => setThemeAdjust(withBoardPalette))
  const chrome = new BoardChrome(rt)
  chrome.onScroll.add(scrollBackground)
  rt.onLayout.add(sizeBackground)
  // The theme callback can't reach the board before it exists: hand it the first theme directly.
  setThemeAdjust(null)
  rt.setTheme(st, theme)
  rt.setDoc(docRes.doc, docRes.rev)
  if (isOverlay) initOverlay(dock)
  else renderDock()
  paintBackground()
  initPeek(() => st.settings.newTab.peekKey)
  // The board on top of a page is for using widgets; customizing happens on a new tab.
  if (!isOverlay) earlyEditor()
  // Commands from the palette (add a widget, customize, switch board).
  const runOps = async () => {
    for (const o of await vx.invoke('board.ops')) {
      if (o.op === 'switch') rt?.switchTo(o.id)
      else {
        const ed = await loadEditor()
        if (o.op === 'gallery') ed?.openGallery()
        else ed?.toggle(true)
        if (o.op === 'add') ed?.add(o.type)
      }
    }
  }
  vx.on('boardOp', () => void runOps())
  void runOps()
  // Another new tab (or Settings) changed the boards: follow along.
  vx.on('boards', (e) => rt?.setDoc(e.doc, e.rev))
  vx.on('wdata', (e) => rt?.hostFor(e.id)?.dataChanged(e.data))
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden || !rt) return
    rt.setAppData(await vx.invoke('newtab.data'))
  })
}

void main()
