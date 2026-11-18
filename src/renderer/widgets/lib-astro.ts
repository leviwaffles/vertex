// Sun and moon, worked out locally (no API): sunrise, sunset and solar noon from the NOAA solar
// position equations, the sun's altitude through the day, and the moon's phase from its mean
// synodic cycle. Accurate to about a minute for the sun and a few hours for the moon phase, which is
// plenty for a widget. Pure functions, unit-tested.

const RAD = Math.PI / 180
const DAY = 86400_000

function julian(ms: number): number {
  return ms / DAY + 2440587.5
}

/** Solar declination (degrees) and equation of time (minutes) at a moment. */
function solar(ms: number): { decl: number; eqTime: number } {
  const t = (julian(ms) - 2451545) / 36525
  const L0 = (280.46646 + t * (36000.76983 + t * 0.0003032)) % 360
  const M = 357.52911 + t * (35999.05029 - 0.0001537 * t)
  const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t)
  const C = Math.sin(M * RAD) * (1.914602 - t * (0.004817 + 0.000014 * t)) + Math.sin(2 * M * RAD) * (0.019993 - 0.000101 * t) + Math.sin(3 * M * RAD) * 0.000289
  const trueLong = L0 + C
  const omega = 125.04 - 1934.136 * t
  const lambda = trueLong - 0.00569 - 0.00478 * Math.sin(omega * RAD)
  const eps0 = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60
  const eps = eps0 + 0.00256 * Math.cos(omega * RAD)
  const decl = Math.asin(Math.sin(eps * RAD) * Math.sin(lambda * RAD)) / RAD
  const y = Math.tan((eps / 2) * RAD) ** 2
  const eqTime =
    (4 / RAD) *
    (y * Math.sin(2 * L0 * RAD) - 2 * e * Math.sin(M * RAD) + 4 * e * y * Math.sin(M * RAD) * Math.cos(2 * L0 * RAD) - 0.5 * y * y * Math.sin(4 * L0 * RAD) - 1.25 * e * e * Math.sin(2 * M * RAD))
  return { decl, eqTime }
}

export interface SunDay {
  /** null when the sun doesn't rise or set that day (polar day / night). */
  sunrise: Date | null
  sunset: Date | null
  noon: Date
  /** 'day' | 'night' when the sun stays up or down all day. */
  polar: 'day' | 'night' | null
}

/** Sunrise, sunset and solar noon for the local calendar day containing `date`. */
export function sunDay(date: Date, lat: number, lon: number): SunDay {
  // Start from UTC midnight of the date's calendar day as seen at this longitude, refine once.
  const base = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())
  let noonMs = base + (720 - 4 * lon) * 60_000
  let s = solar(noonMs)
  noonMs = base + (720 - 4 * lon - s.eqTime) * 60_000
  s = solar(noonMs)
  const cosH = (Math.cos(90.833 * RAD) - Math.sin(lat * RAD) * Math.sin(s.decl * RAD)) / (Math.cos(lat * RAD) * Math.cos(s.decl * RAD))
  const noon = new Date(noonMs)
  if (cosH > 1) return { sunrise: null, sunset: null, noon, polar: 'night' }
  if (cosH < -1) return { sunrise: null, sunset: null, noon, polar: 'day' }
  const H = Math.acos(cosH) / RAD // degrees
  return { sunrise: new Date(noonMs - H * 4 * 60_000), sunset: new Date(noonMs + H * 4 * 60_000), noon, polar: null }
}

/** The sun's altitude above the horizon (degrees) at a moment and place. */
export function sunAltitude(date: Date, lat: number, lon: number): number {
  const ms = date.getTime()
  const { decl, eqTime } = solar(ms)
  const utcMin = (ms % DAY) / 60_000
  const trueSolarMin = (((utcMin + eqTime + 4 * lon) % 1440) + 1440) % 1440
  const ha = trueSolarMin / 4 - 180
  const cosZ = Math.sin(lat * RAD) * Math.sin(decl * RAD) + Math.cos(lat * RAD) * Math.cos(decl * RAD) * Math.cos(ha * RAD)
  return 90 - Math.acos(Math.max(-1, Math.min(1, cosZ))) / RAD
}

const SYNODIC = 29.530588853
const NEW_MOON = Date.UTC(2000, 0, 6, 18, 14) // a known new moon

export interface MoonPhase {
  /** 0 = new, 0.25 = first quarter, 0.5 = full, 0.75 = last quarter. */
  phase: number
  /** Lit fraction 0–1. */
  illumination: number
  name: string
  /** Age in days since new moon. */
  age: number
  /** Next full and new moon. */
  nextFull: Date
  nextNew: Date
}

export function moonPhase(date: Date): MoonPhase {
  const days = (date.getTime() - NEW_MOON) / DAY
  const age = ((days % SYNODIC) + SYNODIC) % SYNODIC
  const phase = age / SYNODIC
  const illumination = (1 - Math.cos(2 * Math.PI * phase)) / 2
  const names = ['New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent']
  const near = (p: number) => Math.abs(phase - p) < 0.034 || Math.abs(phase - p - 1) < 0.034
  const name = near(0) ? names[0] : near(0.25) ? names[2] : near(0.5) ? names[4] : near(0.75) ? names[6] : phase < 0.25 ? names[1] : phase < 0.5 ? names[3] : phase < 0.75 ? names[5] : names[7]
  const untilFull = ((0.5 - phase + 1) % 1) * SYNODIC
  const untilNew = ((1 - phase) % 1) * SYNODIC
  return { phase, illumination, name, age, nextFull: new Date(date.getTime() + untilFull * DAY), nextNew: new Date(date.getTime() + (untilNew || SYNODIC) * DAY) }
}

/** SVG path for the lit part of the moon (radius r, centered at 0,0), for a phase 0–1. */
export function moonPath(phase: number, r: number): string {
  // The terminator is an ellipse whose x-radius follows cos(2πφ).
  const k = Math.cos(2 * Math.PI * phase) * r
  const waxing = phase < 0.5
  const outer = waxing ? 1 : 0
  // Back from the bottom to the top along the terminator: through the lit side for a crescent, the
  // dark side for a gibbous moon.
  const inner = k > 0 !== waxing ? 1 : 0
  return `M0 ${-r} A${r} ${r} 0 0 ${outer} 0 ${r} A${Math.abs(k)} ${r} 0 0 ${inner} 0 ${-r}Z`
}
