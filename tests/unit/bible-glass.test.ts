import { describe, expect, it } from 'vitest'
import { GLASS_DEFAULTS, glassStyle, isHero, refractionFor } from '../../src/shared/glass'

describe('Verse of the Day as a hero element', () => {
  const g = { ...GLASS_DEFAULTS, enabled: true }
  const votd = (w: number, h: number) => ({ type: 'votd', rect: { w, h }, style: {} })

  it('is a hero at 5×3 and larger, not below', () => {
    expect(isHero(votd(5, 3))).toBe(true)
    expect(isHero(votd(8, 5))).toBe(true)
    expect(isHero(votd(3, 2))).toBe(false)
    expect(isHero(votd(5, 2))).toBe(false)
    // By type alone (no size known) it isn't; the search bar always is.
    expect(isHero('votd')).toBe(false)
    expect(isHero('search')).toBe(true)
  })

  it('gets the hero radius and one step stronger refraction', () => {
    expect(glassStyle(votd(5, 3), g, 'card')!.radius).toBe(34)
    expect(glassStyle(votd(3, 2), g, 'card')!.radius).toBe(21)
    expect(refractionFor(votd(5, 3), g)).toBe(Math.min(100, g.refraction + 20))
    expect(refractionFor(votd(3, 2), g)).toBe(g.refraction)
    // Its own refraction wins.
    expect(refractionFor(votd(5, 3), g, { refraction: 40 })).toBe(40)
  })
})
