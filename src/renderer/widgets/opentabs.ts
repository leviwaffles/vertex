// Open tabs: every tab in every (non-private) window and workspace, searchable; click one to go to it.
// Asks for the tabs permission the first time.
import { h } from '../common/dom'
import { faviconEl } from '../common/favicon'
import { icons } from '../common/icons'
import { findPalette } from '@shared/theme'
import type { WidgetContext, WidgetHandle } from './api'
import { host } from './lib-ui'
import './styles/browser.css'

type S = { group: boolean }
interface TabRow {
  id: number
  title: string
  url: string
  favicon?: string
  workspaceId: string
  window: number
  active: boolean
  audible: boolean
  pinned: boolean
}

const SAMPLE: TabRow[] = [
  { id: 1, title: 'Inbox', url: 'https://mail.example.com', workspaceId: 'w1', window: 1, active: true, audible: false, pinned: true },
  { id: 2, title: 'Project board', url: 'https://github.com', workspaceId: 'w1', window: 1, active: false, audible: false, pinned: false },
  { id: 3, title: 'Lo-fi beats', url: 'https://www.youtube.com', workspaceId: 'w1', window: 1, active: false, audible: true, pinned: false }
]

export function mount(ctx: WidgetContext): WidgetHandle {
  const q = h('input.wk-input.grow', { type: 'search', placeholder: 'Search tabs', 'aria-label': 'Search open tabs', spellcheck: 'false' }) as HTMLInputElement
  const count = h('span.wk-sub')
  const list = h('div.wk-list', { role: 'list' })
  ctx.el.append(h('div.wtabs', h('div.wk-head', q, count), list))
  let tabs: TabRow[] = []

  const draw = () => {
    const s = ctx.settings as S
    const text = q.value.trim().toLowerCase()
    const shown = tabs.filter((t) => !text || t.title.toLowerCase().includes(text) || t.url.toLowerCase().includes(text))
    count.textContent = text ? `${shown.length} of ${tabs.length}` : `${tabs.length} tab${tabs.length === 1 ? '' : 's'}`
    const ws = ctx.appSettings().workspaces
    const app = ctx.appSettings()
    const color = ctx.theme().accents.roles.siteIcons
    const row = (t: TabRow) =>
      h(
        `button.wk-row${t.active ? '.cur' : ''}`,
        {
          type: 'button',
          role: 'listitem',
          title: t.url,
          onclick: () => {
            if (!ctx.preview) void ctx.sys('tabs.activate', t.id)
          }
        },
        faviconEl(t.url, t.favicon, app, color, 14),
        h('span.t', t.title || host(t.url)),
        t.audible ? h('span.s', { html: icons.volume, title: 'Playing sound' }) : null,
        t.pinned ? h('span.s', { html: icons.pin, title: 'Pinned' }) : null
      )
    if (!shown.length) {
      list.replaceChildren(h('div.wk-sub.pad', text ? 'No tabs match' : 'No other tabs open'))
      return
    }
    if (!s.group || ws.length < 2) {
      list.replaceChildren(...shown.map(row))
      return
    }
    const out: HTMLElement[] = []
    for (const w of ws) {
      const mine = shown.filter((t) => t.workspaceId === w.id)
      if (!mine.length) continue
      out.push(h('div.grp', h('i', { style: `background:${findPalette(app, w.paletteId).accents[0]}` }), w.name), ...mine.map(row))
    }
    list.replaceChildren(...out)
  }

  const load = async () => {
    if (ctx.preview) {
      tabs = SAMPLE
      return draw()
    }
    if (!(await ctx.permission('tabs'))) {
      ctx.state.empty('Open tabs needs to see your tabs', { label: 'Allow', run: () => void load() })
      return
    }
    ctx.state.ready()
    tabs = await ctx.sys<TabRow[]>('tabs.list')
    draw()
  }
  q.addEventListener('input', draw)
  q.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') (list.querySelector('button.wk-row') as HTMLButtonElement | null)?.click()
  })
  void load().catch(() => ctx.state.error('Couldn’t list your tabs', () => void load()))
  // Tabs change while you look at other pages; refresh when this page comes back, and every few seconds.
  ctx.every(5000, () => void load().catch(() => {}), { immediate: false })
  return { update: draw, show: () => void load().catch(() => {}) }
}
