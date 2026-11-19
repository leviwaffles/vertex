// Link buttons: each one opens a site, opens a set of tabs at once ("morning tabs"), or runs a Vertex
// command (the same commands as the command palette).
import { h } from '../common/dom'
import { icons } from '../common/icons'
import { vx } from '../common/vx'
import { COMMAND_OPTIONS } from '@shared/widgets/catalog-blocks'
import type { WidgetContext, WidgetHandle } from './api'
import { host } from './lib-ui'
import './styles/blocks.css'

interface Button {
  label: string
  kind: 'url' | 'tabs' | 'command'
  url: string
  urls: string
  command: string
  accent: 'inherit' | 1 | 2 | 3
}
type S = { buttons: Button[]; look: 'filled' | 'soft' | 'outline' | 'text'; layout: 'row' | 'column' | 'fill'; newTab: boolean }

/** The addresses of a tab set: one per line, http(s) only (a bare name gets https://), at most 12. */
export function tabSet(text: string): string[] {
  return text
    .split(/[\n\s]+/)
    .map((x) => x.trim())
    .filter(Boolean)
    .map((x) => (/^[a-z][a-z0-9+.-]*:/i.test(x) ? x : `https://${x}`))
    .filter((x) => {
      try {
        const u = new URL(x)
        return u.protocol === 'https:' || u.protocol === 'http:'
      } catch {
        return false
      }
    })
    .slice(0, 12)
}

export function labelFor(b: Button): string {
  if (b.label.trim()) return b.label.trim()
  if (b.kind === 'url') return b.url ? host(b.url) : 'Link'
  if (b.kind === 'tabs') return `${tabSet(b.urls).length} tabs`
  return COMMAND_OPTIONS.find((c) => c.value === b.command)?.label.split(' › ').pop() ?? 'Command'
}

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wlinks')
  ctx.el.append(root)
  const s = () => ctx.settings as S

  const run = (b: Button, e: MouseEvent) => {
    if (ctx.preview) return
    if (b.kind === 'url') {
      if (b.url) ctx.open(b.url, s().newTab || e.ctrlKey || e.metaKey || e.button === 1)
    } else if (b.kind === 'tabs') {
      for (const u of tabSet(b.urls)) void vx.invoke('tab.open', u, { background: true })
    } else void vx.invoke('action.run', b.command)
  }

  const draw = () => {
    const v = s()
    const list = v.buttons.filter((b) => (b.kind === 'url' ? b.url : b.kind === 'tabs' ? tabSet(b.urls).length : b.command))
    root.className = `wlinks look-${v.look} lay-${v.layout}`
    if (!list.length) {
      root.replaceChildren()
      ctx.state.empty('Add buttons in this widget’s settings')
      return
    }
    ctx.state.ready()
    root.replaceChildren(
      ...list.map((b) => {
        const accent = b.accent === 1 || b.accent === 2 || b.accent === 3 ? `--b:var(--accent-${b.accent});--on-b:var(--on-accent-${b.accent})` : ''
        const icon = b.kind === 'tabs' ? icons.tabs : b.kind === 'command' ? icons.zen : icons.external
        const title = b.kind === 'url' ? b.url : b.kind === 'tabs' ? `Opens:\n${tabSet(b.urls).join('\n')}` : (COMMAND_OPTIONS.find((c) => c.value === b.command)?.label ?? b.command)
        // Plain links are real links (middle-click and the page menu work); the rest are buttons.
        if (b.kind === 'url')
          return h('a.lbtn', { href: b.url, title, style: accent, onclick: (e: MouseEvent) => (e.preventDefault(), run(b, e)), onauxclick: (e: MouseEvent) => e.button === 1 && (e.preventDefault(), run(b, e)) }, h('span.ic', { html: icon }), h('span.lt', labelFor(b)))
        return h('button.lbtn', { type: 'button', title, style: accent, onclick: (e: MouseEvent) => run(b, e) }, h('span.ic', { html: icon }), h('span.lt', labelFor(b)))
      })
    )
  }
  draw()
  return { update: draw }
}
