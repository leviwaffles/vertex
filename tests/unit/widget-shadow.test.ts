import { describe, expect, it } from 'vitest'
import { shadowCss } from '../../src/shared/widgets/shadow'
import { cleanStyle, GLOBAL_STYLE_DEFAULTS } from '../../src/shared/widgets/model'

describe('widget shadows', () => {
  it('none at size 0 or darkness 0', () => {
    expect(shadowCss(0)).toBe('none')
    expect(shadowCss(3, 0)).toBe('none')
  })
  it('keeps the old look at the defaults', () => {
    expect(shadowCss(1)).toBe('0px 1px 2px 0px rgba(0,0,0,0.04), 0px 1px 6px 0px rgba(0,0,0,0.04)')
  })
  it('darkness scales the shadow, capped at fully dark', () => {
    expect(shadowCss(4, 2)).toContain('rgba(0,0,0,0.24)')
    expect(shadowCss(6, 3)).toContain('rgba(0,0,0,0.66)')
  })
  it('direction and color', () => {
    expect(shadowCss(3, 1, 'black', 'left').startsWith('-1.6px')).toBe(true)
    expect(shadowCss(3, 1, 'black', 'right').startsWith('1.6px')).toBe(true)
    expect(shadowCss(3, 1, 'black', 'around')).toMatch(/^0px 0px 6px 1px/)
    expect(shadowCss(3, 1, 'accent')).toContain('color-mix(in srgb, var(--w-accent)')
  })
  it('cleans stored values', () => {
    expect(cleanStyle({ elevation: 9, shadowStrength: 7, shadowColor: 'red', shadowDir: 'up' })).toEqual({ elevation: 6, shadowStrength: 3, shadowColor: 'black', shadowDir: 'below' })
    expect(GLOBAL_STYLE_DEFAULTS.shadowStrength).toBe(1)
  })
})
