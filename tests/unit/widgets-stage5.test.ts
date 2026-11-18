import { describe, expect, it } from 'vitest'
import { clockText, dayOfYear, duration, hm, isoWeek, offsetLabel, offsetMinutes, parseLocal, partsIn, timeInWords, weekNumber } from '../../src/renderer/widgets/lib-time'
import { moonPath, moonPhase, sunAltitude, sunDay } from '../../src/renderer/widgets/lib-astro'
import { eventsBetween } from '../../src/renderer/widgets/lib-ics'
import { keywordTarget } from '../../src/renderer/widgets/search'
import { presetsOf } from '../../src/renderer/widgets/timer'
import { sitesOf } from '../../src/renderer/widgets/pomodoro'
import { spans, fraction } from '../../src/renderer/widgets/progress'
import { describe as countdownText } from '../../src/renderer/widgets/countdown'
import { compact } from '../../src/renderer/widgets/lib-ui'
import { CATALOG, widgetDef } from '../../src/shared/widgets/catalog'
import { defaultsFor, validateSettings, coerceField } from '../../src/shared/widgets/schema'
import { CITIES } from '../../src/shared/widgets/cities'

describe('time helpers', () => {
  it('reads wall-clock time in other zones', () => {
    const t = new Date(Date.UTC(2026, 10, 18, 12, 0, 0))
    expect(partsIn(t, 'Asia/Tokyo')).toMatchObject({ h: 21, m: 0, d: 18 })
    expect(partsIn(t, 'America/New_York')).toMatchObject({ h: 7, d: 18 })
    expect(partsIn(t, 'Pacific/Auckland')).toMatchObject({ h: 1, d: 19 })
    expect(offsetMinutes(t, 'Asia/Kolkata')).toBe(330)
    expect(offsetMinutes(t, 'America/New_York')).toBe(-300)
    // Daylight saving: New York in July is UTC−4.
    expect(offsetMinutes(new Date(Date.UTC(2026, 6, 1, 12)), 'America/New_York')).toBe(-240)
  })
  it('labels the difference from here', () => {
    const t = new Date()
    expect(offsetLabel(t, 'local')).toBe('Same time')
    expect(offsetLabel(t, Intl.DateTimeFormat().resolvedOptions().timeZone)).toBe('Same time')
  })
  it('every bundled city has a valid time zone', () => {
    for (const c of CITIES) expect(() => partsIn(new Date(), c.tz), c.tz).not.toThrow()
  })
  it('formats hours', () => {
    expect(hm(0, 5, false)).toEqual({ text: '12:05', ampm: 'AM' })
    expect(hm(13, 5, false)).toEqual({ text: '1:05', ampm: 'PM' })
    expect(hm(9, 5, true)).toEqual({ text: '09:05', ampm: '' })
  })
  it('says the time in words', () => {
    expect(timeInWords(9, 15)).toBe('quarter past nine')
    expect(timeInWords(9, 30)).toBe('half past nine')
    expect(timeInWords(9, 35)).toBe('twenty-five to ten')
    expect(timeInWords(9, 45)).toBe('quarter to ten')
    expect(timeInWords(21, 0)).toBe('nine o’clock')
    expect(timeInWords(0, 0)).toBe('midnight')
    expect(timeInWords(12, 0)).toBe('noon')
    expect(timeInWords(11, 58)).toBe('two minutes to twelve')
    expect(timeInWords(3, 1)).toBe('one minute past three')
  })
  it('counts weeks and days', () => {
    expect(isoWeek(new Date(2026, 0, 1))).toBe(1) // Thursday
    expect(isoWeek(new Date(2027, 0, 1))).toBe(53) // Friday, last ISO week of 2026
    expect(isoWeek(new Date(2026, 10, 18))).toBe(47)
    expect(weekNumber(new Date(2026, 0, 3), 'sunday')).toBe(1)
    expect(weekNumber(new Date(2026, 0, 4), 'sunday')).toBe(2)
    expect(dayOfYear(new Date(2026, 11, 31))).toBe(365)
    expect(dayOfYear(new Date(2028, 11, 31))).toBe(366)
  })
  it('formats durations and timers', () => {
    expect(duration(3_900_000)).toBe('1 h 05 min')
    expect(duration(42_000)).toBe('42 s')
    expect(clockText(25 * 60_000)).toBe('25:00')
    expect(clockText(59_001)).toBe('1:00')
    expect(clockText(3_725_000)).toBe('1:02:05')
    expect(clockText(42_350, true)).toBe('0:42.3')
  })
  it('parses local dates', () => {
    expect(parseLocal('2026-11-18')?.getDate()).toBe(18)
    expect(parseLocal('2026-11-18T09:30')?.getHours()).toBe(9)
    expect(parseLocal('nope')).toBeNull()
  })
})

describe('sun and moon', () => {
  it('London sunrise and sunset on the June solstice', () => {
    const d = sunDay(new Date(2026, 5, 21, 12), 51.5074, -0.1278)
    // About 03:43 and 20:21 UTC.
    const utcMin = (x: Date | null) => (x ? x.getUTCHours() * 60 + x.getUTCMinutes() : -1)
    expect(Math.abs(utcMin(d.sunrise) - (3 * 60 + 43))).toBeLessThanOrEqual(3)
    expect(Math.abs(utcMin(d.sunset) - (20 * 60 + 21))).toBeLessThanOrEqual(3)
  })
  it('polar day and night', () => {
    expect(sunDay(new Date(2026, 5, 21, 12), 78.22, 15.65).polar).toBe('day') // Longyearbyen, June
    expect(sunDay(new Date(2026, 11, 21, 12), 78.22, 15.65).polar).toBe('night')
  })
  it('the sun is up at noon and down at midnight in the tropics', () => {
    expect(sunAltitude(new Date(Date.UTC(2026, 2, 20, 12)), 0, 0)).toBeGreaterThan(80)
    expect(sunAltitude(new Date(Date.UTC(2026, 2, 20, 0)), 0, 0)).toBeLessThan(-80)
  })
  it('knows the full moon of 24 November 2026', () => {
    const m = moonPhase(new Date(Date.UTC(2026, 10, 24, 15)))
    expect(m.illumination).toBeGreaterThan(0.97)
    expect(m.name).toBe('Full moon')
    const n = moonPhase(new Date(Date.UTC(2026, 10, 9, 8)))
    expect(n.illumination).toBeLessThan(0.03)
  })
  it('names the in-between phases', () => {
    // 18 Nov 2026: nine days after new moon, about two-thirds lit.
    const m = moonPhase(new Date(Date.UTC(2026, 10, 18, 20)))
    expect(m.name).toBe('Waxing gibbous')
    expect(m.illumination).toBeGreaterThan(0.55)
    expect(moonPhase(new Date(Date.UTC(2026, 10, 12, 12))).name).toBe('Waxing crescent')
  })
  it('draws the lit part on the right side while waxing', () => {
    // A waxing gibbous terminator passes through the left half (negative x).
    const d = moonPath(0.31, 10)
    expect(d).toMatch(/^M0 -10 A10 10 0 0 1 0 10 A[0-9.]+ 10 0 0 1 0 -10Z$/)
    expect(moonPath(0.1, 10)).toMatch(/A[0-9.]+ 10 0 0 0 0 -10Z$/)
  })
})

describe('calendar feeds', () => {
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//test//EN',
    'BEGIN:VTIMEZONE',
    'TZID:Europe/Berlin',
    'BEGIN:STANDARD',
    'DTSTART:19701025T030000',
    'TZOFFSETFROM:+0200',
    'TZOFFSETTO:+0100',
    'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU',
    'END:STANDARD',
    'BEGIN:DAYLIGHT',
    'DTSTART:19700329T020000',
    'TZOFFSETFROM:+0100',
    'TZOFFSETTO:+0200',
    'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU',
    'END:DAYLIGHT',
    'END:VTIMEZONE',
    'BEGIN:VEVENT',
    'UID:weekly@test',
    'SUMMARY:Weekly sync',
    'DTSTART;TZID=Europe/Berlin:20261102T100000',
    'DTEND;TZID=Europe/Berlin:20261102T103000',
    'RRULE:FREQ=WEEKLY;COUNT=10',
    'EXDATE;TZID=Europe/Berlin:20261116T100000',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:weekly@test',
    'RECURRENCE-ID;TZID=Europe/Berlin:20261123T100000',
    'SUMMARY:Weekly sync (moved)',
    'DTSTART;TZID=Europe/Berlin:20261123T140000',
    'DTEND;TZID=Europe/Berlin:20261123T143000',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:allday@test',
    'SUMMARY:Holiday',
    'DTSTART;VALUE=DATE:20261120',
    'DTEND;VALUE=DATE:20261121',
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n')

  it('expands recurrences with exceptions, overrides and time zones', () => {
    const ev = eventsBetween(ics, new Date(Date.UTC(2026, 10, 10)), new Date(Date.UTC(2026, 11, 1)))
    const sync = ev.filter((e) => e.title.startsWith('Weekly sync'))
    // Nov 2 is before the window; Nov 16 is excluded; Nov 23 moved to 14:00 Berlin.
    expect(sync.map((e) => e.start.toISOString())).toEqual(['2026-11-09T09:00:00.000Z', '2026-11-23T13:00:00.000Z', '2026-11-30T09:00:00.000Z'].filter((x) => new Date(x) >= new Date(Date.UTC(2026, 10, 10))))
    expect(sync.find((e) => e.title.includes('moved'))).toBeTruthy()
    const hol = ev.find((e) => e.title === 'Holiday')!
    expect(hol.allDay).toBe(true)
  })
  it('rejects garbage', () => {
    expect(() => eventsBetween('not a calendar', new Date(), new Date())).toThrow()
  })
})

describe('widget logic', () => {
  it('search shortcuts', () => {
    expect(keywordTarget('yt cats', [])?.url).toBe('https://www.youtube.com/results?search_query=cats')
    expect(keywordTarget('w Ada Lovelace', [])?.name).toBe('Wikipedia')
    expect(keywordTarget('cats', [])).toBeNull()
    expect(keywordTarget('zz cats', [])).toBeNull()
    expect(keywordTarget('npm left-pad', [{ key: 'npm', url: 'https://www.npmjs.com/search?q=%s' }])?.url).toBe('https://www.npmjs.com/search?q=left-pad')
    expect(keywordTarget('evil x', [{ key: 'evil', url: 'javascript:alert(1)%s' }])).toBeNull()
  })
  it('timer presets and pomodoro sites', () => {
    expect(presetsOf('1, 5,10 25 5 -3 abc 99999')).toEqual([1, 5, 10, 25])
    expect(sitesOf('https://www.youtube.com/watch\nreddit.com, x.com\nnot a site\nlocalhost')).toEqual(['youtube.com', 'reddit.com', 'x.com'])
  })
  it('progress spans', () => {
    const now = new Date(2026, 10, 18, 12)
    const list = spans(now, { day: true, week: true, month: true, year: true, ranges: [{ label: 'Semester', from: '2026-09-01', to: '2026-12-18' }, { label: 'Bad', from: '2026-12-01', to: '2026-11-01' }], look: 'bars' }, 'monday')
    expect(list.map((s) => s.label)).toEqual(['Day', 'Week', 'November', '2026', 'Semester'])
    expect(fraction(now, list[0])).toBeCloseTo(0.5, 2)
    expect(list[1].start.getDay()).toBe(1)
  })
  it('countdown text', () => {
    expect(countdownText(3 * 86400_000 + 5000, 'auto')).toEqual({ big: '3', unit: 'days' })
    expect(countdownText(5 * 3600_000, 'auto')).toEqual({ big: '5', unit: 'hours' })
    expect(countdownText(90_000, 'auto')).toEqual({ big: '1', unit: 'minute' })
    expect(countdownText(86400_000 + 3600_000 + 60_000, 'full').big).toBe('1d 1h 1m')
  })
  it('compact numbers', () => {
    expect([950, 1234, 34_000, 1_500_000].map(compact)).toEqual(['950', '1.2k', '34k', '1.5M'])
  })
})

describe('catalog', () => {
  it('has every Stage 5 widget with valid defaults', () => {
    const want = ['clock', 'date', 'worldclock', 'calendar', 'agenda', 'countdown', 'timer', 'pomodoro', 'progress', 'sunmoon', 'search', 'pinned', 'bookmarks', 'recent', 'jumpback', 'opentabs', 'workspaces', 'downloads', 'privacy', 'receipt', 'usage', 'themeswitch', 'bgcontrols']
    for (const t of want) expect(widgetDef(t), t).toBeTruthy()
    expect(new Set(CATALOG.map((d) => d.type)).size).toBe(CATALOG.length)
    for (const d of CATALOG) {
      const def = defaultsFor(d.settings)
      expect(validateSettings(d.settings, def), d.type).toEqual(def)
      expect(d.size.min.w).toBeLessThanOrEqual(d.size.default.w)
      expect(d.size.default.w).toBeLessThanOrEqual(d.size.max.w)
    }
  })
  it('date fields', () => {
    const f = { key: 'when', label: 'When', type: 'date' as const, time: true, default: '' }
    expect(coerceField(f, '2026-11-18T09:30')).toBe('2026-11-18T09:30')
    expect(coerceField(f, '2026-11-18')).toBe('2026-11-18')
    expect(coerceField(f, '18/11/2026')).toBe('')
    expect(coerceField({ ...f, time: false }, '2026-11-18T09:30')).toBe('')
  })
})
