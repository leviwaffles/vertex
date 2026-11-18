// Search: Vertex's search engine (or this widget's), with a one-click engine switcher, suggestions from
// your history, bookmarks and open tabs (and, if you turn it on, from the engine), and shortcuts like
// "yt cats". Engine suggestions go through the widget network service and are off by default.
import { h } from '../common/dom'
import { icons } from '../common/icons'
import { faviconEl } from '../common/favicon'
import { SEARCH_ENGINES } from '@shared/defaults'
import { resolveInput } from '@shared/url'
import type { Settings, Suggestion } from '@shared/types'
import type { WidgetContext, WidgetHandle } from './api'
import { CH_SETTINGS } from './channels'
import './styles/browser.css'

type Engine = 'default' | 'google' | 'duckduckgo' | 'bing' | 'brave'
type S = { engine: Engine; placeholder: string; switcher: boolean; suggest: boolean; remote: boolean; keywords: boolean; custom: { key: string; url: string }[] }

/** Built-in shortcuts: "yt cats" searches YouTube for cats. */
export const KEYWORDS: Record<string, { name: string; url: string }> = {
  yt: { name: 'YouTube', url: 'https://www.youtube.com/results?search_query=%s' },
  w: { name: 'Wikipedia', url: 'https://en.wikipedia.org/w/index.php?search=%s' },
  gh: { name: 'GitHub', url: 'https://github.com/search?q=%s' },
  m: { name: 'Maps', url: 'https://www.google.com/maps/search/%s' },
  a: { name: 'Amazon', url: 'https://www.amazon.com/s?k=%s' },
  r: { name: 'Reddit', url: 'https://www.reddit.com/search/?q=%s' },
  d: { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=%s' },
  g: { name: 'Google', url: 'https://www.google.com/search?q=%s' },
  img: { name: 'Images', url: 'https://www.google.com/search?tbm=isch&q=%s' },
  so: { name: 'Stack Overflow', url: 'https://stackoverflow.com/search?q=%s' }
}

/** "yt cats" → the YouTube search URL, if the first word is a shortcut. */
export function keywordTarget(text: string, custom: S['custom']): { name: string; url: string } | null {
  const m = /^(\S+)\s+(.+)$/.exec(text.trim())
  if (!m) return null
  const key = m[1].toLowerCase()
  const mine = custom.find((c) => c.key.trim().toLowerCase() === key && /^https?:\/\/.+%s/.test(c.url))
  const def = mine ? { name: mine.key, url: mine.url } : KEYWORDS[key]
  if (!def) return null
  return { name: def.name, url: def.url.replace('%s', encodeURIComponent(m[2].trim())) }
}

/** App settings with this widget's engine swapped in (so typed URLs and vertex:// still work the same). */
function withEngine(app: Settings, engine: Engine): Settings {
  return engine === 'default' ? app : { ...app, search: { ...app.search, engine } }
}

type Row = { kind: Suggestion['kind'] | 'remote' | 'keyword'; title: string; url: string; sub?: string }

export function mount(ctx: WidgetContext): WidgetHandle {
  const input = h('input', { type: 'text', spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Search or type a URL', role: 'combobox', 'aria-expanded': 'false', 'aria-autocomplete': 'list' }) as HTMLInputElement
  const engineBtn = h('button.engine', { type: 'button', 'aria-haspopup': 'menu' }) as HTMLButtonElement
  const form = h('form.search', { role: 'search' }, h('span.ic', { html: icons.search }), input, engineBtn)
  const drop = h('div.sdrop', { role: 'listbox', hidden: true })
  const wrap = h('div.swrap', form, drop)
  ctx.el.append(wrap)
  /** Engine picked with the switcher, for this page only. */
  let once: Engine | null = null
  let rows: Row[] = []
  let sel = -1
  let seq = 0

  const s = () => ctx.settings as S
  const engine = (): Engine => once ?? s().engine
  const app = () => withEngine(ctx.appSettings(), engine())
  const engineName = () => {
    const a = app()
    return a.search.engine === 'custom' ? 'Custom' : (SEARCH_ENGINES[a.search.engine]?.name ?? 'Google')
  }

  const draw = () => {
    input.placeholder = s().placeholder || 'Search the web or type a URL'
    engineBtn.textContent = engineName()
    engineBtn.disabled = !s().switcher
    engineBtn.title = s().switcher ? 'Search somewhere else' : ''
  }

  const go = (url: string, newTab = false) => {
    close()
    ctx.open(url, newTab)
  }
  const submit = (newTab = false) => {
    const v = input.value.trim()
    if (!v) return
    if (sel >= 0 && rows[sel]) return go(rows[sel].url, newTab)
    const kw = s().keywords ? keywordTarget(v, s().custom) : null
    go(kw ? kw.url : resolveInput(v, app()), newTab)
  }

  const close = () => {
    drop.hidden = true
    input.setAttribute('aria-expanded', 'false')
    rows = []
    sel = -1
  }

  const render = () => {
    if (!rows.length) return close()
    drop.replaceChildren(
      ...rows.map((r, i) =>
        h(
          `div.sopt${i === sel ? '.on' : ''}`,
          {
            role: 'option',
            'aria-selected': String(i === sel),
            onmousedown: (e: MouseEvent) => {
              e.preventDefault()
              go(r.url, e.button === 1 || e.ctrlKey)
            }
          },
          r.kind === 'remote' || r.kind === 'keyword'
            ? h('span.oi', { html: r.kind === 'keyword' ? icons.forward : icons.search })
            : h('span.oi', faviconEl(r.url, undefined, ctx.appSettings(), ctx.theme().accents.roles.siteIcons, 14)),
          h('span.t', r.title),
          r.sub ? h('span.s', r.sub) : null
        )
      )
    )
    drop.hidden = false
    input.setAttribute('aria-expanded', 'true')
  }

  const update = async () => {
    const text = input.value.trim()
    const my = ++seq
    sel = -1
    if (!text) return close()
    const out: Row[] = []
    const kw = s().keywords ? keywordTarget(text, s().custom) : null
    if (kw) out.push({ kind: 'keyword', title: `${kw.name}: ${text.replace(/^\S+\s+/, '')}`, url: kw.url, sub: 'Shortcut' })
    rows = out
    render()
    if (ctx.preview) return
    const local = s().suggest ? ctx.sys<Suggestion[]>('suggest', text).catch(() => [] as Suggestion[]) : Promise.resolve([] as Suggestion[])
    const remote = s().remote && !kw ? remoteSuggest(text) : Promise.resolve([] as string[])
    const [l, r] = await Promise.all([local, remote])
    if (my !== seq) return
    const kinds = { history: 'History', bookmark: 'Bookmark', tab: 'Open tab', url: '', search: '' }
    for (const x of l) out.push({ kind: x.kind, title: x.title || x.url, url: x.url, sub: kinds[x.kind] })
    for (const q of r.slice(0, 5)) out.push({ kind: 'remote', title: q, url: resolveInput(q, app()) })
    rows = out.slice(0, 9)
    render()
  }

  const remoteSuggest = async (text: string): Promise<string[]> => {
    const a = app()
    const def = SEARCH_ENGINES[a.search.engine]
    if (!def?.suggest) return []
    try {
      const r = await ctx.fetch(def.suggest.replace('%s', encodeURIComponent(text)), { ttl: 60_000, timeout: 4000, maxBytes: 100_000 })
      const j = r.json<unknown>()
      const list = Array.isArray(j) && Array.isArray(j[1]) ? j[1] : Array.isArray(j) ? j.map((x) => (x as { phrase?: string })?.phrase) : []
      return list.filter((x): x is string => typeof x === 'string').slice(0, 6)
    } catch {
      return []
    }
  }

  let typing: ReturnType<typeof setTimeout> | null = null
  input.addEventListener('input', () => {
    if (typing) clearTimeout(typing)
    typing = setTimeout(() => void update(), 90)
  })
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!rows.length) return
      e.preventDefault()
      sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + rows.length + 1) % (rows.length + 1)
      if (sel === rows.length) sel = -1
      render()
    } else if (e.key === 'Escape') {
      if (!drop.hidden) {
        e.preventDefault()
        close()
      }
    } else if (e.key === 'Enter' && (e.altKey || e.ctrlKey)) {
      e.preventDefault()
      submit(true)
    }
  })
  input.addEventListener('blur', () => setTimeout(close, 120))
  form.addEventListener('submit', (e) => {
    e.preventDefault()
    submit()
  })

  // Engine switcher: a small menu right under the button.
  engineBtn.addEventListener('click', (e) => {
    e.preventDefault()
    if (!s().switcher) return
    const menu = h('div.smenu', { role: 'menu' })
    const pick = (en: Engine) => {
      once = en === s().engine ? null : en
      menu.remove()
      draw()
      input.focus()
    }
    const opts: { v: Engine; n: string }[] = [{ v: 'default', n: 'My default' }, ...Object.entries(SEARCH_ENGINES).map(([v, d]) => ({ v: v as Engine, n: d.name }))]
    for (const o of opts) menu.append(h(`button${engine() === o.v ? '.on' : ''}`, { type: 'button', role: 'menuitemradio', 'aria-checked': String(engine() === o.v), onclick: () => pick(o.v) }, o.n))
    wrap.append(menu)
    const away = (ev: Event) => {
      if (!menu.contains(ev.target as Node) && ev.target !== engineBtn) {
        menu.remove()
        removeEventListener('pointerdown', away, true)
      }
    }
    setTimeout(() => addEventListener('pointerdown', away, true))
  })

  draw()
  ctx.bus.on(CH_SETTINGS, draw)
  return { update: draw }
}
