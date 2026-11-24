// Custom data: fetch a JSON address (through the widget network service: https, the address you typed,
// private networks only if you allowed them), pick a value by path, and show it as a big number, text,
// a list, a sparkline (history kept in the widget's data) or a gauge, with warning / alert colors.
import { h } from '../common/dom'
import { vx } from '../common/vx'
import type { WidgetContext, WidgetHandle } from './api'
import { sparkline } from './lib-ui'
import { formatResult } from './lib-calc'
import './styles/custom.css'

type S = {
  url: string
  path: string
  look: 'number' | 'text' | 'list' | 'sparkline' | 'gauge'
  label: string
  prefix: string
  suffix: string
  decimals: 'auto' | '0' | '1' | '2'
  min: number
  max: number
  listField: string
  warnAt: string
  alertAt: string
  direction: 'above' | 'below'
  every: string
  keyIn: 'bearer' | 'header' | 'query'
  keyName: string
}
type Data = { history: { t: number; v: number }[] }

/** Read "a.b[0].c" (also a["key with spaces"]) out of a JSON value. Undefined when it isn't there. */
export function pick(value: unknown, path: string): unknown {
  const p = path.trim()
  if (!p) return value
  const parts: (string | number)[] = []
  const re = /([^.[\]]+)|\[(\d+)\]|\["([^"]*)"\]|\['([^']*)'\]/g
  let m: RegExpExecArray | null
  let consumed = ''
  while ((m = re.exec(p))) {
    consumed += m[0]
    parts.push(m[2] !== undefined ? Number(m[2]) : (m[1] ?? m[3] ?? m[4]))
  }
  if (consumed.replace(/\./g, '') !== p.replace(/\./g, '')) return undefined
  let cur: unknown = value
  for (const k of parts) {
    if (cur === null || typeof cur !== 'object') return undefined
    if (typeof k === 'string' && (k === '__proto__' || k === 'constructor' || k === 'prototype')) return undefined
    cur = Array.isArray(cur) && typeof k === 'number' ? cur[k] : Object.prototype.hasOwnProperty.call(cur, k) ? (cur as Record<string | number, unknown>)[k] : undefined
  }
  return cur
}

/** A number from a JSON value ("1,234.5" strings count). */
export function asNumber(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string') {
    const n = Number(v.replace(/[, _]/g, ''))
    return v.trim() && Number.isFinite(n) ? n : null
  }
  if (typeof v === 'boolean') return v ? 1 : 0
  return null
}

/** 0 ok, 1 warning, 2 alert, by the thresholds (empty = off). */
export function level(v: number, warnAt: string, alertAt: string, direction: 'above' | 'below'): 0 | 1 | 2 {
  const w = warnAt.trim() === '' ? null : Number(warnAt)
  const a = alertAt.trim() === '' ? null : Number(alertAt)
  const bad = (t: number | null) => t !== null && Number.isFinite(t) && (direction === 'above' ? v >= t : v <= t)
  return bad(a) ? 2 : bad(w) ? 1 : 0
}

export function fmtValue(v: number, decimals: S['decimals']): string {
  if (decimals !== 'auto') return v.toLocaleString(undefined, { minimumFractionDigits: Number(decimals), maximumFractionDigits: Number(decimals) })
  return Math.abs(v) >= 1000 ? v.toLocaleString(undefined, { maximumFractionDigits: 2 }) : formatResult(v)
}

const text = (v: unknown): string => (v === null || v === undefined ? '—' : typeof v === 'object' ? JSON.stringify(v).slice(0, 300) : String(v).slice(0, 500))

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wcd')
  ctx.el.append(root)
  let value: unknown = undefined
  let d: Data = { history: [] }
  const s = () => ctx.settings as S

  const draw = () => {
    const v = s()
    root.className = `wcd look-${v.look}`
    const n = asNumber(value)
    const lvl = n === null ? 0 : level(n, v.warnAt, v.alertAt, v.direction)
    root.dataset.level = String(lvl)
    const label = v.label ? h('div.cdl.wk-sub', v.label) : ''
    const show = (x: string) => `${v.prefix}${x}${v.suffix}`
    let body: HTMLElement
    if (v.look === 'list') {
      const arr = Array.isArray(value) ? value : value && typeof value === 'object' ? Object.entries(value).map(([k, x]) => ({ key: k, value: x })) : []
      body = h('div.wk-list.cdlist', ...arr.slice(0, 50).map((it) => h('div.wk-row', h('span.t', text(v.listField ? pick(it, v.listField) : it)))))
      if (!arr.length) body = h('div.wk-sub', 'Not a list at that path')
    } else if (v.look === 'text') {
      body = h('div.cdtext', show(text(value)))
    } else if (n === null) {
      body = h('div.cdtext', value === undefined ? 'Nothing at that path' : show(text(value)))
    } else if (v.look === 'gauge') {
      const lo = Math.min(v.min, v.max)
      const hi = Math.max(v.min, v.max)
      const frac = hi > lo ? Math.min(1, Math.max(0, (n - lo) / (hi - lo))) : 0
      const a = Math.PI * (1 - frac)
      const x = 50 + 40 * Math.cos(a)
      const y = 50 - 40 * Math.sin(a)
      body = h(
        'div.cdgauge',
        h('div', { html: `<svg viewBox="0 0 100 58" aria-hidden="true"><path d="M10 50 A40 40 0 0 1 90 50" class="tr"/><path d="M10 50 A40 40 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)}" class="fl"/></svg>` }),
        h('div.cdnum', show(fmtValue(n, v.decimals)))
      )
    } else if (v.look === 'sparkline') {
      const vals = d.history.map((p) => p.v)
      body = h('div.cdspark', h('div.cdnum', show(fmtValue(n, v.decimals))), h('div.cdline', { html: sparkline(vals.length ? vals : [n], { fill: true, label: v.label || 'History' }) }))
    } else body = h('div.cdnum.big', show(fmtValue(n, v.decimals)))
    root.replaceChildren(label, body)
  }

  const load = async () => {
    const v = s()
    if (ctx.preview) {
      value = v.look === 'list' ? ['Alpha', 'Beta', 'Gamma'] : 72.5
      d = { history: [60, 64, 61, 70, 68, 72.5].map((x, i) => ({ t: i, v: x })) }
      ctx.state.ready()
      return draw()
    }
    if (!v.url) {
      root.replaceChildren()
      return ctx.state.empty('Add a JSON address in this widget’s settings')
    }
    // The key (if you saved one) is added in main, and only toward the JSON address's own site.
    const hasKey = await vx.invoke('wsecret.names', ctx.id).then((r) => r.names.includes('key'), () => false)
    const secret = hasKey ? { name: 'key', header: v.keyIn === 'header' ? v.keyName || 'X-API-Key' : undefined, query: v.keyIn === 'query' ? v.keyName || 'key' : undefined } : undefined
    const r = await ctx.fetch(v.url, { ttl: Math.max(30_000, (Number(v.every) || 5) * 60_000 - 5000), headers: { accept: 'application/json' }, secret })
    let json: unknown
    try {
      json = r.json()
    } catch {
      throw new Error('That address didn’t return JSON')
    }
    value = pick(json, v.path)
    const n = asNumber(value)
    if (n !== null && !r.stale) {
      d = { history: [...d.history, { t: Date.now(), v: n }].slice(-120) }
      if (!ctx.private) ctx.data.set(d)
    }
    ctx.state.ready()
    draw()
    if (r.stale) ctx.state.offline(r.fetchedAt)
  }

  let stop = () => {}
  const start = () => {
    stop()
    stop = ctx.refresh(load, { every: (Number(s().every) || 5) * 60_000 })
  }
  if (!ctx.preview)
    void ctx.data.get<Data>().then((v) => {
      if (Array.isArray(v?.history)) d = v!
      start()
    })
  else start()
  return { update: () => (start(), draw()) }
}
