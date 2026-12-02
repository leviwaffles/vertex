import { describe, expect, it } from 'vitest'
import { cleanDoc, loadDoc, migrateLegacy, newInstance, BOARD_SCHEMA_VERSION } from '../../src/shared/widgets/model'
import { coerceField, defaultsFor, validateSettings, type Field } from '../../src/shared/widgets/schema'
import { CATALOG, widgetDef } from '../../src/shared/widgets/catalog'
import { snapSpan } from '../../src/shared/widgets/fibsize'
import { DEFAULT_WIDGETS } from '../../src/shared/defaults'

const legacy = {
  widgets: DEFAULT_WIDGETS.map((w) => ({ ...w })),
  clockStyle: 'analog' as const,
  hour24: true,
  greeting: 'Levi',
  greetingByTime: true,
  notes: 'buy milk'
}

describe('migration from the old new tab', () => {
  it('keeps every enabled widget in place, at the nearest Fibonacci size, with its options', () => {
    const doc = migrateLegacy(legacy)
    const board = doc.boards[0]
    const enabled = DEFAULT_WIDGETS.filter((w) => w.enabled)
    expect(board.widgets.map((w) => w.type).sort()).toEqual(enabled.map((w) => w.id).sort())
    for (const old of enabled) {
      const w = board.widgets.find((x) => x.type === old.id)!
      expect(w.rect).toMatchObject({ w: snapSpan(old.w), h: snapSpan(old.h) })
      // Everything on the old page was centered, and still is.
      expect(w.rect.x * 2 + w.rect.w).toBe(13)
    }
    expect(board.widgets.find((w) => w.type === 'clock')!.settings.style).toBe('analog')
    expect(board.grid).toEqual({ cols: 13, row: 55, gap: 13 })
  })

  it('carries greeting text and puts the old notes text where a Notes widget can pick it up', () => {
    const withAll = { ...legacy, widgets: legacy.widgets.map((w) => ({ ...w, enabled: true })) }
    const board = migrateLegacy(withAll).boards[0]
    expect(board.widgets.find((w) => w.type === 'greeting')!.settings).toMatchObject({ text: 'Levi', byTime: true })
    expect(board.widgets.some((w) => w.type === 'notes')).toBe(true)
  })

  it('produces a valid document', () => {
    const doc = migrateLegacy(legacy)
    expect(cleanDoc(JSON.parse(JSON.stringify(doc)))).toEqual(doc)
  })
})

describe('validation of stored or imported boards', () => {
  const good = () => JSON.parse(JSON.stringify(migrateLegacy(legacy)))

  it('drops unknown widget types, bad ids and duplicates', () => {
    const doc = good()
    const w = doc.boards[0].widgets
    w.push({ ...w[0], type: 'not-a-widget', id: 'zz1' }, { ...w[0] }, { ...w[0], id: '../evil' })
    const out = cleanDoc(doc)!
    expect(out.boards[0].widgets).toHaveLength(doc.boards[0].widgets.length - 3)
  })

  it('clamps sizes to the widget limits and repairs settings', () => {
    const doc = good()
    const clock = doc.boards[0].widgets.find((x: { type: string }) => x.type === 'clock')
    clock.rect = { x: 0, y: 0, w: 99, h: -4 }
    clock.settings = { style: 'nonsense', showDate: 'yes', extra: '<script>' }
    const out = cleanDoc(doc)!.boards[0].widgets.find((x) => x.type === 'clock')!
    expect(out.rect.w).toBe(widgetDef('clock')!.size.max.w)
    expect(out.rect.h).toBe(1)
    expect(out.settings).toEqual({ style: 'minimal', seconds: false, zone: 'local', hour: 'global', showDate: true, showZone: true })
  })

  it('rejects junk and an empty board list', () => {
    expect(cleanDoc(null)).toBeNull()
    expect(cleanDoc({ boards: [] })).toBeNull()
    expect(loadDoc('{not json}')).toBeNull()
  })

  it('stamps the schema version and keeps a newer file loadable', () => {
    const doc = good()
    expect(loadDoc(doc)!.version).toBe(BOARD_SCHEMA_VERSION)
    expect(loadDoc({ ...doc, version: BOARD_SCHEMA_VERSION + 5 })).not.toBeNull()
  })

  it('grid boards cannot use overlap collision', () => {
    const doc = good()
    doc.boards[0].collision = 'overlap'
    expect(cleanDoc(doc)!.boards[0].collision).toBe('push')
  })
})

describe('settings schema', () => {
  it('fills defaults and coerces each field type', () => {
    const schema: Field[] = [
      { key: 't', label: 'T', type: 'text', default: 'x', max: 3 },
      { key: 'n', label: 'N', type: 'slider', default: 5, min: 0, max: 10, step: 2 },
      { key: 'b', label: 'B', type: 'toggle', default: false },
      { key: 's', label: 'S', type: 'select', default: 'a', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] },
      { key: 'c', label: 'C', type: 'color', default: '#000000' },
      { key: 'a', label: 'A', type: 'accent', default: 'inherit' },
      { key: 'u', label: 'U', type: 'url', default: '' },
      { key: 'l', label: 'L', type: 'list', default: [], item: [{ key: 'name', label: 'Name', type: 'text', default: '' }] }
    ]
    expect(defaultsFor(schema)).toEqual({ t: 'x', n: 5, b: false, s: 'a', c: '#000000', a: 'inherit', u: '', l: [] })
    expect(validateSettings(schema, { t: 'abcdef', n: 7.3, b: 1, s: 'z', c: '#abcdef', a: 2, u: 'javascript:alert(1)', l: [{ name: 'ok', id: 'r1', junk: 1 }, 'bad'] })).toEqual({
      t: 'abc',
      n: 8,
      b: false,
      s: 'a',
      c: '#ABCDEF',
      a: 2,
      u: '',
      l: [{ name: 'ok', id: 'r1' }]
    })
    expect(coerceField(schema[1], 99)).toBe(10)
  })

  it('every catalog widget has valid metadata', () => {
    for (const d of CATALOG) {
      const { min, max, default: def } = d.size
      expect(min.w <= def.w && def.w <= max.w && min.h <= def.h && def.h <= max.h, d.type).toBe(true)
      expect(validateSettings(d.settings, {})).toEqual(defaultsFor(d.settings))
    }
  })

  it('new instances get defaults and a unique id', () => {
    const a = newInstance('clock', { x: 0, y: 0 })
    const b = newInstance('clock', { x: 0, y: 0 })
    expect(a.id).not.toBe(b.id)
    expect(a.rect).toEqual({ x: 0, y: 0, w: 5, h: 3 })
  })
})
