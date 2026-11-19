// Group and Stack: container widgets that hold other widgets. A container lists its members' ids in
// `children`; the members stay in the board's widget list (keeping their own settings, style, data and
// the rect they had before grouping) but aren't laid out on the grid themselves — the container draws
// them inside its own card. Pure functions over boards, unit-tested.
import type { Board, Rect, WidgetInstance } from './model'

export const CONTAINER_TYPES: ReadonlySet<string> = new Set(['group', 'stack'])
/** Most members one container holds. */
export const MAX_MEMBERS = 8

export const isContainer = (w: WidgetInstance | undefined): boolean => !!w && CONTAINER_TYPES.has(w.type)

/**
 * Make membership consistent: members must exist, can't be containers themselves, belong to one
 * container only (the first that lists them) and appear once. Containers keep at most MAX_MEMBERS.
 */
export function cleanMembership(widgets: WidgetInstance[]): WidgetInstance[] {
  const byId = new Map(widgets.map((w) => [w.id, w]))
  const taken = new Set<string>()
  return widgets.map((w) => {
    if (!isContainer(w)) return w.children ? dropChildren(w) : w
    const kids = (w.children ?? []).filter((id) => {
      const m = byId.get(id)
      if (!m || isContainer(m) || taken.has(id) || id === w.id) return false
      taken.add(id)
      return true
    })
    const next = kids.slice(0, MAX_MEMBERS)
    for (const id of kids.slice(MAX_MEMBERS)) taken.delete(id)
    return sameList(next, w.children) ? w : { ...w, children: next }
  })
}

function dropChildren(w: WidgetInstance): WidgetInstance {
  const rest = { ...w }
  delete rest.children
  return rest
}

const sameList = (a: string[], b: string[] | undefined) => !!b && a.length === b.length && a.every((x, i) => x === b[i])

/** Ids of every widget that sits inside a container. */
export function memberIds(widgets: WidgetInstance[]): Set<string> {
  const out = new Set<string>()
  for (const w of widgets) if (isContainer(w)) for (const id of w.children ?? []) out.add(id)
  return out
}

/** The container holding `id`, if any. */
export function containerOf(widgets: WidgetInstance[], id: string): WidgetInstance | undefined {
  return widgets.find((w) => isContainer(w) && w.children?.includes(id))
}

/** Widgets on the grid (not inside a container). */
export function topLevel(widgets: WidgetInstance[]): WidgetInstance[] {
  const m = memberIds(widgets)
  return widgets.filter((w) => !m.has(w.id))
}

/**
 * Remove widgets: removing a container removes its members too; removing a member takes it out of its
 * container. Returns the new list and every id that went (for data cleanup / toasts).
 */
export function removeWidgets(widgets: WidgetInstance[], ids: Iterable<string>): { widgets: WidgetInstance[]; removed: Set<string> } {
  const removed = new Set(ids)
  for (const w of widgets) if (removed.has(w.id) && isContainer(w)) for (const c of w.children ?? []) removed.add(c)
  const out = widgets.filter((w) => !removed.has(w.id)).map((w) => (isContainer(w) && w.children?.some((c) => removed.has(c)) ? { ...w, children: w.children.filter((c) => !removed.has(c)) } : w))
  return { widgets: out, removed }
}

/** The smallest rect covering some rects. */
export function bounds(rects: Rect[]): Rect {
  const x = Math.min(...rects.map((r) => r.x))
  const y = Math.min(...rects.map((r) => r.y))
  const r = Math.max(...rects.map((r) => r.x + r.w))
  const b = Math.max(...rects.map((r) => r.y + r.h))
  return { x, y, w: r - x, h: b - y }
}

/**
 * Put `ids` into a new container placed over their combined area (clamped to the container's size
 * limits). Containers and members of other containers in the selection are skipped. Returns null when
 * fewer than two widgets can be grouped.
 */
export function groupInto(board: Board, ids: string[], container: WidgetInstance, limits: { min: { w: number; h: number }; max: { w: number; h: number } }, cols: number): Board | null {
  const inGroups = memberIds(board.widgets)
  const pick = ids.map((id) => board.widgets.find((w) => w.id === id)).filter((w): w is WidgetInstance => !!w && !isContainer(w) && !inGroups.has(w.id)).slice(0, MAX_MEMBERS)
  if (pick.length < 2) return null
  const area = bounds(pick.map((w) => w.rect))
  const freeform = board.mode === 'freeform'
  const rect = freeform
    ? area
    : {
        x: Math.min(area.x, Math.max(0, cols - limits.min.w)),
        y: area.y,
        w: Math.min(limits.max.w, Math.max(limits.min.w, area.w)),
        h: Math.min(limits.max.h, Math.max(limits.min.h, area.h))
      }
  // Members keep the order they had on the board: top to bottom, then left to right.
  pick.sort((a, b) => a.rect.y - b.rect.y || a.rect.x - b.rect.x)
  const c: WidgetInstance = { ...container, rect, children: pick.map((w) => w.id), z: Math.max(0, ...pick.map((w) => w.z)) }
  // Members drop their per-width layouts (they aren't on the grid while grouped).
  const memberSet = new Set(c.children)
  const widgets = board.widgets.map((w) => (memberSet.has(w.id) ? { ...w, layouts: undefined, locked: undefined, pinned: undefined } : w))
  return { ...board, widgets: [...widgets, c] }
}

/**
 * Take members out of their container. With `all`, the container goes too (Ungroup). Members go back
 * to the container's area, laid out left to right, top to bottom (the layout engine resolves overlaps).
 */
export function takeOut(board: Board, containerId: string, memberIds?: string[]): Board {
  const c = board.widgets.find((w) => w.id === containerId)
  if (!c || !isContainer(c)) return board
  const out = new Set(memberIds ?? c.children ?? [])
  const keep = (c.children ?? []).filter((id) => !out.has(id))
  const dissolve = !memberIds || keep.length === 0
  const freeform = board.mode === 'freeform'
  let cx = c.rect.x
  let cy = dissolve ? c.rect.y : c.rect.y + c.rect.h
  let rowH = 0
  const right = c.rect.x + Math.max(c.rect.w, 1)
  const placed = new Map<string, Rect>()
  for (const id of c.children ?? []) {
    if (!out.has(id)) continue
    const m = board.widgets.find((w) => w.id === id)
    if (!m) continue
    const { w, h } = m.rect
    if (cx + w > right && cx > c.rect.x) {
      cx = c.rect.x
      cy += rowH + (freeform ? 12 : 0)
      rowH = 0
    }
    placed.set(id, { x: cx, y: cy, w, h })
    cx += w + (freeform ? 12 : 0)
    rowH = Math.max(rowH, h)
  }
  const widgets = board.widgets
    .filter((w) => !(dissolve && w.id === c.id))
    .map((w) => {
      if (w.id === c.id) return { ...w, children: keep }
      const r = placed.get(w.id)
      return r ? { ...w, rect: r } : w
    })
  return { ...board, widgets }
}

/** Move a member one place earlier or later inside its container. */
export function reorderMember(board: Board, containerId: string, memberId: string, delta: -1 | 1): Board {
  return {
    ...board,
    widgets: board.widgets.map((w) => {
      if (w.id !== containerId || !w.children) return w
      const i = w.children.indexOf(memberId)
      const j = i + delta
      if (i < 0 || j < 0 || j >= w.children.length) return w
      const kids = [...w.children]
      ;[kids[i], kids[j]] = [kids[j], kids[i]]
      return { ...w, children: kids }
    })
  }
}

/**
 * Copies of some widgets with fresh ids, keeping containers whole: a container's members are copied
 * with it (whether or not they were in the list) and its `children` point at the copies. Members whose
 * container isn't copied become ordinary widgets. Returns copies plus [old, new] id pairs (for data).
 */
export function copyWithMembers(all: WidgetInstance[], src: WidgetInstance[], newId: () => string): { items: WidgetInstance[]; pairs: [string, string][]; members: Set<string> } {
  const byId = new Map(all.map((w) => [w.id, w]))
  for (const s of src) if (!byId.has(s.id)) byId.set(s.id, s)
  const chosen = new Map<string, WidgetInstance>()
  for (const s of src) {
    chosen.set(s.id, s)
    if (isContainer(s)) for (const c of s.children ?? []) {
      const m = byId.get(c)
      if (m && !isContainer(m)) chosen.set(c, m)
    }
  }
  const ids = new Map([...chosen.keys()].map((id) => [id, newId()]))
  const members = new Set<string>()
  const items: WidgetInstance[] = []
  for (const w of chosen.values()) {
    const copy: WidgetInstance = { ...structuredClone(w), id: ids.get(w.id)! }
    if (isContainer(w)) {
      copy.children = (w.children ?? []).filter((c) => ids.has(c)).map((c) => ids.get(c)!)
      for (const c of copy.children) members.add(c)
    } else delete copy.children
    items.push(copy)
  }
  return { items, pairs: [...ids], members }
}
