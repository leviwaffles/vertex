import { describe, expect, it } from 'vitest'
import { BLUR_STOPS, CELL_ASPECT, DURATION, FIB, GRID_GUTTER, LENS, PARALLAX, RADIUS, SPACE, TINT_STRENGTHS, nearest, tokenVars } from '../../src/shared/tokens'
import { GLASS_DEFAULTS, VARIANT_PRESETS, cleanGlass, cleanGlassOverrides, effectiveGlass, refractionFor, variantPatch, type GlassSettings } from '../../src/shared/glass'
import { normalizeSettings, setPath } from '../../src/shared/settings'
import { defaultSettings } from '../../src/shared/defaults'
import { SETTINGS_INDEX } from '../../src/shared/settings-index'
import { cleanBoard, newBoard, newInstance, type Board } from '../../src/shared/widgets/model'
import { exportBoards, importBoards } from '../../src/shared/widgets/collection'
import { decodeBoardCode, encodeBoardCode } from '../../src/shared/widgets/sharecode'

const json = <T>(v: T): T => JSON.parse(JSON.stringify(v))

describe('tokens', () => {
  it('uses only Fibonacci numbers and φ', () => {
    for (let i = 2; i < FIB.length; i++) expect(FIB[i]).toBe(FIB[i - 1] + FIB[i - 2])
    const fib = new Set<number>([0, ...FIB])
    for (const n of [...Object.values(RADIUS), ...Object.values(SPACE), ...Object.values(DURATION), GRID_GUTTER, LENS.bevelMin, LENS.bevelMax, LENS.merge, ...BLUR_STOPS, ...TINT_STRENGTHS]) expect(fib.has(n), String(n)).toBe(true)
    expect(PARALLAX).toBeCloseTo(0.618, 3)
    expect(CELL_ASPECT).toBeCloseTo(0.618, 3)
  })

  it('snaps to the closest stop', () => {
    expect([-5, 0.9, 1, 4, 6.4, 12, 99].map((v) => nearest(BLUR_STOPS, v))).toEqual([0, 0, 0, 3, 5, 13, 13])
  })

  it('gives CSS its variables', () => {
    expect(tokenVars()).toMatchObject({ '--g-radius-hero': '34px', '--g-space-m': '13px', '--g-dur-medium': '233ms' })
    expect(Object.values(tokenVars()).every((v) => typeof v === 'string' && !v.includes('undefined'))).toBe(true)
  })
})

describe('global glass settings', () => {
  it('starts off, as Regular, so existing boards look the same', () => {
    const g = defaultSettings().newTab.glass
    expect(g).toEqual(GLASS_DEFAULTS)
    expect(g).toMatchObject({ enabled: false, variant: 'regular', blur: 5, refraction: 80, tintStrength: 8 })
  })

  it('adds the defaults to settings saved before glass existed and keeps the rest', () => {
    const old = json(defaultSettings()) as unknown as { newTab: Record<string, unknown> }
    delete old.newTab.glass
    old.newTab.peekKey = 'KeyH'
    const s = normalizeSettings(old)
    expect(s.newTab.glass).toEqual(GLASS_DEFAULTS)
    expect(s.newTab.peekKey).toBe('KeyH')
  })

  it('repairs bad values, snaps numbers and drops unknown keys', () => {
    const g = cleanGlass({ enabled: 'yes', variant: 'mirror', blur: 6, refraction: 140.4, tint: 'accent4', tintStrength: 30, chromatic: 1, highlights: false, performance: 'turbo', evil: 'x' })
    expect(g).toEqual({ ...GLASS_DEFAULTS, blur: 5, refraction: 100, tintStrength: 34, highlights: false })
    expect(cleanGlass(null)).toEqual(GLASS_DEFAULTS)
    expect(cleanGlass({ blur: NaN, refraction: Infinity, tintStrength: '8' })).toEqual(GLASS_DEFAULTS)
    expect(cleanGlass({ refraction: -3 }).refraction).toBe(0)
  })

  it('survives a settings round trip and a write by path', () => {
    const s = normalizeSettings(setPath(defaultSettings(), 'newTab.glass.blur', 13))
    expect(s.newTab.glass.blur).toBe(13)
    expect(normalizeSettings(json(s))).toEqual(s)
    expect(normalizeSettings(setPath(s, 'newTab.glass', 'nope')).newTab.glass).toEqual(GLASS_DEFAULTS)
    expect(normalizeSettings(setPath(s, 'newTab.glass.junk', 1)).newTab.glass).not.toHaveProperty('junk')
  })

  it('never shares its defaults object', () => {
    defaultSettings().newTab.glass.blur = 0
    expect(GLASS_DEFAULTS.blur).toBe(5)
    cleanGlass({}).blur = 0
    expect(GLASS_DEFAULTS.blur).toBe(5)
  })

  it('can be found in Settings search', () => {
    expect(SETTINGS_INDEX.filter((r) => r.section === 'newtab' && r.key.startsWith('glass')).length).toBeGreaterThanOrEqual(7)
  })
})

describe('variants', () => {
  it('set the numbers of the table', () => {
    expect(VARIANT_PRESETS.clear).toEqual({ blur: 2, refraction: 100, tintStrength: 0 })
    expect(VARIANT_PRESETS.regular).toEqual({ blur: 5, refraction: 80, tintStrength: 8 })
    expect(VARIANT_PRESETS.tinted).toEqual({ blur: 8, refraction: 60, tintStrength: 21 })
  })

  it('Tinted takes Accent 1 unless an accent is chosen; the others leave the tint alone', () => {
    expect(variantPatch('tinted', 'auto').tint).toBe('accent1')
    expect(variantPatch('tinted', 'none').tint).toBe('accent1')
    expect(variantPatch('tinted', 'accent3')).not.toHaveProperty('tint')
    expect(variantPatch('clear', 'auto')).not.toHaveProperty('tint')
  })

  it('Solid keeps the numbers for switching back', () => {
    expect(variantPatch('solid', 'accent2')).toEqual({ variant: 'solid' })
  })
})

describe('per-widget overrides', () => {
  const global: GlassSettings = { ...GLASS_DEFAULTS, enabled: true }

  it('win key by key, and global changes reach every key not overridden', () => {
    const o = { blur: 13 as const }
    expect(effectiveGlass(global, o)).toEqual({ ...global, blur: 13 })
    const next = { ...global, blur: 0 as const, refraction: 34 }
    expect(effectiveGlass(next, o)).toMatchObject({ blur: 13, refraction: 34 })
    expect(effectiveGlass(next)).toEqual(next)
    expect(o).toEqual({ blur: 13 })
  })

  it('keep only valid, per-widget keys', () => {
    expect(cleanGlassOverrides({ variant: 'clear', blur: 2, chromatic: false, enabled: true, performance: 'full', foo: 1, tint: 'red' })).toEqual({ variant: 'clear', blur: 2, chromatic: false })
    for (const v of [undefined, null, [], 'x', {}, { blur: 'big' }]) expect(cleanGlassOverrides(v)).toBeUndefined()
    expect(cleanGlassOverrides(JSON.parse('{"__proto__":{"blur":2}}'))).toBeUndefined()
  })

  it('refraction is a step stronger on hero widgets unless they set their own', () => {
    expect(refractionFor('search', global)).toBe(100)
    expect(refractionFor('notes', global)).toBe(80)
    expect(refractionFor('clock', { ...global, refraction: 60 })).toBe(80)
    expect(refractionFor('clock', { ...global, refraction: 0 })).toBe(0)
    expect(refractionFor('greeting', global, { refraction: 21 })).toBe(21)
    expect(refractionFor('search', global, { variant: 'solid' })).toBe(0)
  })
})

describe('overrides on a board', () => {
  const board = (): Board => newBoard('Home', [newInstance('clock', { x: 0, y: 0 }, { glass: { variant: 'clear', blur: 2 } }), newInstance('notes', { x: 4, y: 0 })])

  it('are validated like everything else; a board without any is unchanged', () => {
    const b = json(board()) as unknown as { widgets: Record<string, unknown>[] }
    b.widgets[0].glass = { blur: 7, tint: 'blue', refraction: 'x', onload: '<b>' }
    b.widgets[1].glass = { performance: 'full' }
    const out = cleanBoard(b)!
    expect(out.widgets[0].glass).toEqual({ blur: 8 })
    expect(out.widgets[1]).not.toHaveProperty('glass')
    const plain = newBoard('Plain', [newInstance('clock', { x: 0, y: 0 })])
    expect(cleanBoard(json(plain))).toEqual(plain)
  })

  it('survive export and import', () => {
    const b = cleanBoard(json(board()))!
    const back = importBoards(json(exportBoards([b]))).boards[0]
    expect(back.widgets.map((w) => w.glass)).toEqual([{ variant: 'clear', blur: 2 }, undefined])
  })

  it('survive share codes', async () => {
    const back = importBoards(await decodeBoardCode(await encodeBoardCode([board()]))).boards[0]
    expect(back.widgets[0].glass).toEqual({ variant: 'clear', blur: 2 })
    expect(back.widgets[1]).not.toHaveProperty('glass')
  })
})
