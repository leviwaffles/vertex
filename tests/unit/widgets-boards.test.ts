import { describe, expect, it } from 'vitest'
import { boardsFor, importBoards, pickBoard, scheduledBoard, exportBoards } from '../../src/shared/widgets/collection'
import { decodeBoardCode, encodeBoardCode } from '../../src/shared/widgets/sharecode'
import { availableStarters, starterBoard, STARTERS } from '../../src/shared/widgets/starters'
import { cleanBoard, cleanDoc, migrateLegacy, newBoard, newInstance, type BoardsDoc } from '../../src/shared/widgets/model'
import { overlaps, resolveOverlaps } from '../../src/shared/widgets/layout'
import { widgetDef } from '../../src/shared/widgets/catalog'
import { normalizeSettings } from '../../src/shared/settings'
import { defaultSettings, DEFAULT_WIDGETS } from '../../src/shared/defaults'

const legacy = { widgets: DEFAULT_WIDGETS.map((w) => ({ ...w })), clockStyle: 'minimal' as const, hour24: false, greeting: 'Hello', greetingByTime: true, notes: '' }

function docWith(...names: [string, string[] | 'all'][]): BoardsDoc {
  const base = migrateLegacy(legacy)
  const boards = names.map(([name, ws]) => ({ ...newBoard(name, [newInstance('clock', { x: 0, y: 0 })]), workspaces: ws }))
  return cleanDoc({ ...base, boards })!
}

describe('which board a new tab opens on', () => {
  it('shows a workspace its own boards plus shared ones', () => {
    const doc = docWith(['Home', 'all'], ['School', ['w2']], ['Work', ['w3']])
    expect(boardsFor(doc, 'w2').map((b) => b.name)).toEqual(['Home', 'School'])
    expect(boardsFor(doc, 'w9').map((b) => b.name)).toEqual(['Home'])
  })

  it('falls back to every board when none belong to the workspace', () => {
    const doc = docWith(['A', ['x']], ['B', ['y']])
    expect(boardsFor(doc, 'z')).toHaveLength(2)
  })

  it('schedules by time of day, wrapping past midnight', () => {
    const s = [
      { from: '08:00', boardId: 'school' },
      { from: '17:30', boardId: 'home' }
    ]
    expect(scheduledBoard(s, 9 * 60)).toBe('school')
    expect(scheduledBoard(s, 18 * 60)).toBe('home')
    expect(scheduledBoard(s, 2 * 60)).toBe('home') // still yesterday evening's board
    expect(scheduledBoard([], 600)).toBeUndefined()
  })

  it('last used, fixed and schedule modes', () => {
    const doc = docWith(['Home', 'all'], ['School', 'all'])
    const [home, school] = doc.boards
    expect(pickBoard(doc, 'w1').id).toBe(home.id)
    expect(pickBoard({ ...doc, lastBoard: { w1: school.id } }, 'w1').id).toBe(school.id)
    expect(pickBoard({ ...doc, openOn: { mode: 'fixed', boardId: school.id } }, 'w1').id).toBe(school.id)
    const sched: BoardsDoc = { ...doc, openOn: { mode: 'schedule', schedule: [{ from: '07:00', boardId: school.id }, { from: '16:00', boardId: home.id }] } }
    expect(pickBoard(sched, 'w1', new Date(2026, 10, 17, 10, 0)).id).toBe(school.id)
    expect(pickBoard(sched, 'w1', new Date(2026, 10, 17, 20, 0)).id).toBe(home.id)
  })
})

describe('importing boards (untrusted)', () => {
  const board = () => {
    const b = newBoard('Shared', [newInstance('notes', { x: 0, y: 0 }), newInstance('clock', { x: 4, y: 0 })])
    b.widgets[0].approved = true
    return b
  }

  it('gives everything fresh ids and remaps data', () => {
    const b = board()
    const res = importBoards(JSON.parse(JSON.stringify(exportBoards([b], { [b.widgets[0].id]: { text: 'hi' } }))))
    const [nb] = res.boards
    expect(nb.id).not.toBe(b.id)
    expect(nb.widgets.map((w) => w.id)).not.toContain(b.widgets[0].id)
    expect(res.data.get(nb.widgets[0].id)).toEqual({ text: 'hi' })
    expect(res.skipped).toBe(0)
  })

  it('never keeps an approval flag (custom code stays off until you approve it)', () => {
    const res = importBoards(JSON.parse(JSON.stringify(exportBoards([board()]))))
    expect(res.boards[0].widgets.every((w) => !w.approved)).toBe(true)
  })

  it('drops unknown widgets and counts them, and rejects junk', () => {
    const raw = JSON.parse(JSON.stringify(exportBoards([board()])))
    raw.boards[0].widgets.push({ id: 'zz', type: 'evil', rect: { x: 0, y: 0, w: 1, h: 1 } })
    expect(importBoards(raw).skipped).toBe(1)
    expect(() => importBoards({ boards: [] })).toThrow()
    expect(() => importBoards({ vertexBoards: 1, boards: [{ nope: true }] })).toThrow()
    expect(() => importBoards('{"vertexBoards":1}')).toThrow()
  })

  it('cleans a board background (no path tricks in image names)', () => {
    const b = cleanBoard({ ...board(), background: { mode: 'parallax', settings: { kind: 'image', imagePath: '../../secret.png', density: 9, style: 'dots', junk: 1 } } })!
    expect(b.background.mode).toBe('parallax')
    expect(b.background.settings).toEqual({ density: 1, style: 'dots' })
    const ok = cleanBoard({ ...board(), background: { mode: 'fixed', settings: { kind: 'image', imagePath: 'bgabc123.webp' } } })!
    expect(ok.background.settings).toEqual({ kind: 'image', imagePath: 'bgabc123.webp' })
  })
})

describe('share codes', () => {
  it('round-trips a board (layout only, no data)', async () => {
    const b = board2()
    const code = await encodeBoardCode([b])
    expect(code.startsWith('VXB1-')).toBe(true)
    const res = importBoards(await decodeBoardCode(code))
    expect(res.boards[0].name).toBe('Codes')
    expect(res.boards[0].widgets.map((w) => w.type)).toEqual(['clock', 'search'])
    expect(res.data.size).toBe(0)
  })
  it('rejects damaged and foreign codes', async () => {
    await expect(decodeBoardCode('VX1-abc')).rejects.toThrow(/VXB1-/)
    await expect(decodeBoardCode('VXB1-!!!notbase64')).rejects.toThrow()
    const good = await encodeBoardCode([board2()])
    await expect(decodeBoardCode(good.slice(0, good.length - 12))).rejects.toThrow()
  })
})

function board2() {
  return newBoard('Codes', [newInstance('clock', { x: 0, y: 0 }), newInstance('search', { x: 0, y: 3 })])
}

describe('starter boards', () => {
  it('six are defined; only those whose widgets exist are offered', () => {
    expect(STARTERS.map((s) => s.id)).toEqual(['minimal', 'launcher', 'student', 'focus', 'dashboard', 'studio'])
    const offered = availableStarters().map((s) => s.id)
    expect(offered).toEqual(expect.arrayContaining(['minimal', 'launcher']))
    for (const s of STARTERS) expect(offered.includes(s.id)).toBe(s.pieces.every((p) => !!widgetDef(p.type)))
  })
  it('builds a valid board without overlaps', () => {
    for (const s of availableStarters()) {
      const b = starterBoard(s.id)!
      expect(cleanBoard(JSON.parse(JSON.stringify(b)))).toEqual(b)
      expect(b.widgets.some((a) => b.widgets.some((c) => a !== c && overlaps(a.rect, c.rect)))).toBe(false)
    }
    expect(starterBoard('nope')).toBeNull()
  })
})

describe('layout safety net', () => {
  it('clamps into the columns and removes overlaps in reading order', () => {
    const out = resolveOverlaps(
      [
        { id: 'a', rect: { x: 4, y: 0, w: 8, h: 2 } },
        { id: 'b', rect: { x: 0, y: 1, w: 3, h: 2 } },
        { id: 'c', rect: { x: 1, y: 0, w: 2, h: 2 } }
      ],
      6,
      () => undefined
    )
    expect(out.every((i) => i.rect.x + i.rect.w <= 6)).toBe(true)
    expect(out.some((a) => out.some((b) => a !== b && overlaps(a.rect, b.rect)))).toBe(false)
  })
})

describe('themes can carry a board and widget style', () => {
  it('keeps a valid board and style and drops junk', () => {
    const s = defaultSettings()
    const b = board2()
    const raw = { ...s, themes: [{ id: 't1', name: 'T', light: s.themes[0]?.light ?? { background: '#FCFBF4', surface: '#FFFFFF', text: '#111111', textSecondary: '#555555', border: '#DDDDDD' }, dark: { background: '#111111', surface: '#222222', text: '#EEEEEE', textSecondary: '#AAAAAA', border: '#333333' }, board: b, widgetStyle: { surface: 'glass', radius: 99, nonsense: 1 } }] }
    const n = normalizeSettings(raw)
    expect(n.themes[0].board?.name).toBe('Codes')
    expect(n.themes[0].widgetStyle).toEqual({ surface: 'glass', radius: 40 })
    const bad = normalizeSettings({ ...raw, themes: [{ ...raw.themes[0], board: { id: '../x' } }] })
    expect(bad.themes[0].board).toBeUndefined()
  })
})
