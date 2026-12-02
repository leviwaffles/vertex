import { describe, expect, it } from 'vitest'
import { dimFor, lightness, lumaMap, nextScheme, throughGlass, under } from '../../src/shared/legibility'
import { contrast, luminance } from '../../src/shared/color'
import { BUILTIN_THEMES } from '../../src/shared/defaults'

const gray = (v: number) => luminance('#' + Math.round(v).toString(16).padStart(2, '0').repeat(3))

describe('reading the wallpaper', () => {
  it('turns pixels into luminance', () => {
    const m = lumaMap([255, 255, 255, 255, 0, 0, 0, 255], 2, 1)
    expect([...m.y].map((v) => +v.toFixed(3))).toEqual([1, 0])
  })

  it('measures a box: mean, darkest and brightest tenth, clipped to the map', () => {
    const m = lumaMap(Array.from({ length: 100 }, (_, i) => [i * 2.5, i * 2.5, i * 2.5, 255]).flat(), 10, 10)
    const all = under(m, 0, 0, 1, 1)!
    expect(all.lo).toBeLessThan(all.mean)
    expect(all.hi).toBeGreaterThan(all.mean)
    const top = under(m, 0, 0, 1, 0.1)!
    expect(top.hi).toBeLessThan(all.mean)
    expect(under(m, 0, 2, 1, 3)).toBeNull()
    expect(under(m, -1, -1, 0.05, 0.05)).not.toBeNull()
  })

  it('counts the veil and the tint of the glass', () => {
    const black = 0
    expect(throughGlass(black, { veil: 0, surface: '#FFFFFF', tint: null, tintStrength: 0 })).toBe(0)
    expect(throughGlass(black, { veil: 0.34, surface: '#FFFFFF', tint: null, tintStrength: 0 })).toBeGreaterThan(0.05)
    expect(throughGlass(1, { veil: 0.21, surface: '#000000', tint: '#000000', tintStrength: 0.21 })).toBeLessThan(0.5)
  })
})

describe('text scheme', () => {
  it('switches at 0.55 going up and 0.45 going down, and holds in between', () => {
    const y = (l: number) => [...Array(1001).keys()].map((i) => i / 1000).find((v) => lightness(v) >= l)!
    expect(nextScheme(null, y(0.7))).toBe('dark-text')
    expect(nextScheme(null, y(0.3))).toBe('light-text')
    expect(nextScheme('light-text', y(0.52))).toBe('light-text')
    expect(nextScheme('dark-text', y(0.48))).toBe('dark-text')
    expect(nextScheme('light-text', y(0.56))).toBe('dark-text')
    expect(nextScheme('dark-text', y(0.44))).toBe('light-text')
  })
})

describe('dimming', () => {
  it('none when the text already reads', () => {
    expect(dimFor('#000000', 1, '#FFFFFF')).toBe(0)
  })

  it('just enough for 4.5:1 where it would fail, on every built-in theme', () => {
    for (const t of BUILTIN_THEMES) {
      for (const [tok, worst] of [[t.light, gray(60)], [t.dark, gray(230)]] as const) {
        const a = dimFor(tok.text, worst, tok.background)
        expect(a, t.id).toBeGreaterThan(0)
        expect(a).toBeLessThan(0.9)
        // The mixed background, in sRGB as CSS and the shader mix it.
        const g = 255 * (worst <= 0.0031308 ? 12.92 * worst : 1.055 * worst ** (1 / 2.4) - 0.055)
        const bg = tok.background.slice(1).match(/../g)!.map((h) => parseInt(h, 16)).map((c) => Math.round(g + (c - g) * a))
        expect(contrast(tok.text, '#' + bg.map((c) => c.toString(16).padStart(2, '0')).join('')), t.id).toBeGreaterThanOrEqual(4.4)
      }
    }
  })

  it('takes a lower bar for secondary text', () => {
    expect(dimFor('#777777', gray(120), '#FFFFFF', 3)).toBeLessThan(dimFor('#777777', gray(120), '#FFFFFF'))
  })
})
