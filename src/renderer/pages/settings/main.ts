// Settings: searchable, sectioned, with a live preview. Every change applies instantly.
import { vx } from '../../common/vx'
import { bootTheme, type ThemeState } from '../../common/theme'
import { h, clear } from '../../common/dom'
import { icons } from '../../common/icons'
import { fuzzyScore } from '@shared/fuzzy'
import { logoSvg } from '@shared/logo'
import { SECTIONS, SETTINGS_INDEX, type SectionId } from '@shared/settings-index'
import type { ResolvedTheme } from '@shared/theme'
import type { SystemInfo } from '@shared/ipc'
import { ctx, confirmDlg, toast } from './controls'
import { LivePreview } from './preview'
import * as S from './sections'
import { bible } from './bible'

const app = document.getElementById('app')!
const PREVIEW_SECTIONS = new Set<SectionId>(['appearance', 'accents', 'background', 'layout'])

let st: ThemeState
let theme: ResolvedTheme
let info: SystemInfo
let section: SectionId = 'appearance'
let focusKey: string | null = null
let query = ''
const preview = new LivePreview()

const nav = h('nav.side', { 'aria-label': 'Settings sections' })
const searchInput = h('input.input', { type: 'search', placeholder: 'Search settings', 'aria-label': 'Search settings' }) as HTMLInputElement
const results = h('div.results')
const body = h('div.body')
const previewCol = h('aside.preview-col', preview.el)
const logo = h('span.logo')

app.append(
  h(
    'div.shell',
    h('div.side-col', h('div.brand', logo, h('h1', 'Settings')), h('div.search-box', h('span', { html: icons.search }), searchInput), nav),
    h('main.main-col', results, body),
    previewCol
  )
)

function readHash(): void {
  const [sec, key] = decodeURIComponent(location.hash.slice(1)).split('/')
  if (sec && SECTIONS.some((s) => s.id === sec)) {
    section = sec as SectionId
    focusKey = key || null
  }
}

const NAV_ICONS: Partial<Record<SectionId, string>> = {
  appearance: icons.sun,
  accents: icons.palette,
  background: icons.image,
  layout: icons.grid,
  workspaces: icons.layers,
  newtab: icons.plus,
  bible: icons.book,
  privacy: icons.shield,
  passwords: icons.key,
  ai: icons.sparkle,
  extensions: icons.puzzle,
  search: icons.search,
  shortcuts: icons.menu,
  advanced: icons.settings,
  about: icons.info
}

function renderNav(): void {
  clear(nav)
  for (const s of SECTIONS) {
    nav.append(
      h(`button.nav-item${s.id === section && !query ? '.on' : ''}`, {
        onclick: () => {
          query = ''
          searchInput.value = ''
          go(s.id)
        }
      }, h('span.nav-ic', { html: NAV_ICONS[s.id] ?? icons.settings }), h('span', s.label))
    )
  }
}

function go(sec: SectionId, key?: string): void {
  section = sec
  focusKey = key ?? null
  history.replaceState(null, '', `#${sec}${key ? '/' + key : ''}`)
  render()
  window.scrollTo({ top: 0 })
  // Fade the new section in (only on section changes, not on every settings re-render).
  body.classList.remove('sec-enter')
  void body.offsetWidth
  body.classList.add('sec-enter')
}

function build(): HTMLElement {
  switch (section) {
    case 'appearance':
      return S.appearance()
    case 'accents':
      return S.accents()
    case 'background':
      return S.background()
    case 'layout':
      return S.layout()
    case 'workspaces':
      return S.workspaces()
    case 'newtab':
      return S.newtab()
    case 'bible':
      return bible()
    case 'privacy':
      return S.privacy()
    case 'passwords':
      return S.passwords()
    case 'ai':
      return S.ai()
    case 'extensions':
      return S.extensions()
    case 'search':
      return S.search()
    case 'shortcuts':
      return S.shortcuts()
    case 'advanced':
      return S.advanced(info)
    case 'about':
      return S.about(info)
  }
}

function renderResults(): void {
  clear(results)
  if (!query) return
  const hits = SETTINGS_INDEX.map((r) => ({ r, score: fuzzyScore(query, `${r.label} ${r.keywords ?? ''} ${r.section}`) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 12)
  results.append(
    h('h2', `Results for “${query}”`),
    hits.length
      ? h(
          'div.card.result-list',
          ...hits.map(({ r }) =>
            h('button.result', { onclick: () => {
              query = ''
              searchInput.value = ''
              go(r.section, r.key)
            } }, h('span', r.label), h('span.muted', SECTIONS.find((s) => s.id === r.section)?.label))
          )
        )
      : h('p.note', 'No settings match that search.')
  )
}

function render(): void {
  ctx.settings = st.settings
  logo.innerHTML = logoSvg(theme.accents.accents, { size: 26, dot: 'var(--text)' })
  renderNav()
  renderResults()
  const scrollY = window.scrollY
  clear(body)
  if (query) return
  const label = SECTIONS.find((s) => s.id === section)!.label
  const resetKeys = S.SECTION_RESET[section]
  body.append(
    h(
      'div.sec-head',
      h('h2', label),
      resetKeys
        ? h('button.btn.small.ghost', {
            onclick: async () => {
              if (!(await confirmDlg(`Reset ${label}?`, `${label} settings return to their defaults.`, 'Reset', true))) return
              for (const k of resetKeys) await vx.invoke('settings.reset', k as never)
              toast(`${label} reset`)
            }
          }, 'Reset this section')
        : null
    ),
    build()
  )
  previewCol.hidden = !PREVIEW_SECTIONS.has(section)
  if (!previewCol.hidden) preview.update(st.settings, theme)
  if (focusKey) {
    const el = body.querySelector(`[data-key="${CSS.escape(focusKey)}"]`)
    if (el) {
      el.scrollIntoView({ block: 'center' })
      el.classList.add('flash')
      setTimeout(() => el.classList.remove('flash'), 1600)
    }
    focusKey = null
  } else window.scrollTo({ top: scrollY })
}

searchInput.addEventListener('input', () => {
  query = searchInput.value.trim()
  render()
})

// Re-render on changes, but never while the user is typing in a text field (would steal focus).
let pending = false
function scheduleRender(): void {
  const a = document.activeElement as HTMLElement | null
  const typing = a && (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && !['range', 'checkbox', 'color', 'radio'].includes((a as HTMLInputElement).type)) || a.closest('.cm-editor'))
  const dragging = a && a.tagName === 'INPUT' && ((a as HTMLInputElement).type === 'range' || (a as HTMLInputElement).type === 'color')
  if (typing || dragging || document.querySelector('dialog[open]')) {
    pending = true
    if (!previewCol.hidden) preview.update(st.settings, theme)
    return
  }
  render()
}
document.addEventListener('focusout', () => {
  if (pending) {
    pending = false
    setTimeout(scheduleRender, 0)
  }
})
document.addEventListener('pointerup', () => {
  if (pending) setTimeout(scheduleRender, 0)
})

async function main(): Promise<void> {
  info = await vx.invoke('system.info')
  readHash()
  st = await bootTheme((s, t) => {
    st = s
    theme = t
    if (ctx.settings) scheduleRender()
  })
  const { applyTheme } = await import('../../common/theme')
  theme = applyTheme(st)
  ctx.settings = st.settings
  S.setRerender(render)
  window.addEventListener('hashchange', () => {
    readHash()
    render()
  })
  render()
}

void main()
