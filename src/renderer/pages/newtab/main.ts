// New tab: the background plus the widget board. The board itself (layout, widgets, live sync) lives
// in runtime/; this file boots it and owns the page chrome around it (background, dock).
import { vx } from '../../common/vx'
import { bootTheme, applyTheme, type ThemeState } from '../../common/theme'
import { BackgroundRenderer, imageFilterCss } from '../../common/background'
import { h } from '../../common/dom'
import { icons } from '../../common/icons'
import { activeBackground, type ResolvedTheme } from '@shared/theme'
import { Runtime } from './runtime/runtime'
import { Editor } from './edit/editor'

const board = document.getElementById('board')!
const dock = document.getElementById('dock')!
const canvas = document.getElementById('bg') as HTMLCanvasElement
const bgImage = document.getElementById('bg-image')!
const renderer = new BackgroundRenderer(canvas)

let st: ThemeState
let theme: ResolvedTheme
let rt: Runtime | null = null
let editor: Editor | null = null
let lastBg = ''

function paintBackground(): void {
  const bg = activeBackground(st.settings, st.workspaceId)
  renderer.reduceMotion = st.system.reduceMotion || st.settings.appearance.reduceMotion === 'on'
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

function renderDock(): void {
  dock.replaceChildren(
    ...(editor && !rt?.isPrivate ? [editor.dockButton()] : []),
    h('button.icon-btn', {
      type: 'button',
      title: 'New background (reshuffle)',
      'aria-label': 'Reshuffle background',
      html: icons.shuffle,
      onclick: () => vx.invoke('settings.set', 'background.seed', Math.floor(Math.random() * 1_000_000))
    }),
    h('button.icon-btn', { type: 'button', title: 'Settings', 'aria-label': 'Settings', html: icons.settings, onclick: () => vx.invoke('action.run', 'open.settings', 'newtab') })
  )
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
  theme = applyTheme(st)
  paintBackground()
  renderDock()

  const [ctx, docRes, data] = await Promise.all([vx.invoke('page.context').catch(() => ({ workspaceId: '', private: false })), vx.invoke('board.doc'), vx.invoke('newtab.data')])
  document.documentElement.toggleAttribute('data-private', ctx.private)
  rt = new Runtime(board, st, data, ctx.private)
  rt.setTheme(st, theme)
  rt.setDoc(docRes.doc, docRes.rev)
  editor = new Editor(rt)
  renderDock()
  // Another new tab (or Settings) changed the boards: follow along.
  vx.on('boards', (e) => rt?.setDoc(e.doc, e.rev))
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden || !rt) return
    rt.setAppData(await vx.invoke('newtab.data'))
  })
}

void main()
