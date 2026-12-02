// A damped spring for every glass transition (LIQUID-GLASS.md §7): stiffness 233, damping 21, mass 1. Slightly
// underdamped, so things overshoot a little and settle. Pure; steps in fixed sub-steps so it's the same at
// any frame rate.
import { SPRING } from './tokens'

export interface Spring {
  value: number
  velocity: number
  target: number
}

const SUB = 1 / 240
/** Close enough to stop: well under a pixel on anything we animate. */
const REST = 1e-3

export const spring = (value: number, target = value): Spring => ({ value, velocity: 0, target })

/** Advance by dt seconds (at most 1/15 s at a time: a stalled tab doesn't fling). True while still moving. */
export function stepSpring(s: Spring, dt: number, k = SPRING.stiffness, c = SPRING.damping): boolean {
  let left = Math.min(dt, 1 / 15)
  while (left > 0) {
    const h = Math.min(SUB, left)
    s.velocity += (k * (s.target - s.value) - c * s.velocity) * h
    s.value += s.velocity * h
    left -= h
  }
  if (Math.abs(s.target - s.value) < REST && Math.abs(s.velocity) < REST * 10) {
    s.value = s.target
    s.velocity = 0
    return false
  }
  return true
}

/** Jump there (reduced motion). */
export function settle(s: Spring, target = s.target): void {
  s.target = target
  s.value = target
  s.velocity = 0
}
