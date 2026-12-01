// Working with the set of boards: which boards a workspace sees, which one a new tab opens on (last
// used, a fixed board, or a schedule by time of day), and importing boards from files or share codes.
// Everything imported is untrusted: it's validated like a damaged file, gets fresh ids, and any
// custom code inside stays switched off until approved.
import { widgetDef } from './catalog'
import { settingsUrls } from './schema'
import { cleanBoard, newId, type Board, type BoardsDoc, type WidgetInstance } from './model'

/** Boards shown in a workspace (shared boards included). Falls back to all boards if none match. */
export function boardsFor(doc: BoardsDoc, workspaceId: string): Board[] {
  const mine = doc.boards.filter((b) => b.workspaces === 'all' || b.workspaces.includes(workspaceId))
  return mine.length ? mine : doc.boards
}

const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}

/** The schedule entry in effect at `mins` after midnight: the latest start not after now (wrapping to yesterday's last). */
export function scheduledBoard(schedule: { from: string; boardId: string }[], mins: number): string | undefined {
  if (!schedule.length) return undefined
  const sorted = [...schedule].sort((a, b) => minutes(a.from) - minutes(b.from))
  let pick = sorted[sorted.length - 1]
  for (const s of sorted) if (minutes(s.from) <= mins) pick = s
  return pick.boardId
}

/** The board a new tab in this workspace opens on. */
export function pickBoard(doc: BoardsDoc, workspaceId: string, now = new Date()): Board {
  const list = boardsFor(doc, workspaceId)
  const o = doc.openOn
  const want =
    o.mode === 'fixed' ? o.boardId : o.mode === 'schedule' ? scheduledBoard((o.schedule ?? []).filter((s) => list.some((b) => b.id === s.boardId)), now.getHours() * 60 + now.getMinutes()) : undefined
  return list.find((b) => b.id === want) ?? list.find((b) => b.id === doc.lastBoard[workspaceId]) ?? list[0]
}

// ---------------- export / import ----------------
export interface BoardsExport {
  vertexBoards: 1
  exportedAt: string
  boards: Board[]
  /** Widget data by instance id (notes text, to-dos…), when exported "with data". */
  data?: Record<string, unknown>
}

export const MAX_IMPORT_BOARDS = 30
export const MAX_DATA_ITEM = 2_000_000
export const MAX_DATA_TOTAL = 20_000_000

export function exportBoards(boards: Board[], data?: Record<string, unknown>): BoardsExport {
  return { vertexBoards: 1, exportedAt: new Date().toISOString(), boards, ...(data ? { data } : {}) }
}

export interface ImportResult {
  boards: Board[]
  /** Data for the new instance ids. */
  data: Map<string, unknown>
  /** Widgets dropped because their type is unknown or they were malformed. */
  skipped: number
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** Does this widget load addresses that come from its settings? (Custom code has its own switch.) */
function callsTypedHosts(w: WidgetInstance): boolean {
  const def = widgetDef(w.type)
  return !!def && w.type !== 'customcode' && def.permissions.includes('network') && settingsUrls(def.settings, w.settings).length > 0
}

/**
 * Validate an export (file or share code) and give every board and widget a fresh id, so imports
 * never collide with or overwrite existing boards and data. Throws a readable error for junk.
 *
 * With `hold` (anything from outside: files, share codes, themes) widgets whose settings name web
 * addresses (Embed, feeds, Custom data…) are held: they load nothing until you turn them on. Without it
 * (your own board, duplicated), what you already decided is kept.
 */
export function importBoards(raw: unknown, opts: { hold?: boolean } = { hold: true }): ImportResult {
  if (!isObj(raw) || raw.vertexBoards !== 1 || !Array.isArray(raw.boards)) throw new Error('That isn’t a Vertex board export.')
  const dataIn = isObj(raw.data) ? raw.data : {}
  const out: Board[] = []
  const data = new Map<string, unknown>()
  let skipped = 0
  let total = 0
  for (const b of raw.boards.slice(0, MAX_IMPORT_BOARDS)) {
    const given = isObj(b) && Array.isArray(b.widgets) ? b.widgets.length : 0
    // Fresh board id first so a hostile id can't be used, then validate everything else.
    const clean = isObj(b) && Array.isArray(b.widgets) ? cleanBoard({ ...b, id: newId('b') }) : null
    if (!clean) {
      skipped += given
      continue
    }
    skipped += Math.max(0, Math.min(given, 400) - clean.widgets.length)
    const ids = new Map<string, string>()
    const widgets = clean.widgets.map((w) => {
      const id = newId('w')
      ids.set(w.id, id)
      if (!opts.hold) return { ...w, id }
      // Imported custom code never runs until you approve it.
      const { approved: _approved, held: _held, ...rest } = w
      void _approved
      void _held
      return { ...rest, id, ...(callsTypedHosts(w) ? { held: true } : {}) }
    })
    for (const w of widgets) if (w.children) w.children = w.children.map((c) => ids.get(c)).filter((c): c is string => !!c)
    for (const [oldId, newWid] of ids) {
      if (!(oldId in dataIn)) continue
      const json = JSON.stringify(dataIn[oldId] ?? null)
      if (json.length > MAX_DATA_ITEM || total + json.length > MAX_DATA_TOTAL) continue
      total += json.length
      data.set(newWid, JSON.parse(json))
    }
    out.push({ ...clean, widgets })
  }
  if (!out.length) throw new Error('That export has no boards Vertex can use.')
  return { boards: out, data, skipped }
}
