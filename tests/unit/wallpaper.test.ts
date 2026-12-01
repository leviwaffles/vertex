import { describe, expect, it } from 'vitest'
import { averageColor, blurLevelSizes, cleanSolid, coverRect, gradientBlobs, gradientColors, solidFill, wallpaperMove } from '../../src/shared/wallpaper'
import { BLUR_STOPS, GRADIENT_MS } from '../../src/shared/tokens'
import { contrast } from '../../src/shared/color'
import { BUILTIN_PALETTES, BUILTIN_THEMES, DEFAULT_BACKGROUND, defaultSettings } from '../../src/shared/defaults'
import { normalizeSettings } from '../../src/shared/settings'
import { cleanBgPartial } from '../../src/shared/widgets/model'
import { SETTINGS_INDEX } from '../../src/shared/settings-index'

describe('wallpaper settings', () => {
  it('keeps the background of settings saved before the new kinds', () => {
    const old = JSON.parse(JSON.stringify(defaultSettings()))
    delete old.background.gradientStops
    delete old.background.solidColor
    Object.assign(old.background, { kind: 'image', imagePath: 'a.png', seed: 7 })
    expect(normalizeSettings(old).background).toEqual({ ...DEFAULT_BACKGROUND, kind: 'image', imagePath: 'a.png', seed: 7 })
  })

  it('repairs a bad kind, stops and color', () => {
    const s = normalizeSettings({ ...defaultSettings(), background: { ...DEFAULT_BACKGROUND, kind: 'video', gradientStops: 9, solidColor: 'url(x)' } })
    expect(s.background).toEqual(DEFAULT_BACKGROUND)
    const ok = { ...DEFAULT_BACKGROUND, kind: 'gradient' as const, gradientStops: 2 as const, solidColor: '#12ABEF' }
    expect(normalizeSettings({ ...defaultSettings(), background: ok }).background).toEqual(ok)
  })

  it("validates a board's own wallpaper", () => {
    expect(cleanBgPartial({ kind: 'solid', solidColor: 'accent2', gradientStops: 2 })).toEqual({ kind: 'solid', solidColor: 'accent2', gradientStops: 2 })
    expect(cleanBgPartial({ kind: 'gradient', solidColor: 'red; x', gradientStops: 4 })).toEqual({ kind: 'gradient' })
    expect(cleanBgPartial({ kind: 'image' })).toEqual({})
    expect(cleanBgPartial({ kind: 'plasma' })).toEqual({})
  })

  it('takes named colors and hex only', () => {
    expect([cleanSolid('theme'), cleanSolid('accent3'), cleanSolid('#abc123'), cleanSolid('accent4'), cleanSolid('blue'), cleanSolid(3)]).toEqual(['theme', 'accent3', '#ABC123', null, null, null])
    const c = { accents: ['#111111', '#222222', '#333333'] as [string, string, string], bg: '#FFFFFF', dark: false }
    expect([solidFill('theme', c), solidFill('accent2', c), solidFill('#445566', c)]).toEqual(['#FFFFFF', '#222222', '#445566'])
  })

  it('is in Settings search', () => {
    expect(SETTINGS_INDEX.some((r) => r.section === 'background' && r.key === 'wallpaper')).toBe(true)
  })
})

describe('animated gradient', () => {
  it('loops without a jump and moves in between', () => {
    const a = gradientBlobs(42, 0, 3)
    const b = gradientBlobs(42, GRADIENT_MS, 3)
    a.forEach((p, i) => {
      expect(p.x).toBeCloseTo(b[i].x, 6)
      expect(p.y).toBeCloseTo(b[i].y, 6)
    })
    const mid = gradientBlobs(42, GRADIENT_MS / 3, 3)
    expect(a.some((p, i) => Math.hypot(p.x - mid[i].x, p.y - mid[i].y) > 0.1)).toBe(true)
  })

  it('is the same for the same seed, different for another, and uses every color', () => {
    expect(gradientBlobs(5, 1234, 3)).toEqual(gradientBlobs(5, 1234, 3))
    expect(gradientBlobs(5, 0, 2)).not.toEqual(gradientBlobs(6, 0, 2))
    expect(new Set(gradientBlobs(5, 0, 2).map((b) => b.color))).toEqual(new Set([0, 1]))
  })

  it('keeps theme text readable on every built-in theme and palette', () => {
    for (const t of BUILTIN_THEMES)
      for (const p of BUILTIN_PALETTES)
        for (const tok of [t.light, t.dark])
          for (const color of gradientColors({ accents: p.accents, bg: tok.background, dark: tok === t.dark }, 3)) expect(contrast(tok.text, color), `${t.id}/${p.id} ${color}`).toBeGreaterThanOrEqual(4.5)
  })

  it('gives shades when all accents are alike', () => {
    const list = gradientColors({ accents: ['#335577', '#335577', '#335577'], bg: '#FFFFFF', dark: false }, 3)
    expect(new Set(list).size).toBe(3)
  })
})

describe('wallpaper movement', () => {
  const base = { board: 'fixed' as const, kind: 'generated' as const, glass: false, reduce: false, docH: 2000, winH: 800, maxH: 30000 }

  it('is exactly as before with glass off', () => {
    expect(wallpaperMove(base)).toEqual({ mode: 'fixed', height: 800, factor: 0 })
    expect(wallpaperMove({ ...base, board: 'scroll' })).toEqual({ mode: 'scroll', height: 2400, factor: 0 })
    expect(wallpaperMove({ ...base, board: 'parallax' })).toEqual({ mode: 'parallax', height: Math.ceil(800 + 1200 * 0.35), factor: 0.35 })
  })

  it('is 0.618 of the scroll with glass on, and always covers the window', () => {
    const m = wallpaperMove({ ...base, glass: true })
    expect(m.mode).toBe('parallax')
    expect(m.factor).toBeCloseTo(0.618, 3)
    expect(m.height - 1200 * m.factor).toBeGreaterThanOrEqual(800)
    expect(wallpaperMove({ ...base, board: 'scroll', glass: true }).mode).toBe('scroll')
  })

  it('an image never grows past 1.618 screens', () => {
    for (const docH of [900, 1600, 2000, 9000]) {
      const m = wallpaperMove({ ...base, kind: 'image', glass: true, docH })
      expect(m.height).toBeLessThanOrEqual(Math.ceil(800 * 1.6181))
      expect(m.height - (docH - 800) * m.factor).toBeGreaterThanOrEqual(800)
    }
    expect(wallpaperMove({ ...base, kind: 'image', glass: true, docH: 1600 }).factor).toBeCloseTo(0.618, 3)
  })

  it('stays still for reduced motion, a solid color, or a canvas that would be too big', () => {
    expect(wallpaperMove({ ...base, glass: true, reduce: true }).mode).toBe('fixed')
    expect(wallpaperMove({ ...base, glass: true, kind: 'solid' }).mode).toBe('fixed')
    expect(wallpaperMove({ ...base, glass: true, docH: 90000 }).mode).toBe('fixed')
  })
})

describe('pictures of the wallpaper', () => {
  it('cover the box', () => {
    for (const [iw, ih] of [[4000, 1000], [500, 3000], [800, 600]]) {
      const r = coverRect(iw, ih, 1344, 814)
      expect(r.w + 0.01).toBeGreaterThanOrEqual(1344)
      expect(r.h + 0.01).toBeGreaterThanOrEqual(814)
      expect(r.w / r.h).toBeCloseTo(iw / ih, 5)
      expect(r.y).toBe(0)
      expect(r.x + r.w / 2).toBeCloseTo(672, 5)
    }
  })

  it('has one blur level per stop, each no bigger than the last and within the budget', () => {
    for (const [w, h] of [[1344, 814], [3840, 2160], [2560, 30000]]) {
      const l = blurLevelSizes(w, h)
      expect(l.map((x) => x.stop)).toEqual([...BLUR_STOPS])
      l.forEach((x, i) => {
        expect(x.w * x.h).toBeLessThanOrEqual(4_010_000)
        if (i) expect(x.w).toBeLessThanOrEqual(l[i - 1].w)
        // The blur is the stop, at the level's own resolution.
        expect(x.blur).toBeCloseTo((x.stop * x.w) / w, 1)
      })
    }
  })
})

describe('average color', () => {
  it('averages pixels', () => {
    expect(averageColor([255, 0, 0, 255, 0, 0, 255, 255])).toBe('#800080')
    expect(averageColor([])).toBe('#000000')
  })
})
