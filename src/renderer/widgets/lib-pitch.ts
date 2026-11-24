// Pitch detection for the Tuner (a YIN-style difference function with parabolic interpolation) and
// note naming. Pure functions over sample buffers, unit-tested with synthetic tones.

/** The fundamental frequency in a buffer, or null if there's no clear pitch (silence, noise). */
export function detectPitch(buf: Float32Array, sampleRate: number, minHz = 40, maxHz = 1500): number | null {
  const n = buf.length
  let rms = 0
  for (let i = 0; i < n; i++) rms += buf[i] * buf[i]
  rms = Math.sqrt(rms / n)
  if (rms < 0.01) return null
  const maxLag = Math.min(Math.floor(sampleRate / minHz), Math.floor(n / 2))
  const minLag = Math.max(2, Math.floor(sampleRate / maxHz))
  const w = n - maxLag
  // d(τ): squared difference; d'(τ): cumulative mean normalized difference.
  const d = new Float32Array(maxLag + 1)
  for (let tau = 1; tau <= maxLag; tau++) {
    let sum = 0
    for (let i = 0; i < w; i++) {
      const x = buf[i] - buf[i + tau]
      sum += x * x
    }
    d[tau] = sum
  }
  const dn = new Float32Array(maxLag + 1)
  dn[0] = 1
  let running = 0
  for (let tau = 1; tau <= maxLag; tau++) {
    running += d[tau]
    dn[tau] = running ? (d[tau] * tau) / running : 1
  }
  const THRESHOLD = 0.15
  let tau = -1
  for (let t = minLag; t <= maxLag; t++) {
    if (dn[t] < THRESHOLD) {
      while (t + 1 <= maxLag && dn[t + 1] < dn[t]) t++
      tau = t
      break
    }
  }
  if (tau < 0) return null
  // Parabolic interpolation around the dip for sub-sample accuracy.
  const a = dn[tau - 1] ?? dn[tau]
  const b = dn[tau]
  const c = dn[tau + 1] ?? dn[tau]
  const shift = (a - c) / (2 * (a - 2 * b + c) || 1)
  const t = tau + (Number.isFinite(shift) && Math.abs(shift) < 1 ? shift : 0)
  return sampleRate / t
}

const SHARPS = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
const FLATS = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B']

/** Nearest note to a frequency, and how many cents off it is (−50…+50). */
export function noteOf(hz: number, a4 = 440, names: 'sharps' | 'flats' = 'sharps'): { name: string; octave: number; cents: number; midi: number; target: number } {
  const midiF = 69 + 12 * Math.log2(hz / a4)
  const midi = Math.round(midiF)
  const cents = Math.round((midiF - midi) * 100)
  const list = names === 'flats' ? FLATS : SHARPS
  return { name: list[((midi % 12) + 12) % 12], octave: Math.floor(midi / 12) - 1, cents, midi, target: a4 * Math.pow(2, (midi - 69) / 12) }
}

export const midiToHz = (midi: number, a4 = 440): number => a4 * Math.pow(2, (midi - 69) / 12)
