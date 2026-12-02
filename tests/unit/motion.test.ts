import { describe, expect, it } from 'vitest'
import { settle, spring, stepSpring } from '../../src/shared/spring'
import { SHAPE_FLOATS, droplet, gap, mergeNeighbors, packShape, smin } from '../../src/shared/lens'
import { LENS } from '../../src/shared/tokens'

describe('springs', () => {
  it('settle on the target with a little overshoot, the same at any frame rate', () => {
    const run = (fps: number) => {
      const s = spring(0, 1)
      let max = 0, t = 0
      while (stepSpring(s, 1 / fps) && t < 5) {
        max = Math.max(max, s.value)
        t += 1 / fps
      }
      return { s, max, t }
    }
    const a = run(60), b = run(144)
    expect(a.s.value).toBe(1)
    expect(a.max).toBeGreaterThan(1.001)
    expect(a.max).toBeLessThan(1.1)
    expect(a.t).toBeLessThan(1.2)
    expect(Math.abs(a.t - b.t)).toBeLessThan(0.05)
  })

  it("don't fling after a stalled frame, and jump for reduced motion", () => {
    const s = spring(0, 1)
    stepSpring(s, 5)
    expect(s.value).toBeLessThan(1.2)
    settle(s, 0.98)
    expect([s.value, s.velocity, stepSpring(s, 1 / 60)]).toEqual([0.98, 0, false])
  })
})

describe('liquid merging', () => {
  const box = (x: number, y = 0, w = 100, h = 100) => ({ x, y, w, h })

  it('measures the gap between boxes', () => {
    expect(gap(box(0), box(112))).toBe(12)
    expect(gap(box(0), box(50))).toBe(0)
    expect(gap(box(0), box(103, 104))).toBe(5)
  })

  it('flows together only near something moving, and only when both allow it', () => {
    const still = [box(0), box(112), box(400)].map((b) => ({ ...b, moving: false, merging: true }))
    expect(mergeNeighbors(still, LENS.merge)).toEqual([[], [], []])
    const drag = still.map((s, i) => ({ ...s, moving: i === 1 }))
    expect(mergeNeighbors(drag, LENS.merge)).toEqual([[1], [0], []])
    drag[0].merging = false
    expect(mergeNeighbors(drag, LENS.merge)).toEqual([[], [], []])
  })

  it('keeps at most four neighbors, the nearest', () => {
    const list = [box(0, 0, 500, 500), ...[1, 2, 3, 4, 5].map((i) => box(500 + i, 0, 10, 10))].map((b, i) => ({ ...b, moving: i === 0, merging: true }))
    expect(mergeNeighbors(list, LENS.merge)[0]).toEqual([1, 2, 3, 4])
  })

  it('smooth union: a neck between close shapes, nothing far apart', () => {
    expect(smin(5, 5, 21)).toBeLessThan(0)
    expect(smin(3, 40, 21)).toBe(3)
    expect(smin(3, 40, 0)).toBe(3)
  })

  it('a droplet is a small circle in the middle, growing into the box', () => {
    const d = droplet(box(0, 0, 200, 100), 21, 0)
    expect(d.w).toBeCloseTo(d.h, 6)
    expect(d.radius).toBeCloseTo(d.w / 2, 6)
    expect(d.x + d.w / 2).toBeCloseTo(100, 6)
    expect(droplet(box(0, 0, 200, 100), 21, 1)).toEqual({ x: 0, y: 0, w: 200, h: 100, radius: 21 })
  })

  it('packs neighbors and motion for the shader', () => {
    const out = new Float32Array(SHAPE_FLOATS)
    packShape({ x: 0, y: 0, w: 100, h: 60, radius: 21, alpha: 1, level: 0, refraction: 1, chromatic: true, highlights: true, veil: 0, tint: [0, 0, 0], tintStrength: 0, hover: 0.5, boost: 0.2, next: [3], merge: 21 }, out, 0)
    expect([...out.slice(16, 24)].map((v) => +v.toFixed(3))).toEqual([1, 0.5, 0.2, 21, 3, -1, -1, -1])
    packShape({ x: 0, y: 0, w: 100, h: 60, radius: 21, alpha: 1, level: 0, refraction: 1, chromatic: true, highlights: true, veil: 0, tint: [0, 0, 0], tintStrength: 0 }, out, 0)
    expect(out[19]).toBe(0)
  })
})
