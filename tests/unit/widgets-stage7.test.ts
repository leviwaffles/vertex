import { describe, expect, it } from 'vitest'
import { CATALOG, widgetDef } from '../../src/shared/widgets/catalog'
import { defaultsFor, validateSettings } from '../../src/shared/widgets/schema'
import { availableStarters } from '../../src/shared/widgets/starters'
import { evaluate, formatResult } from '../../src/renderer/widgets/lib-calc'
import { convertUnit, CATEGORIES } from '../../src/renderer/widgets/lib-units'
import { detectPitch, midiToHz, noteOf } from '../../src/renderer/widgets/lib-pitch'
import { mergeFeeds, plainText, safeLink } from '../../src/renderer/widgets/lib-feed'
import { QUOTES } from '../../src/renderer/widgets/lib-quotes'
import { WORDS, wordFor } from '../../src/renderer/widgets/lib-words'
import { describeCode, skyIcon } from '../../src/renderer/widgets/lib-weather'
import { forecastUrl, nextHours, type Forecast } from '../../src/renderer/widgets/weather'
import { aqiBand, uvBand } from '../../src/renderer/widgets/airquality'
import { parseLines, pickIndex } from '../../src/renderer/widgets/dailyline'
import { otdUrl } from '../../src/renderer/widgets/onthisday'
import { convert } from '../../src/renderer/widgets/currency'
import { cleanWord } from '../../src/renderer/widgets/dictionary'
import { formatColor, hexToHsl, wcag } from '../../src/renderer/widgets/colortool'
import { password, passphrase, randInt } from '../../src/renderer/widgets/generators'
import { CASES, counts } from '../../src/renderer/widgets/texttools'
import { rate } from '../../src/renderer/widgets/sysmon'
import { tapTempo } from '../../src/renderer/widgets/metronome'
import { noise } from '../../src/renderer/widgets/ambient'
import { cpuPercent, parseNetstat } from '../../src/main/widgets/sysinfo'

describe('catalog: stage 7', () => {
  const types = ['weather', 'airquality', 'feed', 'dailyline', 'wordofday', 'onthisday', 'currency', 'dictionary', 'calculator', 'units', 'colortool', 'generators', 'texttools', 'sysmon', 'metronome', 'tuner', 'ambient', 'media']
  it('has every Info and Tools widget with valid defaults', () => {
    for (const t of types) {
      const d = widgetDef(t)
      expect(d, t).toBeTruthy()
      expect(validateSettings(d!.settings, defaultsFor(d!.settings))).toEqual(defaultsFor(d!.settings))
    }
    expect(new Set(CATALOG.map((d) => d.type)).size).toBe(CATALOG.length)
  })
  it('declares what each one reaches', () => {
    expect(widgetDef('weather')!.hosts).toEqual(['api.open-meteo.com'])
    expect(widgetDef('currency')!.hosts).toEqual(['api.frankfurter.dev'])
    expect(widgetDef('sysmon')!.permissions).toEqual(['system'])
    expect(widgetDef('tuner')!.permissions).toEqual(['microphone'])
    expect(widgetDef('media')!.permissions).toEqual(['tabs'])
    for (const t of ['calculator', 'units', 'colortool', 'generators', 'texttools', 'metronome', 'ambient', 'wordofday']) expect(widgetDef(t)!.permissions, t).toEqual([])
  })
  it('every starter board is available now', () => {
    expect(availableStarters().map((s) => s.id).sort()).toEqual(['dashboard', 'focus', 'launcher', 'minimal', 'student', 'studio'])
  })
})

describe('calculator', () => {
  it('follows precedence, powers and parentheses', () => {
    expect(evaluate('2+3*4')).toBe(14)
    expect(evaluate('(2+3)*4')).toBe(20)
    expect(evaluate('2^3^2')).toBe(512)
    expect(evaluate('-2^2')).toBe(-4)
    expect(evaluate('10÷4')).toBe(2.5)
    expect(evaluate('7−10')).toBe(-3)
    expect(evaluate('2(3+1)')).toBe(8)
    expect(evaluate('2pi')).toBeCloseTo(2 * Math.PI)
    expect(evaluate('5!')).toBe(120)
    expect(evaluate('2^-1')).toBe(0.5)
    expect(evaluate('-3!')).toBe(-6)
    expect(evaluate('50%')).toBe(0.5)
    expect(evaluate('1.5e3+1')).toBe(1501)
  })
  it('does functions in degrees or radians', () => {
    expect(evaluate('sin(30)')).toBeCloseTo(0.5)
    expect(evaluate('cos(pi)', 'rad')).toBeCloseTo(-1)
    expect(evaluate('sqrt(16)+log(1000)+ln(e)')).toBeCloseTo(8)
    expect(evaluate('asin(1)')).toBeCloseTo(90)
  })
  it('refuses bad input instead of running it', () => {
    expect(() => evaluate('1/0')).toThrow(/divide by zero/)
    expect(() => evaluate('alert(1)')).toThrow(/Unknown/)
    expect(() => evaluate('2+')).toThrow()
    expect(() => evaluate('(1')).toThrow(/Missing/)
    expect(() => evaluate('constructor')).toThrow()
    expect(() => evaluate('2.5!')).toThrow(/whole number/)
  })
  it('shows clean results', () => {
    expect(formatResult(0.1 + 0.2)).toBe('0.3')
    expect(formatResult(1 / 3)).toBe('0.333333333333')
    expect(formatResult(1e20)).toBe('1e+20')
    expect(formatResult(Infinity)).toBe('∞')
  })
})

describe('units', () => {
  it('converts lengths, weights, volumes and temperatures', () => {
    expect(convertUnit(1, 'length', 'mi', 'km')).toBeCloseTo(1.609344)
    expect(convertUnit(12, 'length', 'in', 'ft')).toBeCloseTo(1)
    expect(convertUnit(1, 'mass', 'lb', 'g')).toBeCloseTo(453.59237)
    expect(convertUnit(100, 'temp', 'c', 'f')).toBeCloseTo(212)
    expect(convertUnit(-40, 'temp', 'f', 'c')).toBeCloseTo(-40)
    expect(convertUnit(0, 'temp', 'c', 'k')).toBeCloseTo(273.15)
    expect(convertUnit(1, 'volume', 'gal', 'l')).toBeCloseTo(3.785411784)
    expect(convertUnit(1, 'data', 'gib', 'mb')).toBeCloseTo(1073.741824)
    expect(convertUnit(100, 'speed', 'kmh', 'ms')).toBeCloseTo(27.7778, 3)
    expect(convertUnit(1, 'nope', 'a', 'b')).toBeNull()
  })
  it('every category round-trips', () => {
    for (const c of CATEGORIES) for (const u of c.units) expect(convertUnit(convertUnit(7, c.id, u.id, c.units[0].id)!, c.id, c.units[0].id, u.id)!, `${c.id}:${u.id}`).toBeCloseTo(7)
  })
})

describe('tuner pitch detection', () => {
  const tone = (hz: number, rate = 48000, n = 4096, harmonics = false) => {
    const b = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const t = i / rate
      b[i] = 0.5 * Math.sin(2 * Math.PI * hz * t) + (harmonics ? 0.3 * Math.sin(4 * Math.PI * hz * t) + 0.2 * Math.sin(6 * Math.PI * hz * t) : 0)
    }
    return b
  }
  it('finds the pitch of pure and rich tones within a few cents', () => {
    for (const hz of [82.41, 110, 196, 440, 659.26]) {
      const got = detectPitch(tone(hz, 48000, 4096, hz < 300), 48000)!
      expect(Math.abs(1200 * Math.log2(got / hz)), `${hz}`).toBeLessThan(5)
    }
  })
  it('stays quiet on silence and noise', () => {
    expect(detectPitch(new Float32Array(4096), 48000)).toBeNull()
    const n = new Float32Array(4096)
    let x = 1
    for (let i = 0; i < n.length; i++) n[i] = (((x = (x * 1103515245 + 12345) % 2 ** 31) / 2 ** 31) * 2 - 1) * 0.5
    expect(detectPitch(n, 48000)).toBeNull()
  })
  it('names notes and cents', () => {
    expect(noteOf(440)).toMatchObject({ name: 'A', octave: 4, cents: 0 })
    expect(noteOf(261.63)).toMatchObject({ name: 'C', octave: 4 })
    expect(noteOf(277.18, 440, 'flats').name).toBe('D♭')
    expect(noteOf(445).cents).toBe(20)
    expect(noteOf(442, 442).cents).toBe(0)
    expect(midiToHz(60)).toBeCloseTo(261.63, 1)
  })
})

describe('feeds and lines', () => {
  it('turns HTML into plain text', () => {
    expect(plainText('<p>Hello <b>world</b> &amp; friends&#33; &#x2014; ok</p><script>bad()</script>')).toBe('Hello world & friends! — ok')
    expect(plainText('a'.repeat(50), 10)).toBe('aaaaaaaaa…')
  })
  it('keeps only web links', () => {
    expect(safeLink('/post/1', 'https://blog.example/feed')).toBe('https://blog.example/post/1')
    expect(safeLink('javascript:alert(1)', 'https://x.y/')).toBe('')
    expect(safeLink('data:text/html,hi', 'https://x.y/')).toBe('')
  })
  it('merges feeds newest first without duplicates', () => {
    const a = { id: 'a', title: 'A', link: 'https://x/a', date: 3, summary: '', source: 'X' }
    const b = { id: 'b', title: 'B', link: 'https://x/b', date: 5, summary: '', source: 'X' }
    const dup = { ...a, source: 'Y' }
    expect(mergeFeeds([[a], [b, dup]], 10).map((x) => x.id)).toEqual(['b', 'a'])
    expect(mergeFeeds([[a, b]], 1)).toHaveLength(1)
  })
  it('reads your own lines with authors', () => {
    expect(parseLines('Stay curious — Ada\n“Plain line”\n\nSecond -- Bo')).toEqual([{ text: 'Stay curious', by: 'Ada' }, { text: 'Plain line', by: '' }, { text: 'Second', by: 'Bo' }])
  })
  it('picks the same line all day', () => {
    const d1 = new Date(2026, 10, 24, 8)
    const d2 = new Date(2026, 10, 24, 22)
    expect(pickIndex(50, 'day', d1)).toBe(pickIndex(50, 'day', d2))
    expect(pickIndex(50, 'day', d1)).not.toBe(pickIndex(50, 'day', new Date(2026, 10, 25)))
    expect(pickIndex(10, 'tab', d1, 0.95)).toBe(9)
  })
  it('built-in quotes and words are complete', () => {
    expect(QUOTES.length).toBeGreaterThan(50)
    for (const q of QUOTES) expect(q.text && q.by, q.text).toBeTruthy()
    expect(new Set(WORDS.map((w) => w.word)).size).toBe(WORDS.length)
    // A year of days visits every word.
    const seen = new Set(Array.from({ length: WORDS.length }, (_, i) => wordFor(new Date(2026, 0, 1 + i)).word))
    expect(seen.size).toBe(WORDS.length)
    expect(wordFor(new Date(2026, 5, 1, 1)).word).toBe(wordFor(new Date(2026, 5, 1, 23)).word)
  })
})

describe('weather, air, on this day, currency, dictionary', () => {
  it('describes weather codes', () => {
    expect(describeCode(0)).toEqual({ text: 'Clear', sky: 'clear' })
    expect(describeCode(63).sky).toBe('rain')
    expect(describeCode(75).text).toBe('Heavy snow')
    expect(describeCode(96).sky).toBe('storm')
    expect(skyIcon('clear', true)).toContain('class="mn"')
  })
  it('asks Open-Meteo in the right units', () => {
    expect(forecastUrl(52.52, 13.41, false)).toMatch(/^https:\/\/api\.open-meteo\.com\/v1\/forecast\?latitude=52\.520&longitude=13\.410&/)
    expect(forecastUrl(1, 2, true)).toContain('temperature_unit=fahrenheit')
    expect(forecastUrl(1, 2, false)).not.toContain('fahrenheit')
  })
  it('takes the hours from now', () => {
    const f = { current: { time: '2026-11-24T10:15' }, hourly: { time: ['2026-11-24T09:00', '2026-11-24T10:00', '2026-11-24T11:00'], temperature_2m: [1, 2, 3], weather_code: [0, 1, 2], precipitation_probability: [0, 10, 20], is_day: [1, 1, 1] } } as unknown as Forecast
    expect(nextHours(f, 2).map((x) => x.t)).toEqual([2, 3])
  })
  it('bands air quality and UV', () => {
    expect(aqiBand(15, 'european').label).toBe('Good')
    expect(aqiBand(85, 'european').label).toBe('Very poor')
    expect(aqiBand(120, 'us')).toEqual({ label: 'Unhealthy for sensitive groups', level: 2 })
    expect(uvBand(7)).toBe('High')
  })
  it('builds the On this day address', () => {
    expect(otdUrl('selected', new Date(2026, 0, 5))).toBe('https://api.wikimedia.org/feed/v1/wikipedia/en/onthisday/selected/01/05')
  })
  it('converts through EUR rates', () => {
    const r = { USD: 1.1, GBP: 0.85 }
    expect(convert(100, 'EUR', 'USD', r)).toBeCloseTo(110)
    expect(convert(110, 'USD', 'EUR', r)).toBeCloseTo(100)
    expect(convert(85, 'GBP', 'USD', r)).toBeCloseTo(110)
    expect(convert(1, 'XXX', 'USD', r)).toBeNull()
  })
  it('accepts only plain words to look up', () => {
    expect(cleanWord('  Serendipity ')).toBe('serendipity')
    expect(cleanWord("o'clock")).toBe("o'clock")
    expect(cleanWord('../etc')).toBe('')
    expect(cleanWord('a?b=c')).toBe('')
  })
})

describe('tools', () => {
  it('formats colors and contrast verdicts', () => {
    expect(formatColor('#3366cc', 'hex')).toBe('#3366CC')
    expect(formatColor('#3366CC', 'rgb')).toBe('rgb(51, 102, 204)')
    expect(hexToHsl('#FF0000')).toEqual({ h: 0, s: 100, l: 50 })
    expect(wcag(21)).toBe('AAA')
    expect(wcag(4.6)).toBe('AA')
    expect(wcag(3.2)).toBe('AA large text only')
    expect(wcag(2)).toBe('Fails')
  })
  it('makes strong, varied passwords', () => {
    for (let i = 0; i < 50; i++) {
      const p = password(16, true)
      expect(p).toHaveLength(16)
      expect(p).toMatch(/[a-z]/)
      expect(p).toMatch(/[A-Z]/)
      expect(p).toMatch(/[2-9]/)
      expect(p).toMatch(/[!#$%&*+\-=?@^_~]/)
      expect(p).not.toMatch(/[l1O0I]/)
    }
    expect(password(12, false)).not.toMatch(/[!#$%&*+\-=?@^_~]/)
    const pp = passphrase(5)
    expect(pp.text.split('-')).toHaveLength(6)
    expect(pp.bits).toBeGreaterThan(30)
  })
  it('random integers are in range and unbiased-ish', () => {
    const c = [0, 0, 0]
    for (let i = 0; i < 3000; i++) c[randInt(3)]++
    for (const n of c) expect(n).toBeGreaterThan(850)
    expect(randInt(1)).toBe(0)
  })
  it('counts text and changes case', () => {
    expect(counts('Hello there. How are you? Fine!\nOK')).toMatchObject({ words: 7, sentences: 4, lines: 2 })
    expect(counts('')).toMatchObject({ words: 0, chars: 0, lines: 0 })
    const c = (id: string, t: string) => CASES.find((x) => x.id === id)!.fn(t)
    expect(c('title', 'the quick brown fox')).toBe('The Quick Brown Fox')
    expect(c('sentence', 'HELLO THERE. how are you')).toBe('Hello there. How are you')
    expect(c('camel', 'make it Work now')).toBe('makeItWorkNow')
    expect(c('snake', 'Make it work')).toBe('make_it_work')
    expect(c('kebab', 'someCamelCase')).toBe('some-camel-case')
    expect(c('tidy', '  a   b  \n\n\n\nc')).toBe('a b\n\nc')
  })
  it('reads system numbers', () => {
    expect(cpuPercent({ idle: 100, total: 200 }, { idle: 150, total: 400 })).toBe(75)
    expect(cpuPercent({ idle: 1, total: 1 }, { idle: 1, total: 1 })).toBe(0)
    expect(parseNetstat('Interface Statistics\n\n                           Received            Sent\n\nBytes                    3920523874      291052893\nUnicast packets             4102313        1950283')).toEqual({ rx: 3920523874, tx: 291052893 })
    expect(parseNetstat('nothing')).toBeNull()
    expect(rate(500)).toBe('500 B/s')
    expect(rate(5 * 1024 * 1024)).toBe('5.0 MB/s')
  })
  it('taps out a tempo', () => {
    expect(tapTempo([0, 500, 1000, 1500])).toBe(120)
    expect(tapTempo([0, 5000, 5600])).toBe(100)
    expect(tapTempo([0])).toBeNull()
  })
  it('makes noise of each color without clipping', () => {
    for (const c of ['white', 'pink', 'brown'] as const) {
      const b = noise(new Float32Array(48000), c)
      const peak = Math.max(...b.map(Math.abs))
      expect(peak, c).toBeGreaterThan(0.05)
      expect(peak, c).toBeLessThanOrEqual(1)
    }
  })
})
