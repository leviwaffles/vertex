// Widget settings schemas. Every widget declares its settings as a list of fields; the settings form
// is generated from it (edit mode), and saved values are always validated against it, so a corrupt or
// imported board can never hand a widget a value of the wrong type.

export type FieldType = 'text' | 'textarea' | 'number' | 'slider' | 'toggle' | 'select' | 'accent' | 'color' | 'list' | 'file' | 'url' | 'secret' | 'date' | 'folder' | 'code'

interface Base {
  key: string
  label: string
  help?: string
  /** Only show this field when another field has one of these values. */
  showIf?: { key: string; is: unknown[] }
}

export type Field =
  | (Base & { type: 'text' | 'textarea'; default: string; placeholder?: string; max?: number })
  | (Base & { type: 'url'; default: string; placeholder?: string })
  /** An API key or token. Stored encrypted in main (never in settings, exports or share codes); the value here is always ''. Top level only. */
  | (Base & { type: 'secret'; default: ''; placeholder?: string })
  /** A date (YYYY-MM-DD), or a date and time (YYYY-MM-DDTHH:MM) with `time`. '' = not set. */
  | (Base & { type: 'date'; default: string; time?: boolean })
  | (Base & { type: 'number' | 'slider'; default: number; min: number; max: number; step?: number; unit?: string })
  | (Base & { type: 'toggle'; default: boolean })
  | (Base & { type: 'select'; default: string; options: { value: string; label: string }[] })
  | (Base & { type: 'accent'; default: AccentChoice })
  | (Base & { type: 'color'; default: string })
  | (Base & { type: 'file'; default: string; accept: 'image' })
  /** Source code for the Custom code widget (HTML, CSS or JavaScript), edited in a code box. */
  | (Base & { type: 'code'; default: string; lang: 'html' | 'css' | 'js'; max?: number })
  /** A copied folder of photos (main keeps the copies); the value is the set's name. */
  | (Base & { type: 'folder'; default: string })
  | (Base & { type: 'list'; default: Record<string, unknown>[]; item: Field[]; maxItems?: number; itemLabel?: string })

/** "inherit" follows the accent role system; 1–3 picks an accent directly. */
export type AccentChoice = 'inherit' | 1 | 2 | 3

export type SettingsSchema = Field[]
export type WidgetSettings = Record<string, unknown>

const HEX = /^#[0-9a-f]{6}$/i

/** Defaults for a schema (a fresh widget's settings). */
export function defaultsFor(schema: SettingsSchema): WidgetSettings {
  const out: WidgetSettings = {}
  for (const f of schema) out[f.key] = structuredClone(f.default)
  return out
}

function validUrl(v: string): boolean {
  if (v === '') return true
  try {
    const u = new URL(v)
    return u.protocol === 'https:' || u.protocol === 'http:'
  } catch {
    return false
  }
}

/** Coerce one value to a field's type; anything invalid falls back to the field's default. */
export function coerceField(f: Field, v: unknown): unknown {
  switch (f.type) {
    case 'code':
      return typeof v === 'string' ? v.slice(0, f.max ?? 100_000) : f.default
    case 'text':
    case 'textarea':
      return typeof v === 'string' ? v.slice(0, f.max ?? (f.type === 'text' ? 500 : 100_000)) : f.default
    case 'url':
      return typeof v === 'string' && v.length <= 4000 && validUrl(v.trim()) ? v.trim() : f.default
    case 'secret':
      return ''
    case 'date':
      return typeof v === 'string' && (v === '' || (f.time ? /^\d{4}-\d\d-\d\d(T\d\d:\d\d)?$/ : /^\d{4}-\d\d-\d\d$/).test(v)) ? v : f.default
    case 'file':
      return typeof v === 'string' && v.length <= 500 && !/[\\/]\.\.|^\.\./.test(v) ? v : f.default
    case 'folder':
      return typeof v === 'string' && (v === '' || /^set[A-Za-z0-9_-]{1,40}$/.test(v)) ? v : f.default
    case 'number':
    case 'slider': {
      const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN
      if (!Number.isFinite(n)) return f.default
      const step = f.step ?? 0
      const c = Math.min(f.max, Math.max(f.min, n))
      return step ? Math.round(c / step) * step : c
    }
    case 'toggle':
      return typeof v === 'boolean' ? v : f.default
    case 'select':
      return typeof v === 'string' && f.options.some((o) => o.value === v) ? v : f.default
    case 'accent':
      return v === 'inherit' || v === 1 || v === 2 || v === 3 ? v : f.default
    case 'color':
      return typeof v === 'string' && HEX.test(v) ? v.toUpperCase() : f.default
    case 'list': {
      if (!Array.isArray(v)) return structuredClone(f.default)
      return v
        .slice(0, f.maxItems ?? 200)
        .filter((x) => x && typeof x === 'object' && !Array.isArray(x))
        .map((x) => validateSettings(f.item, x as Record<string, unknown>, true))
    }
  }
}

/**
 * Validate settings against a schema: known keys only, each coerced to its type. `keepId` keeps an
 * `id` string on list items (used to track rows across edits).
 */
export function validateSettings(schema: SettingsSchema, raw: unknown, keepId = false): WidgetSettings {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  const out: WidgetSettings = {}
  for (const f of schema) out[f.key] = f.key in src ? coerceField(f, src[f.key]) : structuredClone(f.default)
  if (keepId && typeof src.id === 'string' && src.id.length <= 40) out.id = src.id
  return out
}

/** Whether a field is visible given the current values (for showIf). */
export function fieldVisible(f: Field, values: WidgetSettings): boolean {
  return !f.showIf || f.showIf.is.includes(values[f.showIf.key])
}

/** Every URL-typed value in an instance's settings (including URL fields inside lists). */
export function settingsUrls(fields: Field[], values: Record<string, unknown>): string[] {
  const out: string[] = []
  for (const f of fields) {
    const v = values[f.key]
    if (f.type === 'url' && typeof v === 'string' && v) out.push(v)
    if (f.type === 'list' && Array.isArray(v)) for (const item of v) if (item && typeof item === 'object') out.push(...settingsUrls(f.item, item as Record<string, unknown>))
  }
  return out
}
