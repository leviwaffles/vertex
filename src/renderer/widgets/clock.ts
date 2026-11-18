// Clock: digital, stacked, flip, analog, minimal analog, or the time in words. Optional seconds, any
// city's time zone, and a date line. Text scales with the widget through container units.
import { h } from '../common/dom'
import { cityById } from '@shared/widgets/cities'
import type { WidgetContext, WidgetHandle } from './api'
import { hm, partsIn, timeInWords, type Parts } from './lib-time'
import './styles/clock.css'

type Style = 'minimal' | 'stacked' | 'flip' | 'analog' | 'analogMin' | 'words'
type S = { style: Style; hour: 'global' | '12' | '24'; showDate: boolean; seconds: boolean; zone: string; showZone: boolean }

const pt = (deg: number, r: number) => {
  const a = (deg * Math.PI) / 180
  return [50 + Math.sin(a) * r, 50 - Math.cos(a) * r].map((n) => n.toFixed(2))
}
const hand = (deg: number, len: number, width: number, color: string, tail = 0) => {
  const [x, y] = pt(deg, len)
  const [tx, ty] = pt(deg + 180, tail)
  return `<line x1="${tail ? tx : 50}" y1="${tail ? ty : 50}" x2="${x}" y2="${y}" stroke="${color}" stroke-width="${width}" stroke-linecap="round"/>`
}

function analog(p: Parts, minimal: boolean, seconds: boolean): string {
  const hA = ((p.h % 12) + p.m / 60) * 30
  const mA = (p.m + p.s / 60) * 6
  const marks = minimal
    ? [0, 90, 180, 270].map((d) => {
        const [x1, y1] = pt(d, 44)
        const [x2, y2] = pt(d, 40)
        return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" opacity=".55"/>`
      }).join('')
    : Array.from({ length: 12 }, (_, i) => {
        const [x, y] = pt(i * 30, 42)
        return `<circle cx="${x}" cy="${y}" r="${i % 3 ? 0.9 : 1.6}" fill="currentColor" opacity=".6"/>`
      }).join('')
  const ring = minimal ? '' : ''
  const sec = seconds ? hand(p.s * 6, 38, 0.9, 'var(--a-widgetHighlight)', 8) : ''
  return `<svg viewBox="0 0 100 100" aria-hidden="true">${ring}${marks}${hand(hA, minimal ? 22 : 24, minimal ? 2.4 : 3, 'currentColor')}${hand(mA, minimal ? 36 : 35, minimal ? 1.6 : 2, 'var(--a-widgetData)')}${sec}<circle cx="50" cy="50" r="${minimal ? 1.8 : 3}" fill="currentColor"/></svg>`
}

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.clock', { role: 'timer', 'aria-live': 'off' })
  ctx.el.append(root)
  let stop: (() => void) | null = null
  let lastFlip = ''

  const zoneOf = () => {
    const s = ctx.settings as S
    const c = s.zone && s.zone !== 'local' ? cityById(s.zone) : undefined
    return { tz: c?.tz ?? 'local', city: c?.label ?? '' }
  }

  const draw = (now: Date) => {
    const s = ctx.settings as S
    const { tz, city } = zoneOf()
    const p = partsIn(now, tz)
    const h24 = s.hour === 'global' ? ctx.globals().hour24 : s.hour === '24'
    root.className = `clock ${s.style}`
    const t = hm(p.h, p.m, h24)
    root.setAttribute('aria-label', `${city ? city + ' ' : ''}${t.text} ${t.ampm}`.trim())
    const dateText = s.showDate
      ? new Date(Date.UTC(p.y, p.mo - 1, p.d, 12)).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' })
      : ''
    const sub = [city && s.showZone !== false ? city : '', dateText].filter(Boolean).join(' · ')
    const date = sub ? h('div.date', sub) : null
    const secs = String(p.s).padStart(2, '0')

    if (s.style === 'analog' || s.style === 'analogMin') {
      root.replaceChildren(h('div.face', { html: analog(p, s.style === 'analogMin', s.seconds) }), date ?? '')
      return
    }
    if (s.style === 'words') {
      const words = timeInWords(p.h, p.m)
      root.replaceChildren(h('div.words', words.charAt(0).toUpperCase() + words.slice(1)), date ?? '')
      return
    }
    if (s.style === 'flip') {
      const [H, M] = t.text.split(':')
      const digits = [H.padStart(2, ' '), M, ...(s.seconds ? [secs] : [])]
      const key = digits.join(':')
      const cards = h('div.flip')
      digits.forEach((d, i) => {
        if (i) cards.append(h('span.colon', ':'))
        const changed = lastFlip && lastFlip.split(':')[i] !== d
        cards.append(h(`span.card${changed ? '.turn' : ''}`, d.trim() || ' '))
      })
      if (!h24) cards.append(h('span.ampm', t.ampm))
      lastFlip = key
      root.replaceChildren(cards, date ?? '')
      return
    }
    const time = h('div.time')
    if (s.style === 'stacked') {
      const [H, M] = t.text.split(':')
      time.append(h('span', H.padStart(2, '0')), h('span', M))
      if (s.seconds) time.append(h('span.sec', secs))
    } else {
      time.append(t.text)
      if (s.seconds) time.append(h('span.sec', `:${secs}`))
      if (t.ampm) time.append(h('span.ampm', t.ampm))
    }
    root.replaceChildren(time, date ?? '')
  }

  const start = () => {
    stop?.()
    lastFlip = ''
    const s = ctx.settings as S
    // Seconds need a tick each second; analog hands move smoothly every 10 s; the rest change by minute.
    if (s.seconds && s.style !== 'words') stop = ctx.every(1000, draw, { align: 'second', immediate: true })
    else if (s.style === 'analog' || s.style === 'analogMin') stop = ctx.every(10_000, draw, { align: 'second', immediate: true })
    else stop = ctx.every(60_000, draw, { align: 'minute', immediate: true })
  }
  start()

  return {
    update: start,
    show: () => draw(new Date())
  }
}
