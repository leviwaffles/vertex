// The overlay layer: everything that floats above web pages.
import { vx } from '../common/vx'
import { applyTheme, bootTheme, type ThemeState } from '../common/theme'
import { h, clear, debounce, bytes } from '../common/dom'
import { icons } from '../common/icons'
import { faviconEl } from '../common/favicon'
import type { MenuItem, OverlayRequest, PaletteItem, Rect } from '@shared/ipc'
import type { BookmarkNode, DownloadItemState, Suggestion } from '@shared/types'
import type { ResolvedTheme } from '@shared/theme'

const root = document.getElementById('root')!
let st: ThemeState
let theme: ResolvedTheme
let current: OverlayRequest | null = null
let keyHandler: ((e: KeyboardEvent) => void) | null = null
let zoomCal = 1

const BOUNDED = new Set(['suggestions', 'preview', 'permission'])
const scale = () => st.settings.appearance.uiScale

function calibrate(): void {
  const probe = h('div', { style: 'position:fixed;left:0;top:0;width:100px;height:100px;visibility:hidden' })
  document.body.appendChild(probe)
  const w = probe.getBoundingClientRect().width
  probe.remove()
  zoomCal = Math.abs(w - 100 * scale()) < 1 ? 1 : scale()
}

const close = () => vx.invoke('overlay.close')

/** Position a popup at an anchor (DIP coords), flipping/clamping to stay on screen. */
function place(pop: HTMLElement, a: Rect | undefined, mode: 'below' | 'point' = 'below'): void {
  const z = scale()
  const vw = window.innerWidth / (zoomCal === 1 ? z : 1)
  const vh = window.innerHeight / (zoomCal === 1 ? z : 1)
  const ax = (a?.x ?? 0) / z, ay = (a?.y ?? 0) / z, aw = (a?.width ?? 0) / z, ah = (a?.height ?? 0) / z
  requestAnimationFrame(() => {
    const pw = pop.offsetWidth, ph = pop.offsetHeight
    let x = mode === 'point' ? ax : ax + aw - pw
    if (mode === 'below' && aw < 60) x = ax
    if (mode === 'below' && x < 8) x = ax
    let y = mode === 'point' ? ay : ay + ah + 4
    if (x + pw > vw - 8) x = vw - pw - 8
    if (y + ph > vh - 8) y = mode === 'point' ? Math.max(8, ay - ph) : Math.max(8, ay - ph - 4)
    pop.style.left = `${Math.max(8, x)}px`
    pop.style.top = `${Math.max(8, y)}px`
  })
}

function reportSize(pop: HTMLElement): void {
  requestAnimationFrame(() => {
    const r = pop.getBoundingClientRect()
    void vx.invoke('overlay.size', r.width * zoomCal, r.height * zoomCal)
  })
}

function backdrop(scrim = false): HTMLElement {
  const b = h(`div.backdrop${scrim ? '.scrim' : ''}`)
  b.addEventListener('mousedown', () => {
    if (current?.id) void vx.invoke('overlay.resolve', current.id, null)
    else void close()
  })
  b.addEventListener('contextmenu', (e) => {
    e.preventDefault()
    void close()
  })
  return b
}

// ---------- menus ----------
function menu(req: OverlayRequest): void {
  const p = req.payload as { menu: string; items: MenuItem[]; context?: unknown }
  const items = p.items
  const pop = h('div.pop.menu', { role: 'menu' })
  let sel = -1
  const rows: HTMLElement[] = []
  const pick = (it: MenuItem) => {
    if (it.disabled || it.separator) return
    void vx.invoke('menu.pick', p.menu, it.id, p.context)
  }
  items.forEach((it) => {
    if (it.separator) {
      pop.append(h('div.sep'))
      return
    }
    const row = h(`div.item${it.disabled ? '.disabled' : ''}${it.danger ? '.danger' : ''}`, { role: 'menuitem' })
    row.append(h('span.check', { html: it.checked ? icons.check : '' }), h('span.label', it.label))
    if (it.shortcut) row.append(h('span.sc', it.shortcut))
    row.addEventListener('mouseenter', () => setSel(rows.indexOf(row)))
    row.addEventListener('click', () => pick(it))
    rows.push(row)
    ;(row as HTMLElement & { _item: MenuItem })._item = it
    pop.append(row)
  })
  const setSel = (i: number) => {
    sel = i
    rows.forEach((r, k) => r.classList.toggle('sel', k === i))
  }
  keyHandler = (e) => {
    const enabled = rows.map((r, i) => (r.classList.contains('disabled') ? -1 : i)).filter((i) => i >= 0)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const pos = enabled.indexOf(sel)
      const next = e.key === 'ArrowDown' ? enabled[(pos + 1) % enabled.length] : enabled[(pos - 1 + enabled.length) % enabled.length]
      setSel(next ?? enabled[0])
    } else if (e.key === 'Enter' && sel >= 0) pick((rows[sel] as HTMLElement & { _item: MenuItem })._item)
  }
  root.append(backdrop(), pop)
  place(pop, req.anchor, req.anchor && req.anchor.width === 0 ? 'point' : 'below')
}

// ---------- address bar suggestions (bounded) ----------
function suggestionsView(req: OverlayRequest): void {
  const p = req.payload as { items: Suggestion[]; selected: number }
  const pop = h('div.pop.sugg', { role: 'listbox' })
  p.items.forEach((s, i) => {
    const icon = s.kind === 'search' ? icons.search : s.kind === 'bookmark' ? icons.star : s.kind === 'tab' ? icons.layers : s.kind === 'history' ? icons.clock : icons.globe
    const row = h(`div.row${i === p.selected ? '.sel' : ''}`, { role: 'option' }, h('span', { html: icon }), h('span.t', s.title))
    if (s.kind !== 'search') row.append(h('span.u', s.kind === 'url' ? '' : '— ' + s.url.replace(/^https?:\/\/(www\.)?/, '')))
    else row.append(h('span.u', ''))
    if (s.kind === 'tab') row.append(h('span.kind', 'Switch to tab'))
    row.addEventListener('mousedown', (e) => {
      e.preventDefault()
      void vx.invoke('menu.pick', 'suggestions', s.kind === 'tab' && s.tabId ? `tab:${s.tabId}` : `url:${s.url}`)
    })
    pop.append(row)
  })
  root.append(pop)
  reportSize(pop)
}

// ---------- command palette ----------
function palette(req: OverlayRequest): void {
  const pop = h('div.pop.palette', { role: 'dialog', 'aria-label': 'Command palette' })
  const input = h('input', { placeholder: 'Search tabs, bookmarks, history, settings, themes, actions…', spellcheck: 'false' }) as HTMLInputElement
  const list = h('div.list', { role: 'listbox' })
  pop.append(h('div.head', h('span', { html: icons.search }), input), list, h('div.foot', h('span', '↑↓ navigate'), h('span', '↵ run'), h('span', 'esc close')))
  let items: PaletteItem[] = []
  let sel = 0
  const render = () => {
    clear(list)
    if (!items.length) {
      list.append(h('div.empty', 'Nothing found'))
      return
    }
    let lastGroup = ''
    items.forEach((it, i) => {
      if (it.group !== lastGroup) {
        lastGroup = it.group
        list.append(h('div.group', it.group))
      }
      const row = h(`div.row${i === sel ? '.sel' : ''}`, { role: 'option' })
      if (it.icon?.startsWith('palette:')) {
        row.append(h('span.sw', ...it.icon.slice(8).split(',').map((c) => h('i', { style: `background:${c}` }))))
      } else if (it.run.type === 'url' || it.run.type === 'tab') {
        row.append(faviconEl(it.run.type === 'url' ? it.run.url : (it.subtitle ?? ''), it.icon, st.settings, theme.accents.roles.siteIcons))
      } else {
        const ic = it.group === 'Settings' ? icons.settings : it.group === 'Themes' ? icons.palette : it.group === 'Workspaces' ? icons.layers : icons.chevronRight
        row.append(h('span', { html: ic, style: 'width:16px;height:16px;color:var(--text-2);display:grid' }))
      }
      row.append(h('span.t', it.title))
      if (it.subtitle) row.append(h('span.s', it.subtitle))
      row.addEventListener('mousemove', () => {
        if (sel !== i) {
          sel = i
          render()
        }
      })
      row.addEventListener('click', () => vx.invoke('palette.run', it))
      list.append(row)
    })
    list.querySelector('.row.sel')?.scrollIntoView({ block: 'nearest' })
  }
  const query = debounce(async () => {
    items = await vx.invoke('palette.query', input.value)
    sel = 0
    render()
  }, 30)
  input.addEventListener('input', query)
  keyHandler = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || (e.key === 'Tab' && !e.ctrlKey)) {
      e.preventDefault()
      const d = e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey) ? -1 : 1
      sel = (sel + d + items.length) % Math.max(1, items.length)
      render()
    } else if (e.key === 'Enter' && items[sel]) {
      e.preventDefault()
      void vx.invoke('palette.run', items[sel])
    }
  }
  root.append(backdrop(true), pop)
  input.value = ((req.payload as { query?: string })?.query ?? '') as string
  input.focus()
  void query()
}

// ---------- permission prompt (bounded) ----------
function permission(req: OverlayRequest): void {
  const p = req.payload as { host: string; label: string }
  const remember = h('input.check', { type: 'checkbox', checked: true }) as HTMLInputElement
  const answer = (allow: boolean) => vx.invoke('overlay.resolve', req.id!, { allow, remember: remember.checked })
  const pop = h(
    'div.pop.cardpop',
    { role: 'alertdialog' },
    h('h3', h('span.host', p.host), ' wants to'),
    h('p', p.label),
    h('label.row', remember, h('span', { style: 'font-size:12px' }, 'Remember for this site')),
    h('div.row.end', h('button.btn', { onclick: () => answer(false) }, 'Block'), h('button.btn.primary', { onclick: () => answer(true) }, 'Allow'))
  )
  root.append(pop)
  reportSize(pop)
}

// ---------- confirm / prompt (modal) ----------
function confirmView(req: OverlayRequest): void {
  const p = req.payload as { title: string; message?: string; confirm?: string; cancel?: string; input?: string }
  const input = p.input !== undefined ? (h('input.input', { value: p.input }) as HTMLInputElement) : null
  const ok = () => vx.invoke('overlay.resolve', req.id!, input ? input.value : true)
  const pop = h(
    'div.pop.cardpop.centered',
    { role: 'dialog' },
    h('h3', p.title),
    p.message ? h('p', p.message) : null,
    input,
    h('div.row.end', h('button.btn', { onclick: () => vx.invoke('overlay.resolve', req.id!, false) }, p.cancel ?? 'Cancel'), h('button.btn.primary', { onclick: ok }, p.confirm ?? 'OK'))
  )
  keyHandler = (e) => {
    if (e.key === 'Enter') ok()
  }
  root.append(backdrop(true), pop)
  setTimeout(() => (input ? (input.focus(), input.select()) : (pop.querySelector('.btn.primary') as HTMLElement)?.focus()), 30)
}

// ---------- download approval (modal) ----------
interface DownloadInfo {
  filename: string
  url: string
  host: string
  page?: string
  mime: string
  totalBytes: number
  secure: boolean
  executable: boolean
  disguised: boolean
  isPrivate: boolean
  saveAs: boolean
}

function downloadView(req: OverlayRequest): void {
  const d = req.payload as DownloadInfo
  const answer = (v: 'save' | 'saveAs' | null) => vx.invoke('overlay.resolve', req.id!, v)
  const ext = d.filename.includes('.') ? d.filename.split('.').pop()!.toUpperCase() : 'none'
  const fact = (label: string, value: string | HTMLElement, title?: string) => h('div.fact', h('span.k', label), h('span.v', { title: title ?? '' }, value))
  const warnings: HTMLElement[] = []
  const warn = (text: string) => warnings.push(h('div.dl-warn', h('span', { html: icons.warn }), h('span', text)))
  if (d.disguised) warn('The name hides its real type: it looks like a document but is a program.')
  if (d.executable) warn(`This type of file can run programs on your computer. Only keep it if you trust ${d.host}.`)
  if (!d.secure) warn('Downloaded over an unencrypted connection, so it could have been changed on the way.')
  const primary = d.saveAs ? 'saveAs' : 'save'
  const pop = h(
    'div.pop.cardpop.centered.dl-approve',
    { role: 'alertdialog', 'aria-label': 'Approve download' },
    h('div.dl-head', h('span.dl-icon', { html: d.executable ? icons.warn : icons.file }), h('div.dl-title', h('h3', { title: d.filename }, d.filename), h('p', d.totalBytes > 0 ? bytes(d.totalBytes) : 'Unknown size'))),
    h(
      'div.facts',
      fact('From', h('span', h('span', { html: d.secure ? icons.lock : icons.warn, class: 'mini' + (d.secure ? '' : ' bad') }), d.host), d.url),
      d.page ? fact('Started by', d.page) : null,
      fact('Type', `${ext} · ${d.mime}`),
      fact('Address', d.url, d.url),
      d.isPrivate ? fact('Window', 'Private: it won’t appear in your download list') : null
    ),
    ...warnings,
    h(
      'div.row.end',
      h('button.btn', { onclick: () => answer(null) }, 'Cancel'),
      primary === 'save' ? h('button.btn', { onclick: () => answer('saveAs') }, 'Save as…') : h('button.btn', { onclick: () => answer('save') }, 'Save to Downloads'),
      h('button.btn.primary' + (d.executable ? '.danger-outline' : ''), { onclick: () => answer(primary) }, primary === 'save' ? 'Save' : 'Save as…')
    )
  )
  // Enter only confirms ordinary files; risky ones need a deliberate click.
  keyHandler = (e) => {
    if (e.key === 'Enter' && !d.executable) void answer(primary)
  }
  root.append(backdrop(true), pop)
  setTimeout(() => (pop.querySelector(d.executable ? '.btn' : '.btn.primary') as HTMLElement)?.focus(), 30)
}

// ---------- site info ----------
async function siteInfo(req: OverlayRequest): Promise<void> {
  const p = req.payload as { url: string; host: string; secure: string; blocked: number; zoom: number }
  const settings = await vx.invoke('settings.get')
  const site = settings.sites[p.host] ?? {}
  const pop = h('div.pop.cardpop', { role: 'dialog' })
  const secText = p.secure === 'secure' ? 'Connection is secure' : p.secure === 'insecure' ? 'Your connection to this site is not secure' : p.secure === 'file' ? 'This is a file on your computer' : 'This is a Vertex page'
  pop.append(h('h3', p.host || 'Vertex'), h('p', secText))
  if (p.host && /^https?:/.test(p.url)) {
    const adOn = settings.privacy.adblock && site.adblock !== false
    const toggle = (checked: boolean, onchange: (v: boolean) => void) => {
      const i = h('input', { type: 'checkbox', checked }) as HTMLInputElement
      i.addEventListener('change', () => onchange(i.checked))
      return h('span.toggle', i, h('span'))
    }
    pop.append(
      h('div.stat', h('b', String(p.blocked)), h('span.muted', 'ads and trackers blocked on this page')),
      h('label.line', h('span', 'Block ads and trackers here'), toggle(adOn, () => vx.invoke('menu.pick', 'site', 'site.adblockToggle'))),
      h('label.line', h('span', 'Force dark mode'), toggle(!!site.forceDark, (v) => vx.invoke('site.set', p.host, { ...site, forceDark: v || undefined }))),
      h(
        'div.line',
        { style: 'display:flex;justify-content:space-between;align-items:center;font-size:12.5px' },
        h('span', 'Zoom'),
        h(
          'span.zoom',
          h('button.icon-btn', { html: icons.minimize, title: 'Zoom out', onclick: () => vx.invoke('action.run', 'page.zoomOut').then(() => close()) }),
          h('span', `${Math.round(p.zoom * 100)}%`),
          h('button.icon-btn', { html: icons.plus, title: 'Zoom in', onclick: () => vx.invoke('action.run', 'page.zoomIn').then(() => close()) })
        )
      )
    )
    const perms = Object.entries(site.permissions ?? {})
    if (perms.length) {
      pop.append(h('div', { style: 'font-size:12px;color:var(--text-2)' }, 'Permissions: ' + perms.map(([k, v]) => `${k} ${v}`).join(', ')))
      pop.append(h('button.btn.small', { onclick: () => vx.invoke('site.set', p.host, { ...site, permissions: undefined }).then(() => close()) }, 'Reset permissions'))
    }
    pop.append(h('div.row.end', h('button.btn.small.ghost', { onclick: () => vx.invoke('menu.pick', 'site', 'site.settings') }, 'Site settings…')))
  }
  root.append(backdrop(), pop)
  place(pop, req.anchor)
}

// ---------- tab preview (bounded) ----------
function preview(req: OverlayRequest): void {
  const p = req.payload as { image: string | null; title: string; url: string }
  const pop = h('div.pop.preview')
  if (p.image) pop.append(h('img', { src: p.image, alt: '' }))
  pop.append(h('div.meta', h('div', p.title), h('div.u', p.url)))
  root.append(pop)
  reportSize(pop)
}

// ---------- downloads ----------
async function downloadsView(req: OverlayRequest): Promise<void> {
  const pop = h('div.pop.dl')
  const render = (list: DownloadItemState[]) => {
    clear(pop)
    if (!list.length) pop.append(h('div.empty', 'No downloads yet'))
    for (const d of list.slice(0, 6)) {
      const pct = d.totalBytes ? Math.round((d.receivedBytes / d.totalBytes) * 100) : 0
      const sub =
        d.state === 'progressing' ? `${bytes(d.receivedBytes)}${d.totalBytes ? ' of ' + bytes(d.totalBytes) : ''}` : d.state === 'paused' ? 'Paused' : d.state === 'completed' ? bytes(d.totalBytes || d.receivedBytes) : d.state === 'cancelled' ? 'Cancelled' : 'Failed'
      const actions = h('div', { style: 'display:flex;gap:2px' })
      const act = (icon: string, title: string, op: 'pause' | 'resume' | 'cancel' | 'open' | 'show') =>
        actions.append(h('button.icon-btn', { html: icon, title, onclick: (e: MouseEvent) => (e.stopPropagation(), vx.invoke('downloads.act', d.id, op)) }))
      if (d.state === 'progressing') {
        act(icons.minimize, 'Pause', 'pause')
        act(icons.close, 'Cancel', 'cancel')
      } else if (d.state === 'paused') {
        act(icons.reload, 'Resume', 'resume')
        act(icons.close, 'Cancel', 'cancel')
      } else if (d.state === 'completed') act(icons.folder, 'Show in folder', 'show')
      const item = h('div.item', { onclick: () => d.state === 'completed' && vx.invoke('downloads.act', d.id, 'open') }, h('div.info', h('div.name', d.filename), h('div.sub', sub), d.state === 'progressing' || d.state === 'paused' ? h('div.bar', h('i', { style: `width:${pct}%` })) : null), actions)
      pop.append(item)
    }
    pop.append(h('div.foot', h('button.btn.small.ghost', { onclick: () => vx.invoke('action.run', 'open.downloads').then(() => close()) }, 'See all downloads'), h('button.btn.small.ghost', { onclick: () => vx.invoke('downloads.act', '', 'clear') }, 'Clear finished')))
  }
  render(await vx.invoke('downloads.list'))
  const off = vx.on('downloads', (l) => current?.kind === 'downloads' && render(l))
  cleanup = off
  root.append(backdrop(), pop)
  place(pop, req.anchor)
}

// ---------- bookmark editor ----------
async function bookmarkView(req: OverlayRequest): Promise<void> {
  const p = req.payload as { id: string; title: string; url: string; isNew: boolean }
  const tree = await vx.invoke('bookmarks.tree')
  const folders: { id: string; title: string }[] = []
  const walk = (n: BookmarkNode, depth: number) => {
    if (n.type !== 'folder') return
    if (n.id !== 'root') folders.push({ id: n.id, title: '  '.repeat(Math.max(0, depth - 1)) + n.title })
    n.children?.forEach((c) => walk(c, depth + 1))
  }
  walk(tree, 0)
  const name = h('input.input', { value: p.title }) as HTMLInputElement
  const folder = h('select.input', ...folders.map((f) => h('option', { value: f.id }, f.title))) as HTMLSelectElement
  const parentOf = (n: BookmarkNode, id: string): string | null => {
    for (const c of n.children ?? []) {
      if (c.id === id) return n.id
      const r = parentOf(c, id)
      if (r) return r
    }
    return null
  }
  folder.value = parentOf(tree, p.id) ?? 'bar'
  const done = async () => {
    await vx.invoke('bookmarks.update', p.id, { title: name.value })
    if (folder.value !== parentOf(tree, p.id)) await vx.invoke('bookmarks.move', p.id, folder.value, 9999)
    void close()
  }
  const pop = h(
    'div.pop.cardpop',
    h('h3', p.isNew ? 'Bookmark added' : 'Edit bookmark'),
    h('label', { style: 'display:grid;gap:4px;font-size:12px' }, 'Name', name),
    h('label', { style: 'display:grid;gap:4px;font-size:12px' }, 'Folder', folder),
    h('div.row.end', h('button.btn.danger', { onclick: () => vx.invoke('bookmarks.remove', p.id).then(() => close()) }, 'Remove'), h('button.btn.primary', { onclick: done }, 'Done'))
  )
  keyHandler = (e) => {
    if (e.key === 'Enter') void done()
  }
  root.append(backdrop(), pop)
  const r = req.anchor ?? { x: window.innerWidth * scale() - 380, y: 80, width: 0, height: 0 }
  place(pop, r)
  setTimeout(() => name.select(), 30)
}

// ---------- dispatcher ----------
let cleanup: (() => void) | null = null

async function show(req: OverlayRequest): Promise<void> {
  cleanup?.()
  cleanup = null
  keyHandler = null
  clear(root)
  const p = req.payload as { close?: boolean } | undefined
  if (p?.close) {
    current = null
    return
  }
  current = req
  document.body.classList.toggle('bounded', BOUNDED.has(req.kind))
  // Follow the window's workspace palette.
  const ctx = await vx.invoke('page.context').catch(() => null)
  if (ctx && ctx.workspaceId !== st.workspaceId) {
    st.workspaceId = ctx.workspaceId
    theme = applyTheme(st)
  }
  switch (req.kind) {
    case 'menu':
    case 'tabmenu':
    case 'workspaces':
      return menu(req)
    case 'suggestions':
      return suggestionsView(req)
    case 'palette':
      return palette(req)
    case 'permission':
      return permission(req)
    case 'confirm':
    case 'restore':
      return confirmView(req)
    case 'download':
      return downloadView(req)
    case 'siteinfo':
      return siteInfo(req)
    case 'preview':
      return preview(req)
    case 'downloads':
      return downloadsView(req)
    case 'bookmark':
      return bookmarkView(req)
  }
}

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    e.preventDefault()
    if (current?.id) void vx.invoke('overlay.resolve', current.id, null)
    else void close()
    return
  }
  keyHandler?.(e)
})

async function main(): Promise<void> {
  st = await bootTheme(
    (s, t) => {
      st = s
      theme = t
      calibrate()
    },
    { workspace: true }
  )
  theme = applyTheme(st)
  calibrate()
  vx.on('overlay', (req) => void show(req))
  await vx.invoke('overlay.ready')
}

void main()
