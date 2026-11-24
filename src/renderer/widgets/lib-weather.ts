// Shared by Weather and Air quality: which place to use, WMO weather codes in words, and small weather
// symbols drawn as SVG in the theme's colors (no icon files, nothing loaded from the web).
import { cityById } from '@shared/widgets/cities'
import type { WidgetContext } from './api'

export interface Place {
  label: string
  lat: number
  lon: number
}

/** The widget's place: a bundled city, or the location from Settings › New Tab (null if unset). */
export function placeFor(ctx: WidgetContext, setting: string): Place | null {
  if (setting !== 'global') {
    const c = cityById(setting)
    if (c) return { label: c.label, lat: c.lat, lon: c.lon }
  }
  const l = ctx.globals().location
  if (l.label) return { label: l.label.split(',')[0], lat: l.lat, lon: l.lon }
  return ctx.preview ? { label: 'London', lat: 51.51, lon: -0.13 } : null
}

export type Sky = 'clear' | 'partly' | 'cloudy' | 'fog' | 'drizzle' | 'rain' | 'snow' | 'storm'

/** WMO weather interpretation codes (as Open-Meteo returns them) → words and a symbol. */
export function describeCode(code: number): { text: string; sky: Sky } {
  if (code === 0) return { text: 'Clear', sky: 'clear' }
  if (code === 1) return { text: 'Mostly clear', sky: 'partly' }
  if (code === 2) return { text: 'Partly cloudy', sky: 'partly' }
  if (code === 3) return { text: 'Overcast', sky: 'cloudy' }
  if (code === 45 || code === 48) return { text: 'Fog', sky: 'fog' }
  if (code >= 51 && code <= 57) return { text: code >= 56 ? 'Freezing drizzle' : 'Drizzle', sky: 'drizzle' }
  if (code >= 61 && code <= 67) return { text: code >= 66 ? 'Freezing rain' : code === 65 ? 'Heavy rain' : code === 61 ? 'Light rain' : 'Rain', sky: 'rain' }
  if (code >= 71 && code <= 77) return { text: code === 75 ? 'Heavy snow' : code === 77 ? 'Snow grains' : 'Snow', sky: 'snow' }
  if (code >= 80 && code <= 82) return { text: code === 82 ? 'Violent showers' : 'Showers', sky: 'rain' }
  if (code === 85 || code === 86) return { text: 'Snow showers', sky: 'snow' }
  if (code >= 95) return { text: code === 95 ? 'Thunderstorm' : 'Thunderstorm with hail', sky: 'storm' }
  return { text: 'Unknown', sky: 'cloudy' }
}

const CLOUD = '<path d="M7 18h10.5a3.5 3.5 0 0 0 .4-6.98A5 5 0 0 0 8.1 10.2 4 4 0 0 0 7 18z" class="cl"/>'
const SUN = (cx: number, cy: number, r: number) =>
  `<g class="sn"><circle cx="${cx}" cy="${cy}" r="${r}"/>${[0, 45, 90, 135, 180, 225, 270, 315].map((a) => { const t = (a * Math.PI) / 180; return `<line x1="${(cx + Math.cos(t) * (r + 1.6)).toFixed(1)}" y1="${(cy + Math.sin(t) * (r + 1.6)).toFixed(1)}" x2="${(cx + Math.cos(t) * (r + 3.2)).toFixed(1)}" y2="${(cy + Math.sin(t) * (r + 3.2)).toFixed(1)}"/>` }).join('')}</g>`
const MOON = '<path class="mn" d="M15 4.5a6.5 6.5 0 1 0 5 10.6A7 7 0 0 1 15 4.5z"/>'

/** A weather symbol (24×24) for a sky; `night` swaps the sun for a moon. Colors come from CSS. */
export function skyIcon(sky: Sky, night = false): string {
  const body = (() => {
    switch (sky) {
      case 'clear':
        return night ? MOON : SUN(12, 12, 4.2)
      case 'partly':
        return (night ? '<g transform="translate(-4 -3) scale(.8)">' + MOON + '</g>' : SUN(9, 8, 3)) + CLOUD
      case 'cloudy':
        return CLOUD
      case 'fog':
        return '<g class="fg"><line x1="4" y1="9" x2="20" y2="9"/><line x1="6" y1="13" x2="18" y2="13"/><line x1="4" y1="17" x2="20" y2="17"/></g>'
      case 'drizzle':
        return CLOUD.replace('M7 18', 'M7 15').replace('a3.5 3.5 0 0 0 .4-6.98A5 5 0 0 0 8.1 10.2 4 4 0 0 0 7 18z', 'a3.5 3.5 0 0 0 .4-6.98A5 5 0 0 0 8.1 7.2 4 4 0 0 0 7 15z') + '<g class="rn"><line x1="9" y1="18" x2="8.6" y2="19.5"/><line x1="14" y1="18" x2="13.6" y2="19.5"/></g>'
      case 'rain':
        return CLOUD.replace('M7 18', 'M7 15').replace('a3.5 3.5 0 0 0 .4-6.98A5 5 0 0 0 8.1 10.2 4 4 0 0 0 7 18z', 'a3.5 3.5 0 0 0 .4-6.98A5 5 0 0 0 8.1 7.2 4 4 0 0 0 7 15z') + '<g class="rn"><line x1="8" y1="17.5" x2="7" y2="21"/><line x1="12" y1="17.5" x2="11" y2="21"/><line x1="16" y1="17.5" x2="15" y2="21"/></g>'
      case 'snow':
        return CLOUD.replace('M7 18', 'M7 15').replace('a3.5 3.5 0 0 0 .4-6.98A5 5 0 0 0 8.1 10.2 4 4 0 0 0 7 18z', 'a3.5 3.5 0 0 0 .4-6.98A5 5 0 0 0 8.1 7.2 4 4 0 0 0 7 15z') + '<g class="sw"><circle cx="8" cy="19" r="1"/><circle cx="12" cy="20.5" r="1"/><circle cx="16" cy="19" r="1"/></g>'
      case 'storm':
        return CLOUD.replace('M7 18', 'M7 15').replace('a3.5 3.5 0 0 0 .4-6.98A5 5 0 0 0 8.1 10.2 4 4 0 0 0 7 18z', 'a3.5 3.5 0 0 0 .4-6.98A5 5 0 0 0 8.1 7.2 4 4 0 0 0 7 15z') + '<path class="bt" d="M12.5 15.5l-2 3.5h3l-2 3.5"/>'
    }
  })()
  return `<svg class="wx ${sky}" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`
}

/** Temperature in the user's units (Open-Meteo is asked for them directly). */
export const deg = (t: number): string => `${Math.round(t)}°`
