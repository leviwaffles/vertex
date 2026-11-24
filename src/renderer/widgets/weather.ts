// Weather: now, the next hours and the next 7 days from Open-Meteo (free, no key). The place is a
// bundled city or the location from Settings (city search). Never uses navigator.geolocation.
import { h } from '../common/dom'
import type { WidgetContext, WidgetHandle } from './api'
import { WidgetFetchError } from './api'
import { CH_GLOBALS } from './channels'
import { describeCode, deg, placeFor, skyIcon } from './lib-weather'
import { hm } from './lib-time'
import './styles/info.css'

type S = { place: string; show: 'auto' | 'now' | 'hours' | 'days'; feels: boolean }

export interface Forecast {
  current: { temperature_2m: number; apparent_temperature: number; weather_code: number; is_day: number; wind_speed_10m: number; time: string }
  hourly: { time: string[]; temperature_2m: number[]; weather_code: number[]; precipitation_probability: number[]; is_day: number[] }
  daily: { time: string[]; weather_code: number[]; temperature_2m_max: number[]; temperature_2m_min: number[]; precipitation_probability_max: number[] }
  current_units?: { wind_speed_10m?: string }
}

export function forecastUrl(lat: number, lon: number, imperial: boolean): string {
  const p = new URLSearchParams({
    latitude: lat.toFixed(3),
    longitude: lon.toFixed(3),
    current: 'temperature_2m,apparent_temperature,weather_code,is_day,wind_speed_10m',
    hourly: 'temperature_2m,weather_code,precipitation_probability,is_day',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    timezone: 'auto',
    forecast_days: '7'
  })
  if (imperial) {
    p.set('temperature_unit', 'fahrenheit')
    p.set('wind_speed_unit', 'mph')
  }
  return `https://api.open-meteo.com/v1/forecast?${p}`
}

/** The next `n` hours from the current hour (the API's hourly times are the place's local times). */
export function nextHours(f: Forecast, n: number): { time: string; t: number; code: number; rain: number; day: boolean }[] {
  const nowHour = f.current.time.slice(0, 13)
  let i = f.hourly.time.findIndex((t) => t.slice(0, 13) >= nowHour)
  if (i < 0) i = 0
  return f.hourly.time.slice(i, i + n).map((time, k) => ({ time, t: f.hourly.temperature_2m[i + k], code: f.hourly.weather_code[i + k], rain: f.hourly.precipitation_probability[i + k] ?? 0, day: f.hourly.is_day[i + k] === 1 }))
}

const SAMPLE = (): Forecast => {
  const base = new Date()
  base.setMinutes(0, 0, 0)
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}:00`
  const hours = Array.from({ length: 30 }, (_, i) => new Date(base.getTime() + i * 3600_000))
  return {
    current: { temperature_2m: 14, apparent_temperature: 12, weather_code: 2, is_day: 1, wind_speed_10m: 11, time: iso(base) },
    hourly: { time: hours.map(iso), temperature_2m: hours.map((_, i) => 14 + Math.sin(i / 4) * 3), weather_code: hours.map((_, i) => [2, 2, 3, 61, 61, 3, 1, 0][i % 8]), precipitation_probability: hours.map((_, i) => (i % 8 > 2 && i % 8 < 5 ? 60 : 10)), is_day: hours.map((d) => (d.getHours() > 6 && d.getHours() < 18 ? 1 : 0)) },
    daily: { time: Array.from({ length: 7 }, (_, i) => iso(new Date(base.getTime() + i * 86400_000)).slice(0, 10)), weather_code: [2, 61, 3, 0, 1, 80, 71], temperature_2m_max: [16, 13, 12, 15, 17, 11, 6], temperature_2m_min: [8, 7, 6, 5, 9, 4, 0], precipitation_probability_max: [10, 70, 30, 0, 5, 60, 40] }
  }
}

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wwx')
  ctx.el.append(root)
  let data: Forecast | null = null
  let box = { width: 300, height: 200 }
  const s = () => ctx.settings as S

  const draw = () => {
    const place = placeFor(ctx, s().place)
    if (!place) {
      root.replaceChildren()
      ctx.state.empty('Set your location in Settings › New Tab, or pick a city in this widget’s settings')
      return
    }
    if (!data) return
    const f = data
    const c = describeCode(f.current.weather_code)
    const h24 = ctx.globals().hour24
    const want = s().show === 'auto' ? (box.height < 120 ? 'now' : box.width >= 520 && box.height >= 250 ? 'both' : box.width >= box.height * 1.4 || box.height < 200 ? 'hours' : 'days') : s().show
    const wind = f.current_units?.wind_speed_10m ?? (ctx.globals().units === 'imperial' ? 'mph' : 'km/h')
    const now = h(
      'div.wnow',
      h('span.wicon', { html: skyIcon(c.sky, f.current.is_day !== 1) }),
      h('div.wbig', h('span.wtemp', deg(f.current.temperature_2m)), h('span.wdesc', c.text, h('span.wk-sub', ` · ${place.label}`))),
      s().feels && want !== 'now' ? h('div.wmeta.wk-sub', `Feels ${deg(f.current.apparent_temperature)} · Wind ${Math.round(f.current.wind_speed_10m)} ${wind} · Rain ${f.daily.precipitation_probability_max[0] ?? 0}%`) : null
    )
    const hours = () =>
      h(
        'div.whours',
        ...nextHours(f, 12).map((x) => {
          const d = describeCode(x.code)
          const t = hm(Number(x.time.slice(11, 13)), 0, h24)
          return h('div.wh', { title: `${d.text}, rain ${x.rain}%` }, h('span.wk-sub', t.ampm ? `${t.text.replace(/:00$/, '')}${t.ampm.toLowerCase()}` : t.text.slice(0, 2)), h('span.wicon.s', { html: skyIcon(d.sky, !x.day) }), h('span.wk-num', deg(x.t)), x.rain >= 30 ? h('span.wrain', `${x.rain}%`) : h('span.wrain'))
        })
      )
    const lo = Math.min(...f.daily.temperature_2m_min)
    const hi = Math.max(...f.daily.temperature_2m_max)
    const days = () =>
      h(
        'div.wdays',
        ...f.daily.time.map((day, i) => {
          const d = describeCode(f.daily.weather_code[i])
          const [y, m, dd] = day.split('-').map(Number)
          const name = i === 0 ? 'Today' : new Date(y, m - 1, dd).toLocaleDateString(undefined, { weekday: 'short' })
          const a = ((f.daily.temperature_2m_min[i] - lo) / Math.max(1, hi - lo)) * 100
          const b = ((f.daily.temperature_2m_max[i] - lo) / Math.max(1, hi - lo)) * 100
          return h('div.wd', { title: `${d.text}, rain ${f.daily.precipitation_probability_max[i] ?? 0}%` }, h('span.wdn', name), h('span.wicon.s', { html: skyIcon(d.sky) }), h('span.wk-num.lo', deg(f.daily.temperature_2m_min[i])), h('span.wrange', h('i', { style: `left:${a.toFixed(1)}%;right:${(100 - b).toFixed(1)}%` })), h('span.wk-num', deg(f.daily.temperature_2m_max[i])))
        })
      )
    root.className = `wwx show-${want}`
    root.replaceChildren(now, want === 'hours' || want === 'both' ? hours() : '', want === 'days' || want === 'both' ? days() : '')
  }

  const load = async () => {
    const place = placeFor(ctx, s().place)
    if (!place) return draw()
    if (ctx.preview) {
      data = SAMPLE()
      ctx.state.ready()
      return draw()
    }
    try {
      const r = await ctx.fetch(forecastUrl(place.lat, place.lon, ctx.globals().units === 'imperial'), { ttl: 20 * 60_000 })
      data = r.json<Forecast>()
      ctx.state.ready()
      draw()
      if (r.stale) ctx.state.offline(r.fetchedAt)
    } catch (err) {
      if (data) return draw()
      throw err instanceof WidgetFetchError ? new Error(`Couldn’t get the weather: ${err.message}`) : err
    }
  }

  let stop = ctx.refresh(load)
  const restart = () => {
    stop()
    data = null
    stop = ctx.refresh(load)
  }
  let lastGlobals = JSON.stringify([ctx.globals().location, ctx.globals().units])
  ctx.bus.on(CH_GLOBALS, () => {
    const g = JSON.stringify([ctx.globals().location, ctx.globals().units])
    if (g !== lastGlobals) {
      lastGlobals = g
      restart()
    } else draw()
  })
  return {
    update: restart,
    resize: (_s, b) => {
      box = b
      draw()
    }
  }
}
