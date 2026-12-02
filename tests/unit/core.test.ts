import { describe, expect, it } from 'vitest'
import { contrast, ensureContrast, hexToOklch, oklchToHex, normalizeHex, onColor } from '@shared/color'
import { BUILTIN_PALETTES, BUILTIN_THEMES, defaultSettings, SETTINGS_VERSION } from '@shared/defaults'
import { resolveAccents, resolveTheme, isDark } from '@shared/theme'
import { normalizeSettings, setPath } from '@shared/settings'
import { encodeThemeCode, decodeThemeCode } from '@shared/themecode'
import { mulberry32, dailySeed } from '@shared/random'
import { bibleKeyword, classifyUrl, resolveInput, displayUrl } from '@shared/url'
import { eventToShortcut, normalizeShortcut, findConflicts } from '@shared/shortcuts'
import { generate } from '../../src/renderer/common/background'
import { ACCENT_ROLES } from '@shared/types'

describe('color', () => {
  it('computes WCAG contrast', () => {
    expect(contrast('#000000', '#FFFFFF')).toBeCloseTo(21, 0)
    expect(contrast('#FCFBF4', '#FCFBF4')).toBeCloseTo(1, 5)
  })
  it('round-trips OKLCH', () => {
    for (const c of ['#051436', '#C77398', '#6C8EBF', '#4F9A94', '#B8923F']) {
      const back = oklchToHex(hexToOklch(c))
      const d = parseInt(back.slice(1), 16) - parseInt(c.slice(1), 16)
      expect(Math.abs(d)).toBeLessThan(0x030303)
    }
  })
  it('lifts navy just enough to be readable on the dark background', () => {
    const bg = '#121210'
    expect(contrast('#051436', bg)).toBeLessThan(3)
    const lifted = ensureContrast('#051436', bg, 3)
    expect(contrast(lifted, bg)).toBeGreaterThanOrEqual(3)
    expect(contrast(lifted, bg)).toBeLessThan(4.5) // not over-corrected
  })
  it('leaves passing colors alone', () => {
    expect(ensureContrast('#D9826B', '#121210', 3)).toBe('#D9826B')
  })
  it('picks readable text on accents', () => {
    expect(onColor('#051436')).toBe('#FFFFFF')
    expect(onColor('#FCFBF4')).toBe('#000000')
  })
  it('normalizes hex', () => expect(normalizeHex('#abc')).toBe('#AABBCC'))
})

describe('accent system', () => {
  const vertex = BUILTIN_PALETTES[0]
  const tokens = BUILTIN_THEMES[0].light
  it('defaults match the spec', () => {
    expect(vertex.accents).toEqual(['#051436', '#6C8EBF', '#D9826B'])
    expect(BUILTIN_PALETTES).toHaveLength(4)
    expect(BUILTIN_THEMES).toHaveLength(6)
  })
  it('maps every role to its assigned accent', () => {
    const r = resolveAccents(vertex, tokens, false, true)
    for (const role of ACCENT_ROLES) expect(r.roles[role]).toBe(vertex.accents[vertex.roles[role] - 1])
  })
  it('single mode uses accent 1 for everything', () => {
    const r = resolveAccents({ ...vertex, mode: 'single' }, tokens, false, true)
    for (const role of ACCENT_ROLES) expect(r.roles[role]).toBe('#051436')
    expect(r.bgMix).toEqual([1, 0, 0])
  })
  it('workspace palette overrides the global one', () => {
    const s = defaultSettings()
    s.workspaces[0].paletteId = 'dusk'
    const t = resolveTheme(s, false)
    expect(t.accents.accents[0]).toBe('#8A4F7D')
  })
  it('all built-in themes keep text readable', () => {
    for (const th of BUILTIN_THEMES) {
      expect(contrast(th.light.text, th.light.background)).toBeGreaterThanOrEqual(4.5)
      expect(contrast(th.dark.text, th.dark.background)).toBeGreaterThanOrEqual(4.5)
      expect(contrast(th.light.textSecondary, th.light.background)).toBeGreaterThanOrEqual(4.5)
      expect(contrast(th.dark.textSecondary, th.dark.background)).toBeGreaterThanOrEqual(4.5)
    }
  })
  it('scheduled mode handles overnight ranges', () => {
    const s = defaultSettings()
    s.appearance.mode = 'scheduled'
    expect(isDark(s, false, new Date('2026-01-01T22:00:00'))).toBe(true)
    expect(isDark(s, false, new Date('2026-01-01T06:00:00'))).toBe(true)
    expect(isDark(s, false, new Date('2026-01-01T12:00:00'))).toBe(false)
  })
})

describe('settings', () => {
  it('loads garbage as defaults', () => {
    expect(normalizeSettings('nope')).toEqual(defaultSettings())
    expect(normalizeSettings({ layout: { radius: 'big' } }).layout.radius).toBe(8)
  })
  it('clamps values', () => {
    expect(normalizeSettings({ layout: { radius: 99 } }).layout.radius).toBe(20)
    expect(normalizeSettings({ appearance: { uiScale: 9 } }).appearance.uiScale).toBe(1.5)
  })
  it('migrates v1 tiny shape sizes', () => {
    const s = normalizeSettings({ version: 1, background: { sizeMin: 2, sizeMax: 5 } })
    expect(s.version).toBe(SETTINGS_VERSION)
    expect(s.background.sizeMin).toBe(20)
    expect(s.background.sizeMax).toBe(60)
  })
  it('drops invalid custom palettes', () => {
    const s = normalizeSettings({ palettes: [{ id: 'x', accents: ['red', '#000000', '#FFFFFF'] }, { id: 'y', name: 'Ok', accents: ['#000000', '#111111', '#222222'] }] })
    expect(s.palettes.map((p) => p.id)).toEqual(['y'])
  })
  it('sets nested paths immutably', () => {
    const a = defaultSettings()
    const b = setPath(a, 'layout.radius', 12)
    expect(b.layout.radius).toBe(12)
    expect(a.layout.radius).toBe(8)
  })
})

describe('theme codes', () => {
  it('round-trips', async () => {
    const theme = BUILTIN_THEMES[3]
    const palette = BUILTIN_PALETTES[1]
    const code = await encodeThemeCode({ theme, palette, background: { style: 'hexagons', seed: 42 } })
    expect(code.startsWith('VX1-')).toBe(true)
    expect(code.length).toBeLessThan(700)
    const back = await decodeThemeCode(code)
    expect(back.theme.light).toEqual(theme.light)
    expect(back.palette.accents).toEqual(palette.accents)
    expect(back.background?.style).toBe('hexagons')
  })
  it('rejects junk with a friendly error', async () => {
    await expect(decodeThemeCode('hello')).rejects.toThrow(/theme code/)
    await expect(decodeThemeCode('VX1-!!!!')).rejects.toThrow()
  })
})

describe('background generator', () => {
  const s = defaultSettings().background
  const colors = { accents: ['#051436', '#6C8EBF', '#D9826B'] as [string, string, string], mix: [0.5, 0.3, 0.2] as [number, number, number], dark: false, bg: '#FFFFFF' }
  it('is deterministic for a seed', () => {
    const a = generate(s, 1280, 800, colors)
    const b = generate(s, 1280, 800, colors)
    expect(a.shapes.map((x) => [x.x, x.y, x.color])).toEqual(b.shapes.map((x) => [x.x, x.y, x.color]))
    expect(a.shapes.length).toBeGreaterThan(20)
  })
  it('changes with the seed', () => {
    const a = generate(s, 1280, 800, colors)
    const b = generate({ ...s, seed: s.seed + 1 }, 1280, 800, colors)
    expect(a.shapes[0].x).not.toBe(b.shapes[0].x)
  })
  it('respects the accent mix', () => {
    const only3 = generate({ ...s, density: 1 }, 1280, 800, { ...colors, mix: [0, 0, 1] })
    expect(new Set(only3.shapes.map((x) => x.color))).toEqual(new Set(['#D9826B']))
  })
  it('PRNG and daily seed are stable', () => {
    const r1 = mulberry32(7), r2 = mulberry32(7)
    expect([r1(), r1()]).toEqual([r2(), r2()])
    expect(dailySeed(new Date('2026-10-30T08:00'))).toBe(dailySeed(new Date('2026-10-30T22:00')))
  })
})

describe('urls', () => {
  const s = defaultSettings()
  it('classifies schemes safely', () => {
    expect(classifyUrl('https://example.com')).toBe('web')
    expect(classifyUrl('vertex://settings/')).toBe('internal')
    expect(classifyUrl('vertex://chrome/')).toBe('blocked')
    expect(classifyUrl('javascript:alert(1)')).toBe('blocked')
    expect(classifyUrl('file:///C:/Windows/win.ini')).toBe('file')
    expect(classifyUrl('mailto:a@b.c')).toBe('external')
    expect(classifyUrl('data:text/html,<script>')).toBe('blocked')
  })
  it('turns input into URLs or searches', () => {
    expect(resolveInput('example.com', s)).toBe('https://example.com/')
    expect(resolveInput('localhost:3000', s)).toBe('http://localhost:3000/')
    expect(resolveInput('how tall is everest', s)).toContain('google.com/search?q=how%20tall')
    expect(resolveInput('vertex://settings', s)).toBe('vertex://settings/')
  })
  it('sends "b …" to Scripture Search when the Bible keyword is on', () => {
    expect(resolveInput('b john 3:16', s)).toBe('vertex://newtab/#bible=john%203%3A16')
    expect(resolveInput('B   love one another ', s)).toBe('vertex://newtab/#bible=love%20one%20another')
    expect(resolveInput('b', s)).toContain('google.com/search?q=b')
    expect(resolveInput('bread recipes', s)).toContain('google.com/search?q=bread')
    const off = { ...s, bible: { ...s.bible, keyword: false } }
    expect(resolveInput('b john 3:16', off)).toContain('google.com/search?q=b%20john')
    expect(bibleKeyword('b  ps 23', s)).toBe('ps 23')
  })
  it('shows clean URLs', () => expect(displayUrl('https://www.example.com/a?b=1')).toBe('example.com/a?b=1'))
})

describe('shortcuts', () => {
  it('normalizes', () => {
    expect(normalizeShortcut('shift+ctrl+t')).toBe('Ctrl+Shift+T')
    expect(eventToShortcut({ key: '+', code: 'Equal', control: true, shift: true })).toBe('Ctrl+Shift+=')
  })
  it('finds conflicts', () => {
    expect(findConflicts({ a: 'Ctrl+T', b: 'ctrl+t', c: 'Ctrl+W' })).toEqual({ 'Ctrl+T': ['a', 'b'] })
  })
  it('defaults have no conflicts', () => expect(findConflicts(defaultSettings().shortcuts)).toEqual({}))
})
