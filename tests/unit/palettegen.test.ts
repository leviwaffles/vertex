import { describe, expect, it } from 'vitest'
import { coolorsLink, generatePalette, parseColorList } from '../../src/shared/palettegen'
import { hexToOklch, isHex } from '../../src/shared/color'
import { mulberry32 } from '../../src/shared/random'

describe('palette generator', () => {
  it('makes three valid colors', () => {
    const out = generatePalette(mulberry32(1), 'auto', ['#000000', '#000000', '#000000'], [false, false, false])
    expect(out).toHaveLength(3)
    out.forEach((c) => expect(isHex(c)).toBe(true))
  })

  it('keeps locked colors and builds hues around them', () => {
    const cur = ['#051436', '#6C8EBF', '#D9826B']
    for (let seed = 0; seed < 20; seed++) {
      const out = generatePalette(mulberry32(seed), 'triadic', cur, [false, true, false])
      expect(out[1]).toBe('#6C8EBF')
      const anchor = hexToOklch('#6C8EBF').h
      const diff = (a: number) => Math.min(Math.abs(a - anchor), 360 - Math.abs(a - anchor))
      // Triadic: the other two sit roughly 120° away.
      expect(diff(hexToOklch(out[0]).h)).toBeGreaterThan(95)
      expect(diff(hexToOklch(out[2]).h)).toBeGreaterThan(95)
    }
  })

  it('accent 1 comes out darker than the others', () => {
    for (let seed = 0; seed < 20; seed++) {
      const [a, b, c] = generatePalette(mulberry32(seed), 'analogous', [], [false, false, false]).map((x) => hexToOklch(x).l)
      expect(a).toBeLessThan(b)
      expect(a).toBeLessThan(c)
    }
  })
})

describe('parseColorList', () => {
  it('reads coolors.co links', () => {
    expect(parseColorList('https://coolors.co/051436-6c8ebf-d9826b-f4f1de-81b29a')).toEqual(['#051436', '#6C8EBF', '#D9826B', '#F4F1DE', '#81B29A'])
    expect(parseColorList('coolors.co/palette/264653-2a9d8f-e9c46a')).toEqual(['#264653', '#2A9D8F', '#E9C46A'])
  })

  it('reads loose hex codes and skips repeats', () => {
    expect(parseColorList('#051436, #6c8ebf; #051436 and #abc')).toEqual(['#051436', '#6C8EBF', '#AABBCC'])
  })

  it('ignores text without colors', () => {
    expect(parseColorList('hello world 123')).toEqual([])
  })

  it('round-trips through a coolors link', () => {
    const cols = ['#051436', '#6C8EBF', '#D9826B']
    expect(parseColorList(coolorsLink(cols))).toEqual(cols)
  })
})
