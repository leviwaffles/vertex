// Jump back in: your most visited (last 30 days) or most recent pages, as thumbnail cards. Asks for the
// history permission the first time.
import { h } from '../common/dom'
import { faviconEl } from '../common/favicon'
import type { WidgetContext, WidgetHandle } from './api'
import { host } from './lib-ui'
import './styles/browser.css'

type S = { source: 'top' | 'recent'; count: number; thumbs: boolean }
interface Page {
  url: string
  title: string
  count?: number
  at: number
  thumb: string | null
}

const SAMPLE: Page[] = [
  { url: 'https://en.wikipedia.org/wiki/Vertex', title: 'Vertex — Wikipedia', at: 0, thumb: null },
  { url: 'https://github.com', title: 'GitHub', at: 0, thumb: null },
  { url: 'https://news.ycombinator.com', title: 'Hacker News', at: 0, thumb: null },
  { url: 'https://developer.mozilla.org', title: 'MDN Web Docs', at: 0, thumb: null }
]

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wjump')
  ctx.el.append(root)

  const draw = (pages: Page[]) => {
    const s = ctx.settings as S
    if (!pages.length) {
      root.replaceChildren()
      ctx.state.empty('Pages you visit will show up here')
      return
    }
    ctx.state.ready()
    const app = ctx.appSettings()
    const color = ctx.theme().accents.roles.siteIcons
    root.className = `wjump${s.thumbs ? ' thumbs' : ''}`
    root.replaceChildren(
      ...pages.slice(0, s.count).map((p) =>
        h(
          'a.card',
          { href: p.url, title: `${p.title}\n${p.url}` },
          s.thumbs ? h('span.shot', p.thumb ? h('img', { src: p.thumb, alt: '', loading: 'lazy' }) : h('span.ph', faviconEl(p.url, undefined, app, color, 22))) : null,
          h('span.meta', faviconEl(p.url, undefined, app, color, 14), h('span.t', p.title || host(p.url)), h('span.h', host(p.url)))
        )
      )
    )
  }

  const load = async () => {
    if (ctx.preview) return draw(SAMPLE)
    if (!(await ctx.permission('history'))) {
      root.replaceChildren()
      ctx.state.empty('Jump back in needs to read your history', { label: 'Allow', run: () => void load() })
      return
    }
    const s = ctx.settings as S
    const r = await ctx.sys<{ mostVisited: Page[]; recent: Page[] }>('history.top', Math.max(s.count, 8))
    draw(s.source === 'top' ? r.mostVisited : r.recent)
  }
  void load().catch((e) => ctx.state.error(e instanceof Error ? e.message : 'Couldn’t read your history', () => void load()))
  return { update: () => void load(), show: () => void load() }
}
