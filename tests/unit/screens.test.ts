import { describe, expect, it } from 'vitest'
import { areaOf, insideArea, onScreenOf } from '../../src/main/screens'

// A main monitor, and a second one to its left that sits a little higher (as Windows often has them).
const main = { x: 0, y: 0, width: 1920, height: 1040 }
const left = { x: -2560, y: -200, width: 2560, height: 1400 }
const areas = [main, left]

describe('placing windows on the right screen', () => {
  it('finds the screen a window is mostly on', () => {
    expect(areaOf(areas, { x: -2000, y: 100, width: 1200, height: 800 })).toBe(left)
    expect(areaOf(areas, { x: -100, y: 0, width: 1200, height: 800 })).toBe(main)
    expect(areaOf(areas, { x: 9000, y: 9000, width: 10, height: 10 })).toBe(main)
  })
  it('keeps a popup inside its screen without resizing it', () => {
    expect(insideArea({ x: 1800, y: 100, width: 320, height: 400 }, main)).toEqual({ x: 1600, y: 100, width: 320, height: 400 })
    expect(insideArea({ x: -10, y: 900, width: 320, height: 400 }, main)).toEqual({ x: 0, y: 640, width: 320, height: 400 })
    expect(insideArea({ x: -400, y: 50, width: 320, height: 400 }, left)).toEqual({ x: -400, y: 50, width: 320, height: 400 })
  })
  it('an extension window opens centred on the screen of the window it came from', () => {
    const r = onScreenOf(areas, { x: -2400, y: 0, width: 1400, height: 900 }, { width: 500, height: 600 })
    expect(r).toEqual({ x: -2560 + 1030, y: -200 + 400, width: 500, height: 600 })
    expect(areaOf(areas, r)).toBe(left)
  })
  it('without a size: a comfortable one for that screen', () => {
    const r = onScreenOf(areas, { x: 100, y: 100, width: 800, height: 600 })
    expect(r.width).toBe(1360)
    expect(r.height).toBe(900)
    expect(areaOf(areas, r)).toBe(main)
  })
  it('an exact spot is kept, inside whichever screen it is on; off every screen, it comes home', () => {
    expect(onScreenOf(areas, { x: 0, y: 0, width: 800, height: 600 }, { x: -800, y: 1100, width: 400, height: 300 })).toEqual({ x: -800, y: 900, width: 400, height: 300 })
    const lost = onScreenOf(areas, { x: -2400, y: 0, width: 1400, height: 900 }, { x: 8000, y: 8000, width: 400, height: 300 })
    expect(areaOf(areas, lost)).toBe(left)
  })
})
