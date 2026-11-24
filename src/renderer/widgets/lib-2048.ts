// 2048 game logic: pure functions on a 4×4 grid (0 = empty), unit-tested.

export type Grid = number[][]
export type Dir = 'left' | 'right' | 'up' | 'down'

export const emptyGrid = (): Grid => Array.from({ length: 4 }, () => [0, 0, 0, 0])

/** Slide one row to the left, merging equal neighbours once. Returns the row and points scored. */
export function slideRow(row: number[]): { row: number[]; score: number } {
  const tiles = row.filter((x) => x)
  const out: number[] = []
  let score = 0
  for (let i = 0; i < tiles.length; i++) {
    if (tiles[i] === tiles[i + 1]) {
      out.push(tiles[i] * 2)
      score += tiles[i] * 2
      i++
    } else out.push(tiles[i])
  }
  while (out.length < 4) out.push(0)
  return { row: out, score }
}

const transpose = (g: Grid): Grid => g[0].map((_, c) => g.map((r) => r[c]))

export function move(g: Grid, dir: Dir): { grid: Grid; score: number; moved: boolean } {
  let rows = dir === 'up' || dir === 'down' ? transpose(g) : g.map((r) => [...r])
  if (dir === 'right' || dir === 'down') rows = rows.map((r) => [...r].reverse())
  let score = 0
  rows = rows.map((r) => {
    const s = slideRow(r)
    score += s.score
    return s.row
  })
  if (dir === 'right' || dir === 'down') rows = rows.map((r) => [...r].reverse())
  const grid = dir === 'up' || dir === 'down' ? transpose(rows) : rows
  const moved = grid.some((r, i) => r.some((x, j) => x !== g[i][j]))
  return { grid, score, moved }
}

/** Put a 2 (90%) or 4 (10%) in a random empty cell. */
export function addTile(g: Grid, rnd = Math.random): Grid {
  const empty: [number, number][] = []
  g.forEach((r, i) => r.forEach((x, j) => !x && empty.push([i, j])))
  if (!empty.length) return g
  const [i, j] = empty[Math.floor(rnd() * empty.length)]
  const next = g.map((r) => [...r])
  next[i][j] = rnd() < 0.9 ? 2 : 4
  return next
}

export function canMove(g: Grid): boolean {
  return (['left', 'right', 'up', 'down'] as Dir[]).some((d) => move(g, d).moved)
}

export const maxTile = (g: Grid): number => Math.max(...g.flat())
