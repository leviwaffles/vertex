// New tab: geometric background + a drag-to-arrange widget board.
import { vx } from '../../common/vx'
import { bootTheme, type ThemeState } from '../../common/theme'
import { BackgroundRenderer, imageFilterCss } from '../../common/background'
import { h, clear, debounce } from '../../common/dom'
import { icons } from '../../common/icons'
import { faviconEl } from '../../common/favicon'
import { logoSvg } from '@shared/logo'
import { activeBackground, type ResolvedTheme } from '@shared/theme'
import { SEARCH_ENGINES } from '@shared/defaults'
import { resolveInput } from '@shared/url'
import { uid } from '@shared/random'
import type { NewTabData } from '@shared/ipc'
import type { PinnedSite, Settings, WidgetId, WidgetLayout } from '@shared/types'

const COLS = 12
const ROW_H = 72
const board = document.getElementById('board')!
const dock = document.getElementById('dock')!
const canvas = document.getElementById('bg') as HTMLCanvasElement
const bgImage = document.getElementById('bg-image')!
const renderer = new BackgroundRenderer(canvas)

let st: ThemeState
let theme: ResolvedTheme
let data: NewTabData = { recentlyClosed: [], favicons: {} }
let editing = false
let clockTimer: ReturnType<typeof setInterval> | undefined

const LABELS: Record<WidgetId, string> = { search: 'Search', pinned: 'Pinned sites', clock: 'Clock', notes: 'Notes', recent: 'Recently closed', greeting: 'Greeting', logo: 'Logo' }

const workspace = () => st.settings.workspaces.find((w) => w.id === st.workspaceId) ?? st.settings.workspaces[0]

function paintBackground(): void {
  const bg = activeBackground(st.settings, st.workspaceId)
  renderer.reduceMotion = st.system.reduceMotion || st.settings.appearance.reduceMotion === 'on'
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

// ---------- widgets ----------
function clockWidget(s: Settings): HTMLElement {
  const el = h(`div.clock.${s.newTab.clockStyle}`)
  const tick = () => {
    const now = new Date()
    clear(el)
    if (s.newTab.clockStyle === 'analog') {
      const hA = ((now.getHours() % 12) + now.getMinutes() / 60) * 30
      const mA = now.getMinutes() * 6
      const marks = Array.from({ length: 12 }, (_, i) => {
        const a = (i * 30 * Math.PI) / 180
        return `<circle cx="${50 + Math.sin(a) * 42}" cy="${50 - Math.cos(a) * 42}" r="${i % 3 ? 0.9 : 1.6}" fill="currentColor" opacity=".6"/>`
      }).join('')
      el.innerHTML = `<svg viewBox="0 0 100 100">${marks}<line x1="50" y1="50" x2="${50 + Math.sin((hA * Math.PI) / 180) * 24}" y2="${50 - Math.cos((hA * Math.PI) / 180) * 24}" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><line x1="50" y1="50" x2="${50 + Math.sin((mA * Math.PI) / 180) * 35}" y2="${50 - Math.cos((mA * Math.PI) / 180) * 35}" stroke="var(--accent-2)" stroke-width="2" stroke-linecap="round"/><circle cx="50" cy="50" r="3" fill="currentColor"/></svg>`
      el.append(h('div.date', now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })))
      return
    }
    let hh = now.getHours()
    const ampm = hh >= 12 ? 'PM' : 'AM'
    if (!s.newTab.hour24) hh = hh % 12 || 12
    const H = s.newTab.hour24 ? String(hh).padStart(2, '0') : String(hh)
    const M = String(now.getMinutes()).padStart(2, '0')
    const time = h('div.time')
    if (s.newTab.clockStyle === 'stacked') time.append(h('span', H.padStart(2, '0')), h('span', M))
    else time.append(`${H}:${M}`, s.newTab.hour24 ? '' : h('span.ampm', ampm))
    el.append(time, h('div.date', now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })))
  }
  tick()
  clearInterval(clockTimer)
  clockTimer = setInterval(tick, 5000)
  return el
}

function searchWidget(s: Settings): HTMLElement {
  const input = h('input', { type: 'text', placeholder: 'Search the web or type a URL', spellcheck: 'false', 'aria-label': 'Search' }) as HTMLInputElement
  const name = s.search.engine === 'custom' ? 'Custom' : SEARCH_ENGINES[s.search.engine]?.name ?? 'Google'
  const form = h('form.search', { role: 'search' }, h('span', { html: icons.search }), input, h('span.engine', name))
  form.addEventListener('submit', (e) => {
    e.preventDefault()
    const v = input.value.trim()
    if (v) location.assign(resolveInput(v, s))
  })
  return form
}

/** Small stable hash, so each site keeps the same tile color. */
const hashOf = (t: string) => [...t].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7)

function pinnedWidget(s: Settings): HTMLElement {
  const ws = workspace()
  const grid = h('div.pinned')
  for (const p of ws.pinned) {
    // A site you haven't visited yet has no icon: show a monogram tinted with one of your accents.
    const icon = data.favicons[p.url]
    const ic = icon
      ? h('span.ic', faviconEl(p.url, icon, s, theme.accents.roles.siteIcons, 24))
      : h(`span.ic.mono.tone${(hashOf(p.url) % 3) + 1}`, (p.title || p.url.replace(/^https?:\/\/(www\.)?/, '')).trim().charAt(0).toUpperCase() || '•')
    const tile = h('a.tile', { href: p.url, title: p.url, oncontextmenu: (e: MouseEvent) => (e.preventDefault(), editPinned(p)) }, ic, h('span.name', p.title))
    tile.append(
      h('button.x', {
        title: 'Remove',
        html: icons.close,
        onclick: (e: MouseEvent) => {
          e.preventDefault()
          e.stopPropagation()
          savePinned(ws.pinned.filter((x) => x.id !== p.id))
        }
      })
    )
    grid.append(tile)
  }
  grid.append(h('a.tile.add', { href: '#', onclick: (e: MouseEvent) => (e.preventDefault(), editPinned(null)) }, h('span.ic', { html: icons.plus }), h('span.name', 'Add site')))
  return grid
}

function savePinned(list: PinnedSite[]): void {
  const s = st.settings
  const ws = s.workspaces.map((w) => (w.id === workspace().id ? { ...w, pinned: list } : w))
  void vx.invoke('settings.set', 'workspaces', ws)
}

function editPinned(p: PinnedSite | null): void {
  const dlg = h('dialog.card', { style: 'border:1px solid var(--border);padding:18px;width:340px;color:var(--text);background:var(--surface)' }) as HTMLDialogElement
  const title = h('input.input', { value: p?.title ?? '', placeholder: 'Name' }) as HTMLInputElement
  const url = h('input.input', { value: p?.url ?? '', placeholder: 'https://example.com' }) as HTMLInputElement
  const form = h(
    'form.add-form',
    h('h3', { style: 'font-size:14px;margin-bottom:4px' }, p ? 'Edit site' : 'Add a pinned site'),
    url,
    title,
    h('div', { style: 'display:flex;gap:8px;justify-content:flex-end;margin-top:6px' }, h('button.btn', { type: 'button', onclick: () => dlg.close() }, 'Cancel'), h('button.btn.primary', { type: 'submit' }, 'Save'))
  )
  form.addEventListener('submit', (e) => {
    e.preventDefault()
    let u = url.value.trim()
    if (!u) return
    if (!/^[a-z]+:\/\//i.test(u)) u = 'https://' + u
    try {
      u = new URL(u).href
    } catch {
      url.focus()
      return
    }
    const name = title.value.trim() || new URL(u).hostname.replace(/^www\./, '')
    const list = workspace().pinned
    savePinned(p ? list.map((x) => (x.id === p.id ? { ...x, url: u, title: name } : x)) : [...list, { id: uid('p'), url: u, title: name }])
    dlg.close()
  })
  dlg.append(form)
  dlg.addEventListener('close', () => dlg.remove())
  document.body.append(dlg)
  dlg.showModal()
  url.focus()
}

const saveNotes = debounce((v: string) => vx.invoke('settings.set', 'newTab.notes', v), 400)

function notesWidget(s: Settings): HTMLElement {
  const ta = h('textarea', { placeholder: 'Quick notes…', spellcheck: 'true' }) as HTMLTextAreaElement
  ta.value = s.newTab.notes
  ta.addEventListener('input', () => saveNotes(ta.value))
  return h('div.panel', h('h3', 'Notes'), ta)
}

function recentWidget(s: Settings): HTMLElement {
  const list = h('div.scroll')
  if (!data.recentlyClosed.length) list.append(h('div.muted', { style: 'font-size:12px;padding:4px' }, 'Nothing closed yet'))
  for (const r of data.recentlyClosed) list.append(h('a.rc', { href: r.url, title: r.url }, faviconEl(r.url, r.favicon ?? data.favicons[r.url], s, theme.accents.roles.siteIcons, 14), h('span', r.title || r.url)))
  return h('div.panel', h('h3', 'Recently closed'), list)
}

function greetingWidget(s: Settings): HTMLElement {
  const hr = new Date().getHours()
  const text = s.newTab.greetingByTime ? `${hr < 5 ? 'Good night' : hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening'}${s.newTab.greeting && s.newTab.greeting !== 'Hello' ? ', ' + s.newTab.greeting : ''}` : s.newTab.greeting
  return h('div.greeting', text)
}

function logoWidget(): HTMLElement {
  return h('div.logo-w', { html: logoSvg(theme.accents.accents, { size: 40, dot: 'var(--text)' }) })
}

function widgetContent(id: WidgetId, s: Settings): HTMLElement {
  switch (id) {
    case 'clock':
      return clockWidget(s)
    case 'search':
      return searchWidget(s)
    case 'pinned':
      return pinnedWidget(s)
    case 'notes':
      return notesWidget(s)
    case 'recent':
      return recentWidget(s)
    case 'greeting':
      return greetingWidget(s)
    case 'logo':
      return logoWidget()
  }
}

// ---------- layout ----------
function geometry() {
  const w = board.clientWidth
  const colW = w / COLS
  const rows = Math.max(...st.settings.newTab.widgets.filter((x) => x.enabled).map((x) => x.y + x.h), 6)
  const top = Math.max(24, (window.innerHeight - rows * ROW_H) / 2 - 20)
  return { colW, top }
}

function render(): void {
  const s = st.settings
  clear(board)
  board.classList.toggle('editing', editing)
  const { colW, top } = geometry()
  let widgets = s.newTab.widgets.filter((w) => w.enabled)
  if (s.newTab.clean && !editing) widgets = [{ id: 'search', enabled: true, x: 2, y: 3, w: 8, h: 1 }]
  for (const w of widgets) {
    const el = h('section.widget', { dataset: { id: w.id }, 'aria-label': LABELS[w.id] })
    const pos = (x: number, y: number, ww: number, hh: number) => {
      el.style.left = `${x * colW}px`
      el.style.top = `${top + y * ROW_H}px`
      el.style.width = `${ww * colW}px`
      el.style.height = `${hh * ROW_H}px`
    }
    pos(w.x, w.y, w.w, w.h)
    el.append(h('div.inner', widgetContent(w.id, s)), h('span.wlabel', LABELS[w.id]))
    const handle = h('span.resize', { title: 'Resize' })
    el.append(handle)
    if (editing) wireDrag(el, w, pos, handle)
    board.append(el)
  }
  renderDock()
}

function wireDrag(el: HTMLElement, w: WidgetLayout, pos: (x: number, y: number, w: number, h: number) => void, handle: HTMLElement): void {
  const start = (e: PointerEvent, mode: 'move' | 'resize') => {
    e.preventDefault()
    e.stopPropagation()
    const { colW } = geometry()
    const sx = e.clientX, sy = e.clientY
    const o = { ...w }
    let cur = { ...w }
    el.classList.add('dragging')
    el.setPointerCapture(e.pointerId)
    const move = (ev: PointerEvent) => {
      const dx = Math.round((ev.clientX - sx) / colW)
      const dy = Math.round((ev.clientY - sy) / ROW_H)
      if (mode === 'move') cur = { ...o, x: Math.max(0, Math.min(COLS - o.w, o.x + dx)), y: Math.max(0, Math.min(20, o.y + dy)) }
      else cur = { ...o, w: Math.max(1, Math.min(COLS - o.x, o.w + dx)), h: Math.max(1, Math.min(10, o.h + dy)) }
      pos(cur.x, cur.y, cur.w, cur.h)
    }
    const up = () => {
      el.classList.remove('dragging')
      el.removeEventListener('pointermove', move)
      const list = st.settings.newTab.widgets.map((x) => (x.id === w.id ? { ...x, x: cur.x, y: cur.y, w: cur.w, h: cur.h } : x))
      void vx.invoke('settings.set', 'newTab.widgets', list)
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up, { once: true })
  }
  el.addEventListener('pointerdown', (e) => start(e, 'move'))
  handle.addEventListener('pointerdown', (e) => start(e, 'resize'))
}

function renderDock(): void {
  clear(dock)
  if (editing) {
    const panel = h('div.edit-panel')
    for (const w of st.settings.newTab.widgets) {
      panel.append(
        h(`button.chipt${w.enabled ? '.on' : ''}`, {
          onclick: () => vx.invoke('settings.set', 'newTab.widgets', st.settings.newTab.widgets.map((x) => (x.id === w.id ? { ...x, enabled: !x.enabled } : x)))
        }, LABELS[w.id])
      )
    }
    panel.append(
      h(`button.chipt${st.settings.newTab.clean ? '.on' : ''}`, { onclick: () => vx.invoke('settings.set', 'newTab.clean', !st.settings.newTab.clean) }, 'Clean mode'),
      h('button.btn.small', { onclick: () => resetLayout() }, 'Reset layout'),
      h('button.btn.small.primary', { onclick: () => toggleEdit(false) }, 'Done')
    )
    dock.append(panel)
  } else {
    dock.append(
      h('button.icon-btn', { title: 'Customize this page', 'aria-label': 'Customize this page', html: icons.grid, onclick: () => toggleEdit(true) }),
      h('button.icon-btn', { title: 'New background (reshuffle)', 'aria-label': 'Reshuffle background', html: icons.shuffle, onclick: () => vx.invoke('settings.set', 'background.seed', Math.floor(Math.random() * 1_000_000)) }),
      h('button.icon-btn', { title: 'Settings', 'aria-label': 'Settings', html: icons.settings, onclick: () => vx.invoke('action.run', 'open.settings', 'newtab') })
    )
  }
}

function resetLayout(): void {
  void import('@shared/defaults').then(({ DEFAULT_WIDGETS }) => vx.invoke('settings.set', 'newTab.widgets', DEFAULT_WIDGETS))
}

function toggleEdit(on: boolean): void {
  editing = on
  render()
}

let lastKey = ''
async function refresh(): Promise<void> {
  const s = st.settings
  const key = JSON.stringify([s.newTab, s.workspaces, s.search, s.icons, theme.accents, s.sites, s.appearance.uiScale])
  paintBackground()
  if (key !== lastKey) {
    lastKey = key
    render()
  }
}

async function main(): Promise<void> {
  st = await bootTheme(
    (s, t) => {
      st = s
      theme = t
      if (data) void refresh()
    },
    { workspace: true }
  )
  const { applyTheme } = await import('../../common/theme')
  theme = applyTheme(st)
  data = await vx.invoke('newtab.data')
  void refresh()
  window.addEventListener('resize', debounce(render, 80))
  document.addEventListener('visibilitychange', async () => {
    if (!document.hidden) {
      data = await vx.invoke('newtab.data')
      lastKey = ''
      void refresh()
    }
  })
}

void main()
