// Sun and moon for your location (Settings › New Tab › Location), worked out locally: sunrise, sunset
// and the sun's arc across today with where it is now, and the moon's phase with the next full moon.
import { h } from '../common/dom'
import { vx } from '../common/vx'
import type { WidgetContext, WidgetHandle } from './api'
import { moonPath, moonPhase, sunAltitude, sunDay } from './lib-astro'
import { duration, hm, offsetMinutes, partsIn } from './lib-time'
import { CH_GLOBALS } from './channels'
import './styles/time.css'

type S = { show: 'both' | 'sun' | 'moon'; hour: 'global' | '12' | '24' }

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wsun')
  ctx.el.append(root)

  const loc = () => {
    const l = ctx.globals().location
    // Previews show a sample place so the gallery has something to draw.
    if (!l.label && ctx.preview) return { label: 'London', lat: 51.51, lon: -0.13, timezone: 'Europe/London' }
    return l.label ? l : null
  }

  /** Times are shown on the place's own clock (its time zone from city search), not this computer's. */
  const fmt = (d: Date | null, h24: boolean, tz: string) => {
    if (!d) return '—'
    const p = partsIn(d, tz)
    const t = hm(p.h, p.m, h24)
    return `${t.text}${t.ampm ? ' ' + t.ampm : ''}`
  }

  const sunPart = (now: Date, lat: number, lon: number, h24: boolean, tz: string) => {
    // "Today" and midnight at the place.
    const p = partsIn(now, tz)
    const day = sunDay(new Date(p.y, p.mo - 1, p.d, 12), lat, lon)
    const d0 = tz === 'local' ? new Date(p.y, p.mo - 1, p.d).getTime() : Date.UTC(p.y, p.mo - 1, p.d) - offsetMinutes(now, tz) * 60_000
    // The arc: altitude through the day, sampled every 15 minutes.
    const alts: number[] = []
    for (let i = 0; i <= 96; i++) alts.push(sunAltitude(new Date(d0 + i * 15 * 60_000), lat, lon))
    const maxA = Math.max(10, ...alts.map(Math.abs))
    const y = (a: number) => 30 - (a / maxA) * 26
    // Night (below the horizon) is drawn as a short dip so the arc stays inside its box.
    const path = alts.map((a, i) => `${i ? 'L' : 'M'}${((i / 96) * 100).toFixed(1)} ${Math.min(33, a < 0 ? 30 - a * 0.15 : y(a)).toFixed(1)}`).join('')
    const nowX = ((now.getTime() - d0) / 86400_000) * 100
    const nowA = sunAltitude(now, lat, lon)
    const svg = `<svg viewBox="0 0 100 34" preserveAspectRatio="none" class="arc" aria-hidden="true"><line x1="0" y1="30" x2="100" y2="30" stroke="var(--border)" stroke-width="1" vector-effect="non-scaling-stroke"/><path d="${path}" fill="none" stroke="var(--a-widgetData)" stroke-width="1.5" vector-effect="non-scaling-stroke" opacity=".8"/></svg>`
    // Below the horizon the marker rests on the horizon line.
    const dotY = Math.min(30, y(nowA))
    const dot = h(`span.sundot.${nowA > 0 ? 'up' : 'down'}`, { style: `left:${Math.min(100, Math.max(0, nowX)).toFixed(2)}%;top:${((dotY / 34) * 100).toFixed(2)}%` })
    const length = day.sunrise && day.sunset ? duration(day.sunset.getTime() - day.sunrise.getTime()) : day.polar === 'day' ? '24 h' : '0 h'
    return h(
      'div.sun',
      h('div.arcwrap', { html: svg }, dot),
      h(
        'div.row',
        h('div', h('div.wk-sub', 'Sunrise'), h('div.v', day.polar ? (day.polar === 'day' ? 'Up all day' : 'No sunrise') : fmt(day.sunrise, h24, tz))),
        h('div.mid', h('div.wk-sub', 'Daylight'), h('div.v', length)),
        h('div.end', h('div.wk-sub', 'Sunset'), h('div.v', day.polar ? '—' : fmt(day.sunset, h24, tz)))
      )
    )
  }

  const moonPart = (now: Date) => {
    const m = moonPhase(now)
    const disc = `<svg viewBox="-12 -12 24 24" class="moon" aria-hidden="true"><circle r="10" fill="color-mix(in srgb, var(--text) 12%, transparent)"/><path d="${moonPath(m.phase, 10)}" fill="var(--a-widgetHighlight)"/></svg>`
    const nextFull = m.nextFull.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
    return h('div.moonrow', h('div.disc', { html: disc }), h('div', h('div.v', m.name), h('div.wk-sub', `${Math.round(m.illumination * 100)}% lit · full moon ${nextFull}`)))
  }

  const tzOf = (l: { timezone?: string }) => l.timezone || 'local'

  const draw = (now: Date) => {
    const s = ctx.settings as S
    const l = loc()
    const h24 = s.hour === 'global' ? ctx.globals().hour24 : s.hour === '24'
    const parts: HTMLElement[] = []
    if (s.show !== 'moon') {
      if (!l) {
        root.replaceChildren()
        ctx.state.empty('Set your location to see sunrise and sunset', { label: 'Set location', run: () => void vx.invoke('tab.open', 'vertex://settings/#newtab/location', {}) })
        return
      }
      parts.push(sunPart(now, l.lat, l.lon, h24, tzOf(l)))
    }
    if (s.show !== 'sun') parts.push(moonPart(now))
    ctx.state.ready()
    root.className = `wsun ${s.show}`
    const otherZone = l && tzOf(l) !== 'local' && offsetMinutes(now, tzOf(l)) !== -now.getTimezoneOffset()
    root.replaceChildren(...parts, l && s.show !== 'moon' ? h('div.wk-sub.place', otherZone ? `${l.label} · local time there` : l.label) : '')
  }
  let stop = ctx.every(60_000, draw, { align: 'minute', immediate: true })
  ctx.bus.on(CH_GLOBALS, () => draw(new Date()))
  return {
    update: () => {
      stop()
      stop = ctx.every(60_000, draw, { align: 'minute', immediate: true })
    }
  }
}
