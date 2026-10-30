// The Vertex mark: a single point where three lines meet, one line per accent.

export const LOGO_POINT = { x: 50, y: 54 }
export const LOGO_ENDS = [
  { x: 16, y: 22 }, // accent 1
  { x: 86, y: 30 }, // accent 2
  { x: 42, y: 90 } // accent 3
]

export function logoSvg(accents: [string, string, string], opts: { size?: number; dot?: string; stroke?: number } = {}): string {
  const size = opts.size ?? 24
  const sw = opts.stroke ?? 9
  const dot = opts.dot ?? 'currentColor'
  const lines = LOGO_ENDS.map(
    (e, i) =>
      `<line x1="${LOGO_POINT.x}" y1="${LOGO_POINT.y}" x2="${e.x}" y2="${e.y}" stroke="${accents[i]}" stroke-width="${sw}" stroke-linecap="round"/>`
  ).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${size}" height="${size}" aria-label="Vertex" role="img">${lines}<circle cx="${LOGO_POINT.x}" cy="${LOGO_POINT.y}" r="${sw * 1.15}" fill="${dot}"/></svg>`
}
