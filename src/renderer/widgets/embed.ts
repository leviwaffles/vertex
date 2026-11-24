// Embed: a web page in a sandboxed frame. The page keeps its own origin (so it works like itself), but
// it can't navigate this tab, reach Vertex or other widgets, or use the camera, microphone or other
// device features. Before loading, main checks whether the site refuses to be framed and, if so, the
// widget says so and offers to open it in a tab instead. Zoom and crop show part of a page at a size.
import { h } from '../common/dom'
import { icons } from '../common/icons'
import { vx } from '../common/vx'
import type { WidgetContext, WidgetHandle } from './api'
import { host } from './lib-ui'
import './styles/custom.css'

type S = { url: string; refresh: string; zoom: number; crop: boolean; cropX: number; cropY: number; scripts: boolean }

/** The frame's size and offset for zoom and crop, as CSS. */
export function frameStyle(zoom: number, crop: boolean, x: number, y: number): string {
  const z = Math.min(2, Math.max(0.25, zoom / 100))
  const cx = crop ? Math.max(0, x) : 0
  const cy = crop ? Math.max(0, y) : 0
  // The frame is laid out at (box / zoom + crop) and scaled back down, so the page sees a viewport of
  // that size and the visible part is the cropped region.
  return `width:calc(100% / ${z} + ${cx}px);height:calc(100% / ${z} + ${cy}px);transform:scale(${z}) translate(${-cx}px, ${-cy}px);transform-origin:0 0`
}

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wembed')
  ctx.el.append(root)
  let frame: HTMLIFrameElement | null = null
  let stopTimer = () => {}
  let loadedUrl = ''
  const s = () => ctx.settings as S

  const friendly = (reason: string, url: string) => {
    frame = null
    root.replaceChildren(
      h(
        'div.emsg',
        h('span.ic', { html: icons.globe }),
        h('b', host(url)),
        h('div.wk-sub', reason),
        h('button.wk-btn', { type: 'button', onclick: () => ctx.open(url, true) }, h('span', { html: icons.external }), 'Open in a new tab')
      )
    )
    ctx.state.ready()
  }

  const build = async () => {
    stopTimer()
    const v = s()
    if (!v.url) {
      frame = null
      loadedUrl = ''
      root.replaceChildren()
      return ctx.state.empty('Add a web address in this widget’s settings')
    }
    if (ctx.preview) {
      root.replaceChildren(h('div.emsg', h('span.ic', { html: icons.globe }), h('b', 'example.com'), h('div.wk-sub', 'A web page, live in its own box')))
      return ctx.state.ready()
    }
    if (v.url !== loadedUrl || !frame) {
      ctx.state.loading()
      const check = await vx.invoke('embed.check', v.url).catch(() => ({ ok: true }) as { ok: boolean; reason?: string })
      if (!check.ok) {
        loadedUrl = v.url
        return friendly(check.reason ?? 'This site can’t be shown here.', v.url)
      }
      frame = h('iframe.eframe', {
        // Its own origin and scripts (most sites need both), forms, and popups that open as real tabs.
        // No top navigation, no downloads, no device features.
        sandbox: `${v.scripts ? 'allow-scripts ' : ''}allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox`,
        allow: '',
        referrerpolicy: 'strict-origin-when-cross-origin',
        loading: 'lazy',
        title: host(v.url)
      }) as HTMLIFrameElement
      frame.addEventListener('load', () => ctx.state.ready())
      frame.src = v.url
      loadedUrl = v.url
      root.replaceChildren(h('div.eclip', frame))
    }
    frame.setAttribute('style', frameStyle(v.zoom, v.crop, v.cropX, v.cropY))
    const min = Number(v.refresh)
    if (min) stopTimer = ctx.every(min * 60_000, () => frame && (frame.src = loadedUrl))
  }
  void build()
  return {
    update: () => {
      // A change to scripts on/off needs a fresh frame.
      if (frame && frame.getAttribute('sandbox')?.includes('allow-scripts') !== s().scripts) frame = null
      void build()
    }
  }
}
