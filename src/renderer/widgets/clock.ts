// Clock: minimal (one line), stacked (hours over minutes) or analog. Text scales with the widget's size
// through container units, so it looks right from 1×1 up to a full row.
import { h } from '../common/dom'
import type { WidgetContext, WidgetHandle } from './api'

type S = { style: 'minimal' | 'stacked' | 'analog'; hour: 'global' | '12' | '24'; showDate: boolean }

const pt = (deg: number, r: number) => {
  const a = (deg * Math.PI) / 180
  return [50 + Math.sin(a) * r, 50 - Math.cos(a) * r].map((n) => n.toFixed(2))
}

function analog(now: Date): string {
  const hA = ((now.getHours() % 12) + now.getMinutes() / 60) * 30
  const mA = (now.getMinutes() + now.getSeconds() / 60) * 6
  const marks = Array.from({ length: 12 }, (_, i) => {
    const [x, y] = pt(i * 30, 42)
    return `<circle cx="${x}" cy="${y}" r="${i % 3 ? 0.9 : 1.6}" fill="currentColor" opacity=".6"/>`
  }).join('')
  const [hx, hy] = pt(hA, 24)
  const [mx, my] = pt(mA, 35)
  return `<svg viewBox="0 0 100 100" aria-hidden="true">${marks}<line x1="50" y1="50" x2="${hx}" y2="${hy}" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><line x1="50" y1="50" x2="${mx}" y2="${my}" stroke="var(--a-widgetData)" stroke-width="2" stroke-linecap="round"/><circle cx="50" cy="50" r="3" fill="currentColor"/></svg>`
}

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.clock', { role: 'timer', 'aria-live': 'off' })
  ctx.el.append(root)
  let stop: (() => void) | null = null

  const draw = (now: Date) => {
    const s = ctx.settings as S
    const h24 = s.hour === 'global' ? ctx.globals().hour24 : s.hour === '24'
    root.className = `clock ${s.style}`
    const date = s.showDate ? h('div.date', now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })) : null
    root.setAttribute('aria-label', now.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', hour12: !h24 }))
    if (s.style === 'analog') {
      const face = h('div.face', { html: analog(now) })
      root.replaceChildren(face, date ?? '')
      return
    }
    let hh = now.getHours()
    const ampm = hh >= 12 ? 'PM' : 'AM'
    if (!h24) hh = hh % 12 || 12
    const H = h24 ? String(hh).padStart(2, '0') : String(hh)
    const M = String(now.getMinutes()).padStart(2, '0')
    const time = h('div.time')
    if (s.style === 'stacked') time.append(h('span', H.padStart(2, '0')), h('span', M))
    else time.append(`${H}:${M}`, h24 ? '' : h('span.ampm', ampm))
    root.replaceChildren(time, date ?? '')
  }

  const start = () => {
    stop?.()
    // The analog minute hand moves smoothly; digital faces only need the minute boundary.
    const analogFace = (ctx.settings as S).style === 'analog'
    stop = ctx.every(analogFace ? 10_000 : 60_000, draw, { align: analogFace ? 'second' : 'minute', immediate: true })
  }
  start()

  return {
    update: start,
    show: () => draw(new Date())
  }
}
