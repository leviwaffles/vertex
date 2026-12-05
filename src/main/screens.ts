// Placing windows on the right screen (with several monitors). Pure functions over screen rectangles:
// unit-tested. Rectangles are in Electron's screen coordinates (DIPs).

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

const overlap = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))

/** The screen a rectangle is mostly on (the first one if it's on none). */
export function areaOf(areas: Rect[], r: Rect): Rect {
  let best = areas[0]
  let most = -1
  for (const a of areas) {
    const o = overlap(a, r)
    if (o > most) {
      most = o
      best = a
    }
  }
  return best
}

/** Moved (not resized, unless it's bigger than the area) to lie inside `area`. */
export function insideArea(r: Rect, area: Rect): Rect {
  const width = Math.min(r.width, area.width)
  const height = Math.min(r.height, area.height)
  return {
    x: Math.round(Math.max(area.x, Math.min(r.x, area.x + area.width - width))),
    y: Math.round(Math.max(area.y, Math.min(r.y, area.y + area.height - height))),
    width: Math.round(width),
    height: Math.round(height)
  }
}

/**
 * Where a new window goes: on the screen of the window it came from, centred there, at the size asked for
 * (or a comfortable default). If a position is asked for, there, kept inside whichever screen that is.
 */
export function onScreenOf(areas: Rect[], from: Rect, asked: { x?: number; y?: number; width?: number; height?: number } = {}): Rect {
  const home = areaOf(areas, from)
  const width = asked.width && asked.width > 0 ? asked.width : Math.min(1360, Math.round(home.width * 0.85))
  const height = asked.height && asked.height > 0 ? asked.height : Math.min(900, Math.round(home.height * 0.88))
  if (typeof asked.x === 'number' && typeof asked.y === 'number') {
    const at = { x: asked.x, y: asked.y, width, height }
    const area = areas.some((a) => overlap(a, at) > 0) ? areaOf(areas, at) : home
    return insideArea(at, area)
  }
  return insideArea({ x: home.x + (home.width - width) / 2, y: home.y + (home.height - height) / 2, width, height }, home)
}
