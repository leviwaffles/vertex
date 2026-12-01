// The widget box runner (vertex://widgetbox). Runs one custom-code widget inside an iframe sandboxed
// with only allow-scripts: an opaque origin, no Vertex APIs, no cookies or storage, and a CSP with no
// network access at all. The code gets a small `vertex` object; storage, fetch and opening links are
// requests to the board, which validates them and applies the widget's own limits.
import { BOX_VERSION, parseToBox, type BoxCall, type FromBox } from '@shared/widgets/boxproto'

const BOARD = 'vertex://newtab'
const root = document.getElementById('root') as HTMLElement
const post = (m: FromBox) => parent.postMessage(m, BOARD)

let nextId = 1
const waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
const call = (method: BoxCall, ...args: unknown[]): Promise<unknown> =>
  new Promise((resolve, reject) => {
    const id = nextId++
    waiting.set(id, { resolve, reject })
    post({ vx: BOX_VERSION, t: 'call', id, method, args })
  })

// WebRTC isn't covered by connect-src (and Chromium has no CSP rule for it yet), so it goes before any
// of the user's code runs. Frames made inside the box have origins of their own, so theirs is out of reach.
for (const k of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'WebTransport']) {
  try {
    Object.defineProperty(globalThis, k, { value: undefined, writable: false, configurable: false })
  } catch {
    /* not there */
  }
}

type Listener = (value: unknown) => void
const listeners: Record<'settings' | 'theme' | 'resize', Set<Listener>> = { settings: new Set(), theme: new Set(), resize: new Set() }
let started = false

const applyTheme = (theme: Record<string, string>) => {
  for (const [k, v] of Object.entries(theme)) document.documentElement.style.setProperty(k, v)
}

function showError(message: string): void {
  root.replaceChildren()
  const p = document.createElement('div')
  p.className = 'vx-error'
  p.textContent = message
  root.append(p)
  post({ vx: BOX_VERSION, t: 'error', message })
}

function start(code: string, settings: Record<string, unknown>, size: { w: number; h: number }): void {
  const api = Object.freeze({
    root,
    settings,
    size,
    storage: Object.freeze({
      get: () => call('storage.get'),
      set: (value: unknown) => call('storage.set', value)
    }),
    fetch: async (url: string, opts?: Record<string, unknown>) => {
      const r = (await call('fetch', String(url), opts)) as { status: number; text: string; fetchedAt: number; stale: boolean }
      return { ...r, json: () => JSON.parse(r.text) }
    },
    // Refused unless the user just clicked in this widget.
    open: (url: string) => void call('open', String(url)).catch((e: unknown) => console.warn(String((e as Error).message))),
    on: (event: 'settings' | 'theme' | 'resize', fn: Listener) => {
      listeners[event]?.add(fn)
      return () => listeners[event]?.delete(fn)
    }
  })
  try {
    // The code runs as a function body with `vertex` in scope. The CSP allows eval only in this box.
    const run = new Function('vertex', `"use strict";\n${code}`)
    const out = run(api)
    if (out && typeof (out as Promise<unknown>).catch === 'function') (out as Promise<unknown>).catch((e: unknown) => showError(String((e as Error)?.message ?? e)))
  } catch (e) {
    showError(String((e as Error)?.message ?? e))
  }
}

addEventListener('message', (e) => {
  if (e.source !== parent) return
  const m = parseToBox(e.data)
  if (!m) return
  switch (m.t) {
    case 'init':
      if (started) return
      started = true
      applyTheme(m.theme)
      start(m.code, m.settings, m.size)
      break
    case 'theme':
      applyTheme(m.theme)
      for (const fn of listeners.theme) fn(m.theme)
      break
    case 'settings':
      for (const fn of listeners.settings) fn(m.settings)
      break
    case 'size':
      for (const fn of listeners.resize) fn(m.size)
      break
    case 'reply': {
      const w = waiting.get(m.id)
      waiting.delete(m.id)
      if (!w) return
      if (m.ok) w.resolve(m.value)
      else w.reject(new Error(m.error ?? 'Failed'))
    }
  }
})

addEventListener('error', (e) => showError(e.message))
addEventListener('unhandledrejection', (e) => showError(String((e.reason as Error)?.message ?? e.reason)))

// Report the content height so the board can size the frame (when the widget asks to fit its content).
new ResizeObserver(() => post({ vx: BOX_VERSION, t: 'height', h: Math.ceil(document.documentElement.scrollHeight) })).observe(root)

post({ vx: BOX_VERSION, t: 'ready' })
