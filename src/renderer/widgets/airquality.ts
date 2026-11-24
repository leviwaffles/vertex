// Air quality and UV from Open-Meteo's air quality API (free, no key): the European or US index with
// its band, the main pollutants, and the UV index now and today's peak.
import { h } from '../common/dom'
import type { WidgetContext, WidgetHandle } from './api'
import { CH_GLOBALS } from './channels'
import { placeFor } from './lib-weather'
import './styles/info.css'

type S = { place: string; scale: 'european' | 'us' }
interface Air {
  current: { european_aqi: number; us_aqi: number; uv_index: number; pm2_5: number; pm10: number; nitrogen_dioxide: number; ozone: number }
  hourly?: { time: string[]; uv_index: number[] }
}

const EU = [
  [20, 'Good'],
  [40, 'Fair'],
  [60, 'Moderate'],
  [80, 'Poor'],
  [100, 'Very poor'],
  [Infinity, 'Extremely poor']
] as const
const US = [
  [50, 'Good'],
  [100, 'Moderate'],
  [150, 'Unhealthy for sensitive groups'],
  [200, 'Unhealthy'],
  [300, 'Very unhealthy'],
  [Infinity, 'Hazardous']
] as const

/** The index's band name and its position 0–5 (for the color). */
export function aqiBand(value: number, scale: 'european' | 'us'): { label: string; level: number } {
  const t = scale === 'us' ? US : EU
  const i = t.findIndex(([max]) => value <= max)
  return { label: t[i][1], level: i }
}

export function uvBand(uv: number): string {
  return uv < 3 ? 'Low' : uv < 6 ? 'Moderate' : uv < 8 ? 'High' : uv < 11 ? 'Very high' : 'Extreme'
}

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.waq')
  ctx.el.append(root)
  let data: Air | null = null
  const s = () => ctx.settings as S

  const draw = () => {
    const place = placeFor(ctx, s().place)
    if (!place) {
      root.replaceChildren()
      ctx.state.empty('Set your location in Settings › New Tab, or pick a city in this widget’s settings')
      return
    }
    if (!data) return
    const c = data.current
    const v = s().scale === 'us' ? c.us_aqi : c.european_aqi
    const band = aqiBand(v, s().scale)
    // forecast_days=1 in the place's own time zone: the hourly values are today's there.
    const peak = data.hourly?.uv_index.length ? Math.max(0, ...data.hourly.uv_index.filter((x) => typeof x === 'number')) : c.uv_index
    root.replaceChildren(
      h('div.aqmain', h(`span.aqv.l${band.level}`, String(Math.round(v))), h('div', h('div.aqb', band.label), h('div.wk-sub', `${s().scale === 'us' ? 'US' : 'European'} AQI · ${place.label} · UV ${c.uv_index.toFixed(1)}`))),
      h('div.aqrow', h('div.aqi', h('span.wk-sub', 'UV now'), h('b', `${c.uv_index.toFixed(1)} `), h('span.wk-sub', uvBand(c.uv_index))), h('div.aqi', h('span.wk-sub', 'UV peak today'), h('b', `${peak.toFixed(1)} `), h('span.wk-sub', uvBand(peak)))),
      h('div.aqpol.wk-sub', `PM2.5 ${Math.round(c.pm2_5)} · PM10 ${Math.round(c.pm10)} · NO₂ ${Math.round(c.nitrogen_dioxide)} · O₃ ${Math.round(c.ozone)} µg/m³`)
    )
  }

  const load = async () => {
    const place = placeFor(ctx, s().place)
    if (!place) return draw()
    if (ctx.preview) {
      data = { current: { european_aqi: 27, us_aqi: 41, uv_index: 2.4, pm2_5: 8, pm10: 14, nitrogen_dioxide: 18, ozone: 52 } }
      ctx.state.ready()
      return draw()
    }
    const p = new URLSearchParams({ latitude: place.lat.toFixed(3), longitude: place.lon.toFixed(3), current: 'european_aqi,us_aqi,uv_index,pm2_5,pm10,nitrogen_dioxide,ozone', hourly: 'uv_index', forecast_days: '1', timezone: 'auto' })
    const r = await ctx.fetch(`https://air-quality-api.open-meteo.com/v1/air-quality?${p}`, { ttl: 30 * 60_000 })
    data = r.json<Air>()
    ctx.state.ready()
    draw()
    if (r.stale) ctx.state.offline(r.fetchedAt)
  }
  let stop = ctx.refresh(load)
  ctx.bus.on(CH_GLOBALS, () => draw())
  return {
    update: () => {
      stop()
      data = null
      stop = ctx.refresh(load)
    }
  }
}
