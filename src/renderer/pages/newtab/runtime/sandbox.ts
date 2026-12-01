// The board side of a widget box: creates the sandboxed iframe, answers its requests through the
// widget's own ctx (so storage, fetch rules and private-window rules all still apply) and keeps it in
// step with settings, theme and size. Used by the Custom code widget.
import { BOX_THEME_VARS, BOX_VERSION, MAX_CODE, cleanTheme, parseFromBox, type ToBox } from '@shared/widgets/boxproto'
import type { WidgetContext } from '../../../widgets/api'
import { h } from '../../../common/dom'

export interface WidgetBox {
  el: HTMLIFrameElement
  settings(s: Record<string, unknown>): void
  theme(): void
  resize(w: number, h: number): void
  destroy(): void
}

/** At most this many requests per second from one box; the rest are refused. */
const CALLS_PER_SECOND = 20

function themeVars(): Record<string, string> {
  const cs = getComputedStyle(document.documentElement)
  const raw: Record<string, string> = {}
  for (const k of BOX_THEME_VARS) raw[k] = cs.getPropertyValue(k).trim()
  return cleanTheme(raw)
}

export function mountBox(ctx: WidgetContext, code: string, opts: { onHeight?: (h: number) => void; onError?: (msg: string) => void } = {}): WidgetBox {
  const el = h('iframe.w-box', {
    // Scripts only: no same-origin (an opaque origin with no storage or cookies), no forms, popups,
    // top navigation, pointer lock or downloads.
    sandbox: 'allow-scripts',
    src: 'vertex://widgetbox/',
    title: 'Custom widget',
    referrerpolicy: 'no-referrer',
    allow: '',
    loading: 'eager'
  }) as HTMLIFrameElement
  let ready = false
  let loads = 0
  let dead = false
  let window0 = 0
  let calls = 0
  let lastOpen = 0
  const send = (m: ToBox) => {
    // The box has an opaque origin, so '*' is the only target; the frame is checked to still be the
    // box we created (it can't navigate away: main blocks that, and a second load kills it here).
    if (!dead && ready) el.contentWindow?.postMessage(m, '*')
  }
  const kill = (why: string) => {
    if (dead) return
    dead = true
    removeEventListener('message', onMessage)
    el.remove()
    opts.onError?.(why)
  }
  const size = () => ({ w: Math.round(el.clientWidth), h: Math.round(el.clientHeight) })

  const onMessage = async (e: MessageEvent) => {
    if (dead || e.source !== el.contentWindow || e.origin !== 'null') return
    const m = parseFromBox(e.data)
    if (!m) return
    if (m.t === 'ready') {
      if (ready) return
      ready = true
      send({ vx: BOX_VERSION, t: 'init', code: code.slice(0, MAX_CODE), settings: ctx.settings, theme: themeVars(), size: size() })
      return
    }
    if (m.t === 'height') return opts.onHeight?.(m.h)
    if (m.t === 'error') return opts.onError?.(m.message)
    // A call. Rate-limit, then answer through ctx.
    const now = Date.now()
    if (now - window0 > 1000) {
      window0 = now
      calls = 0
    }
    if (++calls > CALLS_PER_SECOND) return send({ vx: 1, t: 'reply', id: m.id, ok: false, error: 'Too many requests' })
    try {
      let value: unknown
      switch (m.method) {
        case 'storage.get':
          value = await ctx.data.get()
          break
        case 'storage.set':
          ctx.data.set(m.args[0] ?? null)
          break
        case 'fetch': {
          const o = (m.args[1] ?? {}) as Record<string, unknown>
          // Only the safe subset of options; no keys, no POST bodies larger than the service allows.
          const r = await ctx.fetch(m.args[0] as string, { method: o.method === 'POST' ? 'POST' : 'GET', body: typeof o.body === 'string' ? o.body : undefined, ttl: typeof o.ttl === 'number' ? o.ttl : undefined })
          value = { status: r.status, text: r.text, fetchedAt: r.fetchedAt, stale: r.stale }
          break
        }
        case 'open':
          // Only as the answer to a click or key press in this box, one page at a time: code can't open
          // pages (or send data in their addresses) by itself.
          if (!navigator.userActivation.isActive || document.activeElement !== el || now - lastOpen < 1000) throw new Error('Links open only when you click in this widget')
          lastOpen = now
          ctx.open(m.args[0] as string, true)
          break
      }
      send({ vx: 1, t: 'reply', id: m.id, ok: true, value })
    } catch (err) {
      send({ vx: 1, t: 'reply', id: m.id, ok: false, error: err instanceof Error ? err.message : 'Failed' })
    }
  }
  addEventListener('message', onMessage)
  el.addEventListener('load', () => {
    if (++loads > 1) kill('The custom widget tried to leave its box and was stopped.')
  })

  return {
    el,
    settings: (s) => send({ vx: 1, t: 'settings', settings: s }),
    theme: () => send({ vx: 1, t: 'theme', theme: themeVars() }),
    resize: () => send({ vx: 1, t: 'size', size: size() }),
    destroy: () => {
      dead = true
      removeEventListener('message', onMessage)
      el.remove()
    }
  }
}
