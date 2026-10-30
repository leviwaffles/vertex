// Keyboard shortcut strings: "Ctrl+Shift+T". Physical key codes are used for letters, digits and
// punctuation so shortcuts work the same with Shift held and on most keyboard layouts.

const CODE_KEYS: Record<string, string> = {
  Equal: '=',
  Minus: '-',
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  BracketLeft: '[',
  BracketRight: ']',
  Backquote: '`',
  NumpadAdd: '=',
  NumpadSubtract: '-'
}
const KEY_NAMES: Record<string, string> = {
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ' ': 'Space',
  Escape: 'Esc'
}

export interface KeyLike {
  key: string
  code: string
  control?: boolean
  ctrlKey?: boolean
  alt?: boolean
  altKey?: boolean
  shift?: boolean
  shiftKey?: boolean
  meta?: boolean
  metaKey?: boolean
}

export function keyName(e: KeyLike): string | null {
  const { key, code } = e
  if (['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'CapsLock'].includes(key)) return null
  if (/^Key[A-Z]$/.test(code)) return code.slice(3)
  if (/^Digit[0-9]$/.test(code)) return code.slice(5)
  if (/^Numpad[0-9]$/.test(code)) return code.slice(6)
  if (CODE_KEYS[code]) return CODE_KEYS[code]
  if (/^F\d{1,2}$/.test(key)) return key
  if (KEY_NAMES[key]) return KEY_NAMES[key]
  if (key.length === 1) return key.toUpperCase()
  return key
}

export function eventToShortcut(e: KeyLike): string | null {
  const k = keyName(e)
  if (!k) return null
  const parts: string[] = []
  if (e.control ?? e.ctrlKey) parts.push('Ctrl')
  if (e.alt ?? e.altKey) parts.push('Alt')
  if (e.shift ?? e.shiftKey) parts.push('Shift')
  if (e.meta ?? e.metaKey) parts.push('Meta')
  parts.push(k)
  return parts.join('+')
}

/** Normalize user-written shortcuts so "shift+ctrl+t" and "Ctrl+Shift+T" match. */
export function normalizeShortcut(s: string): string {
  if (!s) return ''
  const parts = s.split('+').map((p) => p.trim()).filter(Boolean)
  const key = parts.pop() ?? ''
  const mods = new Set(parts.map((p) => p.toLowerCase()))
  const out: string[] = []
  if (mods.has('ctrl') || mods.has('control') || mods.has('commandorcontrol')) out.push('Ctrl')
  if (mods.has('alt')) out.push('Alt')
  if (mods.has('shift')) out.push('Shift')
  if (mods.has('meta') || mods.has('win')) out.push('Meta')
  out.push(key.length === 1 ? key.toUpperCase() : key[0]?.toUpperCase() + key.slice(1))
  return out.join('+')
}

/** Find shortcut conflicts: shortcut -> list of action ids. */
export function findConflicts(map: Record<string, string>): Record<string, string[]> {
  const by: Record<string, string[]> = {}
  for (const [id, sc] of Object.entries(map)) {
    const n = normalizeShortcut(sc)
    if (!n) continue
    ;(by[n] ??= []).push(id)
  }
  return Object.fromEntries(Object.entries(by).filter(([, ids]) => ids.length > 1))
}
