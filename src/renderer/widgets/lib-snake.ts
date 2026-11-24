// Snake game logic: a pure step function, unit-tested. Cells are [x, y]; the head is first.

export type Cell = [number, number]
export type Heading = 'up' | 'down' | 'left' | 'right'

export interface SnakeState {
  w: number
  h: number
  body: Cell[]
  dir: Heading
  /** Turns queued from key presses (at most two, so quick double turns work). */
  queue: Heading[]
  food: Cell
  score: number
  over: boolean
}

const OPP: Record<Heading, Heading> = { up: 'down', down: 'up', left: 'right', right: 'left' }
const STEP: Record<Heading, Cell> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }

export function newSnake(w: number, h: number, rnd = Math.random): SnakeState {
  const cx = Math.floor(w / 2)
  const cy = Math.floor(h / 2)
  const body: Cell[] = [[cx, cy], [cx - 1, cy], [cx - 2, cy]]
  return { w, h, body, dir: 'right', queue: [], food: placeFood(w, h, body, rnd), score: 0, over: false }
}

export function placeFood(w: number, h: number, body: Cell[], rnd = Math.random): Cell {
  const taken = new Set(body.map(([x, y]) => `${x},${y}`))
  const free: Cell[] = []
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!taken.has(`${x},${y}`)) free.push([x, y])
  return free.length ? free[Math.floor(rnd() * free.length)] : [-1, -1]
}

/** Queue a turn; reversing straight into yourself is ignored. */
export function turn(s: SnakeState, d: Heading): SnakeState {
  const last = s.queue[s.queue.length - 1] ?? s.dir
  if (d === last || d === OPP[last] || s.queue.length >= 2) return s
  return { ...s, queue: [...s.queue, d] }
}

export function step(s: SnakeState, walls: 'wrap' | 'solid', rnd = Math.random): SnakeState {
  if (s.over) return s
  const dir = s.queue[0] ?? s.dir
  const queue = s.queue.slice(1)
  const [dx, dy] = STEP[dir]
  let x = s.body[0][0] + dx
  let y = s.body[0][1] + dy
  if (walls === 'wrap') {
    x = (x + s.w) % s.w
    y = (y + s.h) % s.h
  } else if (x < 0 || y < 0 || x >= s.w || y >= s.h) return { ...s, dir, queue, over: true }
  const eats = x === s.food[0] && y === s.food[1]
  // Moving into the tail's old cell is fine when the tail moves away this step.
  const rest = eats ? s.body : s.body.slice(0, -1)
  if (rest.some(([bx, by]) => bx === x && by === y)) return { ...s, dir, queue, over: true }
  const body: Cell[] = [[x, y], ...rest]
  return { ...s, dir, queue, body, food: eats ? placeFood(s.w, s.h, body, rnd) : s.food, score: s.score + (eats ? 1 : 0) }
}
