// Palette generator: harmonious accent sets in OKLCH, with locked colors kept and used as the anchor.
// Also reads palettes pasted as coolors.co links or lists of hex codes.
import { hexToOklch, isHex, normalizeHex, oklchToHex } from './color'

export type Harmony = 'auto' | 'analogous' | 'complementary' | 'split' | 'triadic' | 'monochrome'

export const HARMONIES: { id: Harmony; label: string }[] = [
  { id: 'auto', label: 'Any' },
  { id: 'analogous', label: 'Analogous' },
  { id: 'complementary', label: 'Complementary' },
  { id: 'split', label: 'Split complementary' },
  { id: 'triadic', label: 'Triadic' },
  { id: 'monochrome', label: 'Monochrome' }
]

const wrap = (h: number) => ((h % 360) + 360) % 360

/** Hue offsets from the anchor color for each slot after it. */
function offsets(harmony: Exclude<Harmony, 'auto'>, rand: () => number): [number, number] {
  const j = () => (rand() - 0.5) * 16 // a little wobble so repeats differ
  switch (harmony) {
    case 'analogous':
      return [28 + j(), -28 + j()]
    case 'complementary':
      return [180 + j(), 180 + 30 + j()]
    case 'split':
      return [150 + j(), 210 + j()]
    case 'triadic':
      return [120 + j(), 240 + j()]
    case 'monochrome':
      return [j() / 2, j() / 2]
  }
}

/**
 * New accents for every unlocked slot. Accent 1 leans deep (it's used for buttons and text-like UI),
 * Accents 2 and 3 lighter and livelier. Locked slots are kept; the first locked one sets the hue.
 */
export function generatePalette(rand: () => number, harmony: Harmony, current: string[], locked: boolean[]): [string, string, string] {
  const kind: Exclude<Harmony, 'auto'> = harmony === 'auto' ? (['analogous', 'complementary', 'split', 'triadic'] as const)[Math.floor(rand() * 4)] : harmony
  const anchorIdx = locked.findIndex((l, i) => l && isHex(current[i]))
  let hues: number[]
  if (anchorIdx >= 0) {
    const base = hexToOklch(current[anchorIdx]).h
    const [a, b] = offsets(kind, rand)
    // Spread the remaining hues around the anchor in slot order.
    const others = [0, 1, 2].filter((i) => i !== anchorIdx)
    hues = [0, 0, 0]
    hues[anchorIdx] = base
    hues[others[0]] = wrap(base + a)
    hues[others[1]] = wrap(base + b)
  } else {
    const base = rand() * 360
    const [a, b] = offsets(kind, rand)
    hues = [base, wrap(base + a), wrap(base + b)]
  }
  const mono = kind === 'monochrome'
  return [0, 1, 2].map((i) => {
    if (locked[i] && isHex(current[i])) return normalizeHex(current[i])
    const l = i === 0 ? 0.3 + rand() * 0.16 : mono ? (i === 1 ? 0.55 : 0.72) + rand() * 0.08 : 0.55 + rand() * 0.17
    const c = mono ? 0.05 + rand() * 0.07 : 0.07 + rand() * 0.1
    return oklchToHex({ l, c, h: hues[i] })
  }) as [string, string, string]
}

/**
 * Hex colors from pasted text: a coolors.co link (`coolors.co/051436-6c8ebf-d9826b`, also the
 * `/palette/` form), or any text with hex codes (`#051436, #6C8EBF`). Returns normalized `#rrggbb`, no repeats.
 */
export function parseColorList(text: string): string[] {
  const out: string[] = []
  const add = (h: string) => {
    const hex = normalizeHex('#' + h.replace(/^#/, ''))
    if (isHex(hex) && !out.includes(hex)) out.push(hex)
  }
  const t = text.trim()
  const coolors = t.match(/coolors\.co\/(?:palette\/)?([0-9a-f]{6}(?:-[0-9a-f]{6})+)/i)
  if (coolors) {
    coolors[1].split('-').forEach(add)
    return out.slice(0, 10)
  }
  for (const m of t.matchAll(/#?\b([0-9a-f]{6}|[0-9a-f]{3})\b/gi)) {
    // A bare 3-digit run is too likely to be a number; only accept it with a #.
    if (m[1].length === 3 && !m[0].startsWith('#')) continue
    add(m[1])
  }
  return out.slice(0, 10)
}

/** A coolors.co link for a palette, so it can be opened or shared there. */
export function coolorsLink(colors: string[]): string {
  return 'https://coolors.co/' + colors.map((c) => normalizeHex(c).slice(1).toLowerCase()).join('-')
}
