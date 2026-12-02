// Live preview: a miniature Vertex window that redraws instantly as settings change.
import { h } from '../../common/dom'
import { icons } from '../../common/icons'
import { BackgroundRenderer } from '../../common/background'
import { logoSvg } from '@shared/logo'
import { activeBackground, type ResolvedTheme } from '@shared/theme'
import type { Settings } from '@shared/types'
import { newTabSize } from './sections'

export class LivePreview {
  readonly el = h('div.preview-wrap', { 'aria-label': 'Live preview' })
  private canvas = h('canvas.pv-bg') as HTMLCanvasElement
  private renderer = new BackgroundRenderer(this.canvas)

  constructor() {
    this.renderer.virtualSize = newTabSize()
  }

  update(s: Settings, theme: ResolvedTheme, workspaceId?: string): void {
    const L = s.layout
    const vertical = L.tabPosition === 'left' || L.tabPosition === 'right'
    const tabs = ['Vertex', 'Docs', 'Music'].map((t, i) =>
      h(`div.pv-tab${i === 0 ? '.on' : ''}`, h('i.pv-fav', { style: i === 0 ? 'background:var(--a-siteIcons)' : '' }), h('span', t))
    )
    const toolbar = h(
      'div.pv-toolbar',
      h('span.pv-ib', { html: icons.back }),
      h('span.pv-ib', { html: icons.reload }),
      h('div.pv-addr', h('span', { html: icons.lock }), h('span', 'vertex://newtab'), h('div.pv-load')),
      h('span.pv-ib.pv-badge-wrap', { html: icons.shield }, h('b.pv-badge', '12'))
    )
    const titlebar = h(
      'div.pv-titlebar',
      h('span.pv-logo', { html: logoSvg(theme.accents.accents, { size: 12 }) }),
      !vertical && L.tabPosition !== 'hidden' ? h('div.pv-tabs', ...tabs) : null,
      L.addressBar === 'merged' ? toolbar : null,
      h('div', { style: 'flex:1' }),
      h('span.pv-caps', h('i'), h('i'), h('i'))
    )
    const page = h(
      'div.pv-page',
      this.canvas,
      h(
        'div.pv-widgets',
        h('div.pv-clock', '9:41'),
        h('div.pv-search', h('span', { html: icons.search }), 'Search'),
        h('div.pv-pins', h('i'), h('i'), h('i'), h('i'))
      ),
      h(
        'div.pv-card',
        h('div.pv-pal', h('div', 'Open settings'), h('div.on', 'Theme: Paper')),
        h('div.pv-row', h('button.btn.primary.small', 'Save'), h('label.toggle', h('input', { type: 'checkbox', checked: true, tabindex: '-1' }), h('span')), h('a', { href: '#' }, 'Link'))
      )
    )
    const body = h(`div.pv-body${vertical ? '.vertical' : ''}${L.tabPosition === 'right' ? '.right' : ''}`)
    if (vertical) body.append(h('div.pv-side', ...tabs.map((t) => (t.classList.add('v'), t))))
    body.append(h('div.pv-content', page))
    const win = h(`div.pv-win${theme.dark ? '.dark' : ''}`)
    win.append(titlebar)
    if (L.addressBar === 'top') win.append(toolbar)
    win.append(body)
    if (L.addressBar === 'bottom') win.append(toolbar)
    this.el.replaceChildren(win, h('div.pv-caption', 'Live preview'))
    const bg = activeBackground(s, workspaceId)
    this.renderer.reduceMotion = true
    this.renderer.virtualSize = newTabSize()
    requestAnimationFrame(() => this.renderer.update({ ...bg, animate: false }, { accents: theme.accents.accents, mix: theme.accents.bgMix, dark: theme.dark, bg: theme.tokens.background }))
  }
}
