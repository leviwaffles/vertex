// The message protocol between the board and a sandboxed widget box (vertex://widgetbox, used by the
// Custom code widget). The box is an iframe with sandbox="allow-scripts" (opaque origin, no IPC, no
// network); everything it can do goes through these messages, and both sides validate every message.

export const BOX_VERSION = 1
export const BOX_CALLS = ['storage.get', 'storage.set', 'fetch', 'open'] as const
export type BoxCall = (typeof BOX_CALLS)[number]

/** Board → box. */
export type ToBox =
  | { vx: 1; t: 'init'; code: string; settings: Record<string, unknown>; theme: Record<string, string>; size: { w: number; h: number } }
  | { vx: 1; t: 'settings'; settings: Record<string, unknown> }
  | { vx: 1; t: 'theme'; theme: Record<string, string> }
  | { vx: 1; t: 'size'; size: { w: number; h: number } }
  | { vx: 1; t: 'reply'; id: number; ok: boolean; value?: unknown; error?: string }

/** Box → board. */
export type FromBox =
  | { vx: 1; t: 'ready' }
  | { vx: 1; t: 'call'; id: number; method: BoxCall; args: unknown[] }
  | { vx: 1; t: 'height'; h: number }
  | { vx: 1; t: 'error'; message: string }

export const MAX_CODE = 200_000
const MAX_MESSAGE = 300_000
const MAX_STORAGE = 200_000

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)

function jsonSize(x: unknown): number {
  try {
    return JSON.stringify(x)?.length ?? 0
  } catch {
    return Infinity
  }
}

/** Validate a message from the box (untrusted). Returns null for anything malformed or oversized. */
export function parseFromBox(raw: unknown): FromBox | null {
  if (!isObj(raw) || raw.vx !== BOX_VERSION || typeof raw.t !== 'string') return null
  if (jsonSize(raw) > MAX_MESSAGE) return null
  switch (raw.t) {
    case 'ready':
      return { vx: 1, t: 'ready' }
    case 'height':
      return typeof raw.h === 'number' && Number.isFinite(raw.h) ? { vx: 1, t: 'height', h: Math.max(0, Math.min(4000, Math.round(raw.h))) } : null
    case 'error':
      return typeof raw.message === 'string' ? { vx: 1, t: 'error', message: raw.message.slice(0, 500) } : null
    case 'call': {
      if (!Number.isInteger(raw.id) || (raw.id as number) < 0 || !BOX_CALLS.includes(raw.method as BoxCall) || !Array.isArray(raw.args) || raw.args.length > 3) return null
      const method = raw.method as BoxCall
      const args = raw.args
      if (method === 'storage.set' && jsonSize(args[0]) > MAX_STORAGE) return null
      if ((method === 'fetch' || method === 'open') && (typeof args[0] !== 'string' || args[0].length > 2048)) return null
      if (method === 'open' && !/^https?:\/\//i.test(args[0] as string)) return null
      if (method === 'fetch' && args[1] !== undefined && !isObj(args[1])) return null
      return { vx: 1, t: 'call', id: raw.id as number, method, args }
    }
  }
  return null
}

/** Validate a message from the board (inside the box; only the parent window is listened to). */
export function parseToBox(raw: unknown): ToBox | null {
  if (!isObj(raw) || raw.vx !== BOX_VERSION || typeof raw.t !== 'string') return null
  switch (raw.t) {
    case 'init':
      return typeof raw.code === 'string' && raw.code.length <= MAX_CODE && isObj(raw.settings) && isObj(raw.theme) && isObj(raw.size) ? (raw as ToBox) : null
    case 'settings':
      return isObj(raw.settings) ? (raw as ToBox) : null
    case 'theme':
      return isObj(raw.theme) ? (raw as ToBox) : null
    case 'size':
      return isObj(raw.size) ? (raw as ToBox) : null
    case 'reply':
      return Number.isInteger(raw.id) && typeof raw.ok === 'boolean' ? (raw as ToBox) : null
  }
  return null
}

/** Only these CSS variables are passed into the box (colors, radius, fonts), so theme data stays small. */
export const BOX_THEME_VARS = ['--bg', '--surface', '--surface-2', '--text', '--text-2', '--border', '--hover', '--accent-1', '--accent-2', '--accent-3', '--radius', '--radius-sm', '--on-accent-1', '--on-accent-2', '--on-accent-3', '--a-widgetPrimary', '--on-a-widgetPrimary', '--ink-s-widgetPrimary', '--a-widgetData', '--a-widgetHighlight']

export function cleanTheme(theme: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const k of BOX_THEME_VARS) {
    const v = theme[k]
    // Values are plain CSS tokens; nothing that could close a declaration or load a URL.
    if (typeof v === 'string' && v.length <= 200 && !/[;{}<>]|url\(|expression\(/i.test(v)) out[k] = v
  }
  return out
}
