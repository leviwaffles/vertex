// Search box: uses Vertex's search engine unless this widget picks its own.
import { h } from '../common/dom'
import { icons } from '../common/icons'
import { SEARCH_ENGINES } from '@shared/defaults'
import { resolveInput } from '@shared/url'
import type { Settings } from '@shared/types'
import type { WidgetContext, WidgetHandle } from './api'
import { CH_SETTINGS } from './channels'

type S = { engine: 'default' | 'google' | 'duckduckgo' | 'bing' | 'brave'; placeholder: string }

/** App settings with this widget's engine swapped in (so typed URLs and vertex:// still work the same). */
function withEngine(app: Settings, engine: S['engine']): Settings {
  return engine === 'default' ? app : { ...app, search: { ...app.search, engine } }
}

export function mount(ctx: WidgetContext): WidgetHandle {
  const input = h('input', { type: 'text', spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Search or type a URL' }) as HTMLInputElement
  const engineTag = h('span.engine')
  const form = h('form.search', { role: 'search' }, h('span.ic', { html: icons.search }), input, engineTag)
  ctx.el.append(form)

  const draw = () => {
    const s = ctx.settings as S
    const app = withEngine(ctx.appSettings(), s.engine)
    input.placeholder = s.placeholder || 'Search the web or type a URL'
    engineTag.textContent = app.search.engine === 'custom' ? 'Custom' : (SEARCH_ENGINES[app.search.engine]?.name ?? 'Google')
  }
  draw()
  ctx.bus.on(CH_SETTINGS, draw)

  form.addEventListener('submit', (e) => {
    e.preventDefault()
    const v = input.value.trim()
    if (v) ctx.open(resolveInput(v, withEngine(ctx.appSettings(), (ctx.settings as S).engine)))
  })

  return { update: draw }
}
