// Undo / redo for board edits: a bounded stack of whole-board snapshots. Boards are immutable values
// (every edit makes a new object and reuses unchanged widgets), so a snapshot costs almost nothing.

export class History<T> {
  private past: T[] = []
  private future: T[] = []
  private lastKey = ''
  private lastAt = 0

  constructor(
    readonly limit = 100,
    /**
     * Edits with the same key within this many ms count as one step (typing in a field, dragging a
     * slider). Only keys naming a target (`kind:target`) merge; plain action names never do.
     */
    readonly coalesceMs = 800
  ) {}

  /** Record the state *before* an edit. A `kind:target` key merges a quick run of the same edit into one step. */
  record(before: T, key = '', now = Date.now()): void {
    if (key.includes(':') && key === this.lastKey && now - this.lastAt < this.coalesceMs) {
      this.lastAt = now
      this.future = []
      return
    }
    this.past.push(before)
    if (this.past.length > this.limit) this.past.shift()
    this.future = []
    this.lastKey = key
    this.lastAt = now
  }

  /** Step back: give the current state, get the one to show (or null when there's nothing to undo). */
  undo(current: T): T | null {
    const prev = this.past.pop()
    if (prev === undefined) return null
    this.future.push(current)
    this.lastKey = ''
    return prev
  }

  redo(current: T): T | null {
    const next = this.future.pop()
    if (next === undefined) return null
    this.past.push(current)
    this.lastKey = ''
    return next
  }

  get canUndo(): boolean {
    return this.past.length > 0
  }
  get canRedo(): boolean {
    return this.future.length > 0
  }

  clear(): void {
    this.past = []
    this.future = []
    this.lastKey = ''
  }
}
