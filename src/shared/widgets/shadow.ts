// Widget shadows: size (0–6), darkness, color and direction, as a CSS box-shadow.
import type { ShadowColor, ShadowDir } from './model'

// Shadow sizes 1–6: two layers each, [drop, blur, alpha] (a tight one and a wide soft one).
const SHADOW_LAYERS: [number, number, number][][] = [
  [],
  [[1, 2, 0.04], [1, 6, 0.04]],
  [[1, 3, 0.06], [4, 14, 0.06]],
  [[2, 6, 0.08], [8, 24, 0.09]],
  [[4, 10, 0.12], [14, 40, 0.14]],
  [[6, 14, 0.14], [22, 56, 0.18]],
  [[10, 20, 0.16], [32, 80, 0.22]]
]

/** A widget's box-shadow from its size, darkness, color and direction. */
export function shadowCss(level: number, strength = 1, color: ShadowColor = 'black', dir: ShadowDir = 'below'): string {
  const layers = SHADOW_LAYERS[Math.max(0, Math.min(6, Math.round(level)))] ?? []
  if (!layers.length || strength <= 0) return 'none'
  return layers
    .map(([y, blur, a]) => {
      const alpha = Math.min(1, a * strength)
      const c = color === 'accent' ? `color-mix(in srgb, var(--w-accent) ${Math.round(Math.min(1, alpha * 2.2) * 100)}%, transparent)` : `rgba(0,0,0,${+alpha.toFixed(3)})`
      const dx = dir === 'left' ? -y * 0.8 : dir === 'right' ? y * 0.8 : 0
      const dy = dir === 'around' ? 0 : dir === 'below' ? y : y * 0.6
      const spread = dir === 'around' ? Math.round(y / 3) : 0
      return `${+dx.toFixed(1)}px ${+dy.toFixed(1)}px ${blur}px ${spread}px ${c}`
    })
    .join(', ')
}
