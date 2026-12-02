import { describe, expect, it } from 'vitest'
import { SHAPE_FLOATS, bend, bevelFor, canvasWindow, depthFor, onTop, packShape, wantsLens } from '../../src/shared/lens'
import { GLASS_DEFAULTS } from '../../src/shared/glass'
import { LENS } from '../../src/shared/tokens'

describe('the lens', () => {
  it('is drawn with WebGL unless glass is off or in Battery saver', () => {
    expect(wantsLens(GLASS_DEFAULTS)).toBe(false)
    expect(wantsLens({ ...GLASS_DEFAULTS, enabled: true })).toBe(true)
    expect(wantsLens({ ...GLASS_DEFAULTS, enabled: true, performance: 'saver' })).toBe(false)
  })

  it('has a bevel of 13 to 21 px that never passes a sharp corner or the middle', () => {
    expect(bevelFor(400, 300, 21)).toBe(21)
    expect(bevelFor(100, 54, 34)).toBe(LENS.bevelMin)
    expect(bevelFor(400, 300, 5)).toBe(13)
    expect(bevelFor(400, 20, 21)).toBe(10)
  })

  it('bends most right at the rim, not at all past the bevel, and never through the other side', () => {
    const b = 21, d = depthFor(400, 300)
    const at = [1, 2, 5, 10, 15, 21, 40].map((x) => bend(x, b, d))
    for (let i = 1; i < at.length; i++) expect(at[i]).toBeLessThanOrEqual(at[i - 1] + 1e-9)
    expect(Math.max(bend(0, b, d), at[0])).toBeGreaterThan(20)
    expect(at[5]).toBeCloseTo(0, 6)
    expect(at[6]).toBeCloseTo(0, 6)
    // A thin strip: the edge looks no further in than its middle.
    expect(bend(0, bevelFor(300, 40, 21), depthFor(300, 40))).toBeLessThanOrEqual(40)
  })

  it('packs every number the shader reads', () => {
    const out = new Float32Array(SHAPE_FLOATS)
    packShape({ x: 10, y: 20, w: 100, h: 60, radius: 99, alpha: 1, level: 3, refraction: 0.8, chromatic: true, highlights: false, veil: 0.34, tint: [1, 0, 0], tintStrength: 0.08 }, out, 0)
    expect([...out.slice(0, 5)]).toEqual([60, 50, 50, 30, 30])
    expect(out.every(Number.isFinite)).toBe(true)
    expect([out[8], out[9], out[10]]).toEqual([3, 1, 0])
  })

  it('leaves widgets lying on others to the CSS glass', () => {
    expect(onTop([{ x: 0, y: 0, w: 10, h: 10 }, { x: 20, y: 0, w: 10, h: 10 }, { x: 5, y: 5, w: 10, h: 10 }])).toEqual([false, false, true])
  })

  it('keeps the canvas around the window and inside the page, on whole device pixels', () => {
    expect(canvasWindow(0, 800, 3000, 1)).toEqual({ top: 0, height: 800 + 2 * LENS.overscan })
    expect(canvasWindow(1000, 800, 3000, 1).top).toBe(1000 - LENS.overscan)
    const end = canvasWindow(2200, 800, 3000, 1)
    expect(end.top + end.height).toBe(3000)
    expect(canvasWindow(0, 800, 600, 1).height).toBe(600)
    const r = canvasWindow(333.3, 800, 3000, 1.25)
    expect(Number.isInteger(r.top * 1.25)).toBe(true)
    expect(Number.isInteger(Math.round(r.height * 1.25 * 1e6) / 1e6)).toBe(true)
  })
})
