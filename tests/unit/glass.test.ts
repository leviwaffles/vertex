import { describe, expect, it } from 'vitest'
import { BLUR_STOPS, CELL_ASPECT, DURATION, FIB, GRID_GUTTER, LENS, PARALLAX, RADIUS, SPACE, TINT_STRENGTHS, nearest, tokenVars } from '../../src/shared/tokens'
import { GLASS_DEFAULTS, VARIANT_PRESETS, cleanGlass, cleanGlassOverrides, effectiveGlass, glassStyle, isGlass, pauseWallpaper, refractionFor, systemGlass, variantPatch, type GlassSettings } from '../../src/shared/glass'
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
    expect(g).toMatchObject({ enabled: false, variant: 'regular', blur: 3, refraction: 89, tintStrength: 8 })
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

  it('moves settings still on the old Regular (5 px, 80%) to the new one', () => {
    expect(cleanGlass({ variant: 'regular', blur: 5, refraction: 80 })).toMatchObject({ blur: 3, refraction: 89 })
    expect(cleanGlass({ variant: 'regular', blur: 5, refraction: 70 })).toMatchObject({ blur: 5, refraction: 70 })
  })

  it('never shares its defaults object', () => {
    defaultSettings().newTab.glass.blur = 0
    expect(GLASS_DEFAULTS.blur).toBe(3)
    cleanGlass({}).blur = 0
    expect(GLASS_DEFAULTS.blur).toBe(3)
  })

  it('can be found in Settings search', () => {
    expect(SETTINGS_INDEX.filter((r) => r.section === 'newtab' && r.key.startsWith('glass')).length).toBeGreaterThanOrEqual(7)
  })
})

describe('variants', () => {
  it('set the numbers of the table', () => {
    expect(VARIANT_PRESETS.clear).toEqual({ blur: 2, refraction: 100, tintStrength: 0 })
    // Regular is clearer than the original table (3 px, 89%): the wallpaper should show, and bend, through it (like Lanes).
    expect(VARIANT_PRESETS.regular).toEqual({ blur: 3, refraction: 89, tintStrength: 8 })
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
    expect(refractionFor('notes', global)).toBe(89)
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

describe('which widgets are glass, and how they look', () => {
  const on: GlassSettings = { ...GLASS_DEFAULTS, enabled: true }
  const w = (type: string, style = {}, glass?: object) => ({ type, style, glass }) as Parameters<typeof glassStyle>[0]

  it('none while glass is off', () => {
    expect(glassStyle(w('notes', {}, { blur: 2 }), GLASS_DEFAULTS, 'soft')).toBeNull()
  })

  it('cards are; Ghost and Outline are not, except hero widgets and those with their own glass', () => {
    expect(isGlass(w('notes'), 'soft')).toBe(true)
    expect(isGlass(w('notes'), 'ghost')).toBe(false)
    expect(isGlass(w('pinned', { surface: 'ghost' }), 'soft')).toBe(false)
    expect(isGlass(w('text', { surface: 'outline' }), 'soft')).toBe(false)
    for (const t of ['search', 'clock', 'greeting']) expect(isGlass(w(t, { surface: 'ghost' }), 'soft')).toBe(true)
    expect(isGlass(w('pinned', { surface: 'ghost' }, { tint: 'accent2' }), 'soft')).toBe(true)
  })

  it('radius and padding are tokens unless the widget sets its own', () => {
    expect(glassStyle(w('clock', { surface: 'ghost', padding: 0 }), on, 'soft')!.vars).toMatchObject({ '--w-radius': '34px', '--w-pad': '13px' })
    expect(glassStyle(w('notes'), on, 'soft')!.vars).toMatchObject({ '--w-radius': '21px', '--w-pad': '13px' })
    expect(glassStyle(w('image', { radius: 5, padding: 0 }), on, 'soft')!.vars).toMatchObject({ '--w-radius': '5px', '--w-pad': '0px' })
  })

  it('follows the variant, tint and overrides', () => {
    const v = (g: object, o?: object) => glassStyle(w('notes', {}, o), { ...on, ...g }, 'soft')!
    expect(v({}).cls).toEqual(['glass', 'glass-regular'])
    expect(v({}).vars).toMatchObject({ '--gl-blur': '3px', '--gl-tint': 'color-mix(in srgb, var(--g-auto, transparent) 8%, transparent)', '--gl-lens': '0.89' })
    expect(v({}, { variant: 'tinted', tint: 'accent3', tintStrength: 21, blur: 8 }).cls).toEqual(['glass', 'glass-tinted', 'glass-custom'])
    expect(v({}, { tint: 'accent3', tintStrength: 21 }).vars['--gl-tint']).toBe('color-mix(in srgb, var(--accent-3) 21%, transparent)')
    expect(v({ tint: 'none' }).vars['--gl-tint']).toContain('transparent 8%')
    expect(v({ variant: 'solid' }).vars).toMatchObject({ '--gl-lens': '0', '--gl-veil': '100%' })
    expect(v({ blur: 0 }, { blur: 13 }).vars['--gl-blur']).toBe('13px')
  })
})

describe('what Windows asks for (§8)', () => {
  const on: GlassSettings = { ...GLASS_DEFAULTS, enabled: true }

  it('transparency off: Solid everywhere, even widgets with their own variant; settings stay', () => {
    const g = systemGlass(on, { reduceTransparency: true })
    expect(g).toMatchObject({ variant: 'solid', forced: 'transparency' })
    expect(on.variant).toBe('regular')
    expect(effectiveGlass(g, { variant: 'clear' }).variant).toBe('solid')
    expect(glassStyle({ type: 'notes', style: {}, glass: { variant: 'tinted' } }, g, 'soft')!.cls).toContain('glass-solid')
  })

  it('unless you keep glass anyway; and glass off stays off', () => {
    expect(systemGlass({ ...on, ignoreTransparency: true }, { reduceTransparency: true }).variant).toBe('regular')
    expect(systemGlass(GLASS_DEFAULTS, { reduceTransparency: true, onBattery: true })).toBe(GLASS_DEFAULTS)
  })

  it('Balanced on battery takes the CSS path and rests the wallpaper; Full keeps everything', () => {
    expect(systemGlass(on, { onBattery: true }).performance).toBe('saver')
    expect(systemGlass({ ...on, performance: 'full' }, { onBattery: true }).performance).toBe('full')
    expect(systemGlass(on, { onBattery: false })).toEqual(on)
    expect(pauseWallpaper(on, { onBattery: true })).toBe(true)
    expect(pauseWallpaper({ ...on, performance: 'full' }, { onBattery: true })).toBe(false)
    expect(pauseWallpaper(on, {})).toBe(false)
  })

  it('“keep glass” is stored and validated; “forced” never is', () => {
    expect(cleanGlass({ ignoreTransparency: true }).ignoreTransparency).toBe(true)
    expect(cleanGlass({ ignoreTransparency: 'yes', forced: 'transparency' })).toEqual(GLASS_DEFAULTS)
  })
})
