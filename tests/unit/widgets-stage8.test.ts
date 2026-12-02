import { describe, expect, it } from 'vitest'
import { CATALOG, widgetDef } from '../../src/shared/widgets/catalog'
import { defaultsFor, validateSettings, coerceField } from '../../src/shared/widgets/schema'
import { cleanInstance, newBoard, newInstance } from '../../src/shared/widgets/model'
import { exportBoards, importBoards } from '../../src/shared/widgets/collection'
import { cleanCodeFile, refusesFraming } from '../../src/shared/widgets/codefile'
import { parseFromBox } from '../../src/shared/widgets/boxproto'
import { asNumber, fmtValue, level, pick } from '../../src/renderer/widgets/customdata'
import { frameStyle } from '../../src/renderer/widgets/embed'
import { composeCode } from '../../src/renderer/widgets/customcode'
import { addTile, canMove, emptyGrid, move, slideRow } from '../../src/renderer/widgets/lib-2048'
import { newSnake, placeFood, step, turn } from '../../src/renderer/widgets/lib-snake'
import { stepPoints } from '../../src/renderer/widgets/constellation'

describe('catalog: stage 8', () => {
  it('has Embed, Custom data, Custom code, Ask and the games, with valid defaults', () => {
    for (const t of ['embed', 'customdata', 'customcode', 'ask', 'game2048', 'snake', 'constellation']) {
      const d = widgetDef(t)
      expect(d, t).toBeTruthy()
      expect(validateSettings(d!.settings, defaultsFor(d!.settings))).toEqual(defaultsFor(d!.settings))
    }
    expect(new Set(CATALOG.map((d) => d.type)).size).toBe(CATALOG.length)
    // Every category in the plan now has widgets.
    expect(new Set(CATALOG.map((d) => d.category))).toEqual(new Set(['time', 'focus', 'browser', 'info', 'tools', 'ai', 'blocks', 'fun', 'bible']))
  })
  it('keeps code fields to their limit', () => {
    const f = widgetDef('customcode')!.settings.find((x) => x.key === 'js')!
    expect((coerceField(f, 'x'.repeat(70_000)) as string).length).toBe(60_000)
    expect(coerceField(f, 42)).toBe(f.default)
  })
  it('the custom data key is a secret: never in settings', () => {
    const def = widgetDef('customdata')!
    expect(validateSettings(def.settings, { key: 'sk-live-123' }).key).toBe('')
  })
})

describe('imported custom code stays off', () => {
  const code = { ...newInstance('customcode', { x: 0, y: 0 }), approved: true }
  it('a board import drops the approval', () => {
    const res = importBoards(JSON.parse(JSON.stringify(exportBoards([newBoard('B', [code])]))))
    const w = res.boards[0].widgets[0]
    expect(w.type).toBe('customcode')
    expect(w.approved).toBeUndefined()
  })
  it('approval survives only as exactly true', () => {
    expect(cleanInstance({ ...code, approved: 'yes' }, false)?.approved).toBeUndefined()
    expect(cleanInstance(code, false)?.approved).toBe(true)
  })
  it('reads .vxwidget files defensively', () => {
    expect(cleanCodeFile({ vertexWidget: 2 })).toBeNull()
    expect(cleanCodeFile('nope')).toBeNull()
    const f = cleanCodeFile({ vertexWidget: 1, name: 'Hi', html: '<b>', css: 1, js: 'x'.repeat(70_000), hosts: ['https://api.example.com/x', 'javascript:alert(1)', 'file:///c:/', 7], extra: 'ignored' })!
    expect(f).toMatchObject({ name: 'Hi', html: '<b>', css: '', hosts: ['https://api.example.com/x'] })
    expect(f.js.length).toBe(60_000)
    expect('extra' in f).toBe(false)
  })
  it('composes HTML, CSS and JS into one script with no way out of the strings', () => {
    const c = composeCode({ html: '</script><img src=x onerror=1>', css: '`${x}`', js: 'return 1' })
    expect(c).toContain(JSON.stringify('</script><img src=x onerror=1>'))
    expect(c).toContain(JSON.stringify('`${x}`'))
    expect(() => new Function('vertex', c)).not.toThrow()
  })
  it('box messages stay validated', () => {
    expect(parseFromBox({ vx: 1, t: 'call', id: 1, method: 'open', args: ['javascript:alert(1)'] })).toBeNull()
    expect(parseFromBox({ vx: 1, t: 'call', id: 1, method: 'ipc', args: [] })).toBeNull()
    expect(parseFromBox({ vx: 1, t: 'call', id: 2, method: 'fetch', args: ['https://api.example.com'] })).not.toBeNull()
  })
})

describe('embed', () => {
  it('spots sites that refuse framing', () => {
    expect(refusesFraming({ 'X-Frame-Options': 'DENY' })).toMatch(/doesn’t allow/)
    expect(refusesFraming({ 'x-frame-options': 'SAMEORIGIN' })).toBeTruthy()
    expect(refusesFraming({ 'content-security-policy': "default-src 'self'; frame-ancestors 'self'" })).toMatch(/own pages/)
    expect(refusesFraming({ 'content-security-policy': 'frame-ancestors *' })).toBeNull()
    expect(refusesFraming({ 'content-security-policy': "default-src 'self'" })).toBeNull()
    expect(refusesFraming({})).toBeNull()
  })
  it('zooms and crops', () => {
    expect(frameStyle(50, false, 100, 100)).toBe('width:calc(100% / 0.5 + 0px);height:calc(100% / 0.5 + 0px);transform:scale(0.5) translate(0px, 0px);transform-origin:0 0')
    expect(frameStyle(100, true, 120, 300)).toContain('translate(-120px, -300px)')
    expect(frameStyle(999, false, 0, 0)).toContain('scale(2)')
  })
})

describe('custom data', () => {
  const json = { data: { items: [{ price: '1,234.5', name: 'A' }, { price: 7 }] }, 'odd key': { v: true }, n: null }
  it('picks values by path', () => {
    expect(pick(json, 'data.items[0].price')).toBe('1,234.5')
    expect(pick(json, 'data.items[1].price')).toBe(7)
    expect(pick(json, '["odd key"].v')).toBe(true)
    expect(pick(json, 'data.items[5].price')).toBeUndefined()
    expect(pick(json, 'n.x')).toBeUndefined()
    expect(pick(json, '')).toBe(json)
    expect(pick(json, '__proto__.polluted')).toBeUndefined()
    expect(pick(json, 'constructor')).toBeUndefined()
  })
  it('reads numbers and levels', () => {
    expect(asNumber('1,234.5')).toBe(1234.5)
    expect(asNumber('abc')).toBeNull()
    expect(asNumber('')).toBeNull()
    expect(level(80, '70', '90', 'above')).toBe(1)
    expect(level(95, '70', '90', 'above')).toBe(2)
    expect(level(10, '20', '', 'below')).toBe(1)
    expect(level(50, '', '', 'above')).toBe(0)
    expect(fmtValue(0.1 + 0.2, 'auto')).toBe('0.3')
    expect(fmtValue(2.5, '0')).toMatch(/^[23]$/)
  })
})

describe('2048', () => {
  it('slides and merges once per move', () => {
    expect(slideRow([2, 2, 2, 2])).toEqual({ row: [4, 4, 0, 0], score: 8 })
    expect(slideRow([0, 2, 0, 2])).toEqual({ row: [4, 0, 0, 0], score: 4 })
    expect(slideRow([4, 4, 8, 0])).toEqual({ row: [8, 8, 0, 0], score: 8 })
    expect(slideRow([2, 4, 8, 16]).score).toBe(0)
  })
  it('moves in every direction', () => {
    const g = [[2, 0, 0, 2], [0, 0, 0, 0], [0, 0, 0, 0], [2, 0, 0, 0]]
    expect(move(g, 'left').grid[0]).toEqual([4, 0, 0, 0])
    expect(move(g, 'right').grid[0]).toEqual([0, 0, 0, 4])
    expect(move(g, 'up').grid[0][0]).toBe(4)
    expect(move(g, 'down').grid[3][0]).toBe(4)
    expect(move([[2, 4, 8, 16], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], 'left').moved).toBe(false)
  })
  it('adds tiles and knows when it’s over', () => {
    const g = addTile(emptyGrid(), () => 0)
    expect(g.flat().filter(Boolean)).toEqual([2])
    expect(canMove([[2, 4, 2, 4], [4, 2, 4, 2], [2, 4, 2, 4], [4, 2, 4, 2]])).toBe(false)
    expect(canMove([[2, 2, 2, 4], [4, 2, 4, 2], [2, 4, 2, 4], [4, 2, 4, 2]])).toBe(true)
  })
})

describe('snake', () => {
  it('moves, eats and grows', () => {
    let s = newSnake(10, 10, () => 0)
    s = { ...s, food: [6, 5] }
    s = step(s, 'wrap', () => 0)
    expect(s.body[0]).toEqual([6, 5])
    expect(s.body).toHaveLength(4)
    expect(s.score).toBe(1)
    s = step(s, 'wrap')
    expect(s.body).toHaveLength(4)
  })
  it('turns, but not straight back', () => {
    const s = newSnake(10, 10)
    expect(turn(s, 'left').queue).toEqual([])
    expect(turn(turn(s, 'up'), 'left').queue).toEqual(['up', 'left'])
  })
  it('wraps or dies at the walls', () => {
    const s = { ...newSnake(10, 10), body: [[9, 5], [8, 5], [7, 5]] as [number, number][], food: [0, 0] as [number, number] }
    expect(step(s, 'wrap').body[0]).toEqual([0, 5])
    expect(step(s, 'solid').over).toBe(true)
  })
  it('dies running into itself, but may follow its own tail', () => {
    const loop = { ...newSnake(10, 10), body: [[5, 5], [5, 6], [4, 6], [4, 5]] as [number, number][], dir: 'left' as const, food: [0, 0] as [number, number] }
    expect(step(loop, 'wrap').over).toBe(false) // [4,5] is the tail, which moves away
    const block = { ...loop, body: [[5, 5], [5, 6], [4, 6], [4, 5], [4, 4]] as [number, number][] }
    expect(step(block, 'wrap').over).toBe(true)
  })
  it('never puts food on the snake', () => {
    const body: [number, number][] = [[0, 0], [1, 0], [2, 0]]
    for (let i = 0; i < 50; i++) {
      const f = placeFood(3, 2, body)
      expect(body.some(([x, y]) => x === f[0] && y === f[1])).toBe(false)
    }
  })
})

describe('constellation', () => {
  it('pulls toward or pushes from the mouse and stays inside', () => {
    const mk = () => [{ x: 50, y: 50, vx: 0, vy: 0, c: 0 as const, r: 2 }]
    const a = mk()
    stepPoints(a, 200, 200, { x: 100, y: 50 }, 'attract', 16)
    expect(a[0].vx).toBeGreaterThan(0)
    const r = mk()
    stepPoints(r, 200, 200, { x: 100, y: 50 }, 'repel', 16)
    expect(r[0].vx).toBeLessThan(0)
    const edge = [{ x: 199, y: 10, vx: 50, vy: 0, c: 1 as const, r: 2 }]
    stepPoints(edge, 200, 200, null, 'attract', 16)
    expect(edge[0].x).toBeLessThanOrEqual(200)
    expect(edge[0].vx).toBeLessThan(0)
  })
})
