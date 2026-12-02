// End-to-end tests of the new tab's widgets, off-screen against the built app (npm run test:e2e):
// add, drag, resize, restyle, remove, undo, switch boards, export/import, migration, keyboard-only
// editing, accessibility, imported widgets staying off, and the custom code sandbox.
import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { snapSpan, stepSpan } from '../../src/shared/widgets/fibsize'
import { closeApp } from './close'
import type { AddressInfo } from 'node:net'
import type { BoardsDoc, WidgetInstance } from '../../src/shared/widgets/model'

const root = path.join(__dirname, '..', '..')

interface Session {
  app: ElectronApplication
  nt: Page
  profile: string
  errors: string[]
  doc(): Promise<BoardsDoc>
  /** A widget of the first board, by type. */
  widget(type: string): Promise<WidgetInstance>
}

test.describe.configure({ timeout: 150_000 })
const settle = (nt: Page) => nt.waitForTimeout(600)

let s: Session
test.beforeEach(async ({}, info) => {
  s = await start(info.title.startsWith('migration') ? legacyProfile() : undefined)
})
test.afterEach(async () => {
  await closeApp(s.app)
  for (let i = 0; i < 10; i++) {
    try {
      fs.rmSync(s.profile, { recursive: true, force: true })
      break
    } catch {
      await new Promise((r) => setTimeout(r, 300))
    }
  }
})

/** A profile from before the widget platform: settings with the old new tab layout, no boards.json. */
function legacyProfile(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vertex-e2e-legacy-'))
  fs.copyFileSync(path.join(__dirname, 'fixtures', 'legacy-settings.json'), path.join(dir, 'settings.json'))
  return dir
}

async function start(profile = fs.mkdtempSync(path.join(os.tmpdir(), 'vertex-e2e-w-'))): Promise<Session> {
  const app = await electron.launch({ args: [root, '--vxtest'], cwd: root, env: { ...process.env, VERTEX_PROFILE: profile, VERTEX_TEST_OFFSCREEN: '1' } })
  let nt: Page | undefined
  await expect.poll(() => !!(nt = app.windows().find((w) => w.url().startsWith('vertex://newtab'))), { timeout: 20_000 }).toBe(true)
  const errors: string[] = []
  nt!.on('pageerror', (e) => errors.push(e.message))
  nt!.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await nt!.waitForSelector('section.w .w-content > *')
  const doc = () => nt!.evaluate(() => window.vertex!.invoke('board.doc') as Promise<{ doc: BoardsDoc }>).then((r) => r.doc)
  return { app, nt: nt!, profile, errors, doc, widget: async (type) => (await doc()).boards[0].widgets.find((w) => w.type === type)! }
}

async function edit(nt: Page): Promise<void> {
  await nt.mouse.click(30, 300)
  await nt.keyboard.press('Control+e')
  await expect(nt.locator('.editbar')).toBeVisible()
  await expect(nt.locator('section.w[data-type=clock] .w-edit')).toHaveCount(1)
}

async function drag(nt: Page, x: number, y: number, dx: number, dy: number): Promise<void> {
  await nt.mouse.move(x, y)
  await nt.mouse.down()
  for (let i = 1; i <= 12; i++) await nt.mouse.move(x + (dx * i) / 12, y + (dy * i) / 12)
  await nt.waitForTimeout(150)
  await nt.mouse.up()
}

const addBoard = (nt: Page, name: string, widgets: unknown[]) =>
  nt.evaluate(([n, ws]) => window.vertex!.invoke('board.add', { id: 'x', name: n, mode: 'grid', widgets: ws } as never), [name, widgets] as const) as Promise<string>

test('add, drag, resize, restyle, remove and undo', async () => {
  const { nt } = s
  await edit(nt)

  // Add from the gallery.
  const n = await nt.locator('#board section.w').count()
  await nt.click('.editbar .eb.add')
  await nt.waitForSelector('.gallery .gcard')
  await nt.click('.gallery button[aria-label="Add Notes"]')
  await expect(nt.locator('#board section.w')).toHaveCount(n + 1)
  await nt.keyboard.press('Escape')
  await expect(nt.locator('.gallery')).toHaveCount(0)

  // Drag.
  const clock = nt.locator('section.w[data-type=clock]')
  const from = (await s.widget('clock')).rect.x
  await clock.scrollIntoViewIfNeeded()
  await settle(nt)
  const c = (await clock.boundingBox())!
  await drag(nt, c.x + c.width / 2, c.y + c.height / 2, 264, 20)
  await expect.poll(async () => (await s.widget('clock')).rect.x).toBeGreaterThan(from)

  // Resize.
  const w = (await s.widget('search')).rect.w
  await settle(nt)
  await nt.locator('section.w[data-type=search]').hover()
  const e = (await nt.locator('section.w[data-type=search] .wh-e').boundingBox())!
  await drag(nt, e.x + e.width / 2, e.y + e.height / 2, -190, 0)
  await expect.poll(async () => (await s.widget('search')).rect.w).toBeLessThan(w)
  await nt.keyboard.press('Control+z')
  await expect.poll(async () => (await s.widget('search')).rect.w).toBe(w)

  // Restyle.
  await nt.locator('section.w[data-type=notes]').first().click()
  await nt.locator('section.w[data-type=notes] .w-tools button[aria-label=Style]').first().click({ force: true })
  await nt.click('.wpanel .seg button:has-text("Outline")')
  await expect.poll(async () => (await s.widget('notes')).style.surface).toBe('outline')
  await nt.keyboard.press('Escape')

  // Remove, then Undo from the message and with the keyboard.
  await nt.locator('section.w[data-type=notes]').first().click()
  await nt.keyboard.press('Delete')
  await expect(nt.locator('#board section.w')).toHaveCount(n)
  await nt.click('.vx-toast button:has-text("Undo")')
  await expect(nt.locator('#board section.w')).toHaveCount(n + 1)
  await nt.locator('section.w[data-type=notes]').first().click()
  await nt.keyboard.press('Delete')
  await expect(nt.locator('#board section.w')).toHaveCount(n)
  await nt.keyboard.press('Control+z')
  await expect(nt.locator('#board section.w')).toHaveCount(n + 1)
  expect(s.errors).toEqual([])
})

test('keyboard only: focus, move, resize, settings, remove', async () => {
  const { nt } = s
  await nt.locator('body').focus()
  await nt.keyboard.press('Control+e')
  await expect(nt.locator('.editbar')).toBeVisible()
  await expect(nt.locator('section.w[data-type=search] .w-edit')).toHaveCount(1)

  // Tab until the search widget's frame has focus; it must show a focus ring.
  const onSearch = () => nt.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset?.type === 'search')
  for (let i = 0; i < 60 && !(await onSearch()); i++) await nt.keyboard.press('Tab')
  expect(await onSearch()).toBe(true)
  const ring = await nt.evaluate(() => {
    const cs = getComputedStyle(document.activeElement!)
    return cs.outlineStyle !== 'none' || cs.boxShadow !== 'none' || (document.activeElement as HTMLElement).classList.contains('sel')
  })
  expect(ring).toBe(true)

  const r0 = (await s.widget('search')).rect
  await nt.keyboard.press('ArrowDown')
  await expect.poll(async () => (await s.widget('search')).rect.y).toBe(r0.y + 1)
  await nt.keyboard.press('Shift+ArrowLeft')
  await expect.poll(async () => (await s.widget('search')).rect.w).toBe(stepSpan(r0.w, -1))

  await nt.keyboard.press('Enter')
  await expect(nt.locator('.wpanel')).toBeVisible()
  await nt.keyboard.press('Escape')
  await expect(nt.locator('.wpanel')).toHaveCount(0)

  // Focus comes back to the widget, so Delete removes it and Ctrl+Z restores it.
  for (let i = 0; i < 60 && !(await onSearch()); i++) await nt.keyboard.press('Tab')
  await nt.keyboard.press('Delete')
  await expect(nt.locator('section.w[data-type=search]')).toHaveCount(0)
  await nt.keyboard.press('Control+z')
  await expect(nt.locator('section.w[data-type=search]')).toHaveCount(1)
})

test('switch boards', async () => {
  const { nt } = s
  await addBoard(nt, 'Second', [{ id: 'a', type: 'calculator', rect: { x: 0, y: 0, w: 3, h: 4 }, z: 0, settings: {}, style: {} }])
  await expect(nt.locator('.board-dots .dot')).toHaveCount(2)
  await nt.mouse.click(30, 300)
  await nt.keyboard.press('Alt+2')
  await expect(nt.locator('#board section.w[data-type=calculator]')).toBeVisible()
  await nt.keyboard.press('Alt+1')
  await expect(nt.locator('#board section.w[data-type=clock]')).toBeVisible()
  await nt.locator('.board-dots .dot').nth(1).click()
  await expect(nt.locator('#board section.w[data-type=calculator]')).toBeVisible()
})

test('export to a file and import it back, with data', async () => {
  const { nt, app, profile } = s
  const id = await addBoard(nt, 'Travels', [{ id: 'a', type: 'notes', rect: { x: 0, y: 0, w: 3, h: 4 }, z: 0, settings: {}, style: { surface: 'outline' } }])
  const wid = (await s.doc()).boards.find((b) => b.id === id)!.widgets[0].id
  await nt.evaluate((w) => window.vertex!.invoke('wdata.set', w, { marker: 'kept' }), wid)
  const file = path.join(profile, 'out.json')
  await app.evaluate(({ dialog }, f) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: f })) as never
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [f] })) as never
  }, file)
  expect(await nt.evaluate((b) => window.vertex!.invoke('board.export', [b], true), id)).toBe(true)
  expect(JSON.parse(fs.readFileSync(file, 'utf8')).vertexBoards).toBe(1)

  const r = (await nt.evaluate(() => window.vertex!.invoke('board.import'))) as { ids: string[]; names: string[] }
  expect(r.names).toEqual(['Travels'])
  const copy = (await s.doc()).boards.find((b) => b.id === r.ids[0])!
  expect(copy.id).not.toBe(id)
  expect(copy.widgets[0].id).not.toBe(wid)
  expect(copy.widgets[0].style.surface).toBe('outline')
  expect(await nt.evaluate((w) => window.vertex!.invoke('wdata.get', w), copy.widgets[0].id)).toMatchObject({ marker: 'kept' })

  // Junk is refused and changes nothing.
  fs.writeFileSync(file, '{"nope":true}')
  const n = (await s.doc()).boards.length
  await expect(nt.evaluate(() => window.vertex!.invoke('board.import'))).rejects.toThrow()
  expect((await s.doc()).boards.length).toBe(n)
})

test('migration from the old new tab layout', async () => {
  const old = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'legacy-settings.json'), 'utf8')).newTab
  const board = (await s.doc()).boards[0]
  const enabled = old.widgets.filter((w: { enabled: boolean }) => w.enabled)
  expect(board.widgets.map((w) => w.type).sort()).toEqual(enabled.map((w: { id: string }) => w.id).sort())
  for (const o of enabled) expect(board.widgets.find((w) => w.type === o.id)!.rect).toMatchObject({ w: snapSpan(o.w), h: snapSpan(o.h) })
  expect((await s.widget('clock')).settings.style).toBe(old.clockStyle)
  expect((await s.widget('greeting')).settings.text).toBe(old.greeting)
  await expect(s.nt.locator('section.w[data-type=clock] .clock.analog')).toBeVisible()
  await expect(s.nt.locator('section.w[data-type=greeting]')).toContainText(old.greeting)
})

test('imported widgets load nothing until turned on', async () => {
  const { nt } = s
  let hits = 0
  const server = net.createServer((c) => {
    hits++
    c.on('error', () => undefined)
    c.destroy()
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
  const raw = { vertexBoards: 1, boards: [{ id: 'x', name: 'From elsewhere', mode: 'grid', widgets: [{ id: 'a', type: 'embed', rect: { x: 0, y: 0, w: 4, h: 4 }, z: 0, settings: { url }, style: {} }] }] }
  await nt.evaluate((r) => window.vertex!.invoke('board.importRaw', r), raw)
  await nt.mouse.click(30, 300)
  await nt.keyboard.press('Alt+2')
  const w = nt.locator('#board section.w[data-type=embed]')
  await expect(w).toContainText('It loads 127.0.0.1')
  await nt.waitForTimeout(800)
  expect(hits).toBe(0)
  await w.getByRole('button', { name: 'Turn on' }).click()
  await expect.poll(() => hits).toBeGreaterThan(0)
  server.close()
})

test('custom code can’t reach the network or open pages by itself', async () => {
  const { nt } = s
  let hits = 0
  const server = net.createServer((c) => {
    hits++
    c.on('error', () => undefined)
    c.destroy()
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
  const js = `
    const log = []
    const t = (n, f) => { try { f(); log.push(n) } catch { log.push(n + '!') } }
    t('img', () => { new Image().src = '${url}' })
    t('preconnect', () => { const l = document.createElement('link'); l.rel = 'preconnect'; l.href = '${url}'; document.head.append(l) })
    t('frame', () => { const f = document.createElement('iframe'); f.src = '${url}'; document.body.append(f) })
    t('rtc', () => new RTCPeerConnection())
    t('rtcframe', () => { const f = document.createElement('iframe'); document.body.append(f); new f.contentWindow.RTCPeerConnection() })
    t('fetch', () => { fetch('${url}').catch(() => {}) })
    t('open', () => vertex.open('${url}'))
    document.getElementById('log').textContent = log.join(' ')`
  const id = await addBoard(nt, 'Code', [{ id: 'c', type: 'customcode', rect: { x: 0, y: 0, w: 6, h: 3 }, z: 0, settings: { html: '<pre id=log></pre>', css: '', js, hosts: [] }, style: {} }])
  const wid = (await s.doc()).boards.find((b) => b.id === id)!.widgets[0].id
  await nt.mouse.click(30, 300)
  await nt.keyboard.press('Alt+2')
  const box = nt.frameLocator('iframe.w-box')
  await expect(nt.locator('section.w[data-type=customcode]')).toContainText('Imported code is off')
  await nt.evaluate((w) => window.vertex!.invoke('board.approve', w), wid)
  await expect(box.locator('#log')).toContainText('rtc!')
  await expect(box.locator('#log')).toContainText('rtcframe!')
  await nt.waitForTimeout(1500)
  expect(hits).toBe(0)
  server.close()
})

test('accessibility: names everywhere, and reduced motion', async () => {
  const { nt } = s
  const unnamed = () =>
    nt.evaluate(() => {
      const out: string[] = []
      for (const el of document.querySelectorAll<HTMLElement>('button, input:not([type=hidden]), select, textarea, a[href], [role=button], [role=radio], [role=tab], iframe')) {
        if (!el.offsetParent || el.closest('[aria-hidden=true], [inert]')) continue
        const labels = (el as HTMLInputElement).labels
        const name =
          el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent?.trim() || (labels?.length ? labels[0].textContent : '') || (el.getAttribute('aria-labelledby') && document.getElementById(el.getAttribute('aria-labelledby')!)?.textContent) || el.getAttribute('placeholder') || el.querySelector('img[alt]:not([alt=""])')
        if (!name) out.push(`${el.tagName.toLowerCase()}.${el.className}`)
      }
      for (const el of document.querySelectorAll('#board section.w')) if (el.getAttribute('role') !== 'region' || !el.getAttribute('aria-label')) out.push('widget without a label')
      return out
    })
  expect(await unnamed()).toEqual([])
  await edit(nt)
  expect(await unnamed()).toEqual([])
  await nt.click('.editbar .eb.add')
  await nt.waitForSelector('.gallery .gcard')
  expect(await unnamed()).toEqual([])
  await nt.keyboard.press('Escape')
  for (const type of ['clock', 'search', 'pinned']) {
    await nt.locator(`section.w[data-type=${type}]`).first().click()
    await nt.locator(`section.w[data-type=${type}] .w-tools button[aria-label=Style]`).first().click({ force: true })
    await expect(nt.locator('.wpanel')).toBeVisible()
    expect(await unnamed(), `${type} style`).toEqual([])
    await nt.locator(`section.w[data-type=${type}] .w-tools button[aria-label=Settings]`).first().click({ force: true })
    expect(await unnamed(), `${type} settings`).toEqual([])
    await nt.keyboard.press('Escape')
  }

  // Reduced motion: no transition or animation longer than an instant anywhere on the page.
  await nt.evaluate(() => window.vertex!.invoke('settings.set', 'appearance.reduceMotion', 'on'))
  await expect.poll(() => nt.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--dur').trim())).toBe('0ms')
  const moving = await nt.evaluate(() => {
    const secs = (v: string) => Math.max(...v.split(',').map((x) => (x.trim().endsWith('ms') ? parseFloat(x) / 1000 : parseFloat(x))))
    return [...document.querySelectorAll<HTMLElement>('body *')]
      .filter((el) => {
        const cs = getComputedStyle(el)
        return (cs.animationName !== 'none' && secs(cs.animationDuration) > 0.02) || secs(cs.transitionDuration) > 0.02
      })
      .map((el) => `${el.tagName.toLowerCase()}.${el.className}`)
  })
  expect([...new Set(moving)]).toEqual([])
})

test('Bible data reaches widgets: a chapter, bad requests, search while the index builds, then quitting mid-build', async () => {
  const id = (await s.widget('clock')).id
  const sys = (op: string, ...args: unknown[]) => s.nt.evaluate(([i, o, a]) => window.vertex!.invoke('wsys', i as string, o as never, a as unknown[]), [id, op, args] as const) as Promise<never>
  const info = (await sys('bible.info')) as { translations: { id: string; verses: number }[] }
  expect(info.translations.map((t) => t.id)).toEqual(['bsb', 'kjv', 'web', 'asv'])
  const c = (await sys('bible.chapter', 'web', 'Ps', 119)) as { verses: unknown[]; headings: unknown[] }
  expect(c.verses).toHaveLength(176)
  await expect(sys('bible.chapter', 'bsb', '../../x', 1)).rejects.toThrow()
  await expect(sys('bible.chapter', 'bsb', 'John', 22)).rejects.toThrow()
  await expect.poll(async () => ((await sys('bible.search', 'bsb', 'living water', 0)) as { ready: boolean }).ready, { timeout: 60_000, intervals: [50] }).toBe(true)
  const r = (await sys('bible.search', 'bsb', 'the Lord', 0)) as { total: number; hits: unknown[] }
  expect(r.hits).toHaveLength(13)
  expect(((await sys('bible.search', 'bsb', 'the Lord', 13)) as { hits: unknown[] }).hits).toHaveLength(21)
})

test('your Bible data: edits, Settings › Bible, export, import, backups, removal, private windows', async () => {
  const { nt, app, profile } = s
  const id = (await s.widget('clock')).id
  const sys = (p: Page, op: string, ...args: unknown[]) => p.evaluate(([i, o, a]) => window.vertex!.invoke('wsys', i as string, o as never, a as unknown[]), [id, op, args] as const) as Promise<unknown>
  const data = async (p = nt) => (await sys(p, 'bible.data')) as { prayers: { text: string }[]; highlights: object }
  const prayer = (text: string) => sys(nt, 'bible.edit', { op: 'put', kind: 'prayers', item: { text } })
  expect(await prayer('For rain')).toBeTruthy()
  await sys(nt, 'bible.edit', { op: 'highlight', refs: ['John.3.16'], accent: 2 })
  await expect(sys(nt, 'bible.edit', { op: 'put', kind: 'notes', item: { ref: 'x' } })).rejects.toThrow()

  // In a second tab (tab.open replaces the tab it's called from).
  await nt.evaluate(() => window.vertex!.invoke('action.run', 'tab.new'))
  let second: Page | undefined
  await expect.poll(() => !!(second = app.windows().find((w) => w.url().startsWith('vertex://newtab') && w !== nt))).toBe(true)
  // The tab navigates away while the call returns.
  await second!.evaluate(() => window.vertex!.invoke('tab.open', 'vertex://settings/#bible')).catch(() => {})
  let st: Page | undefined
  await expect.poll(() => !!(st = app.windows().find((w) => w.url().startsWith('vertex://settings')))).toBe(true)
  const errors: string[] = []
  st!.on('pageerror', (e) => errors.push(e.message))
  await expect(st!.getByText('1 highlight, 1 prayer')).toBeVisible()
  await expect(st!.locator('.scripture')).toContainText('light of the world')

  // Red letter only where the translation has it; the look applies to the sample.
  await expect(st!.locator('[data-key=red]')).toBeVisible()
  await st!.locator('[data-key=red] .toggle').click()
  await expect(st!.locator('.scripture .red').first()).toBeVisible()
  await st!.getByRole('radio', { name: 'Plex Serif' }).click()
  await expect(st!.locator('.scripture.serif')).toBeVisible()
  expect(await st!.evaluate(() => document.fonts.load('16px "IBM Plex Serif"').then((f) => f.length))).toBe(1)
  await st!.getByRole('radio', { name: 'Hidden' }).click()
  await expect(st!.locator('.scripture .vnum')).toHaveCount(0)
  await st!.locator('[data-key=translation] select').selectOption('asv')
  await expect(st!.locator('.scripture')).toContainText('I am the light of the world')
  await expect(st!.locator('[data-key=red]')).toBeHidden()
  await expect(st!.locator('.scripture .red')).toHaveCount(0)

  // Export, change, import (merge, then replace).
  const file = path.join(profile, 'bible.json')
  await app.evaluate(({ dialog }, f) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: f })) as never
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [f] })) as never
  }, file)
  await st!.getByRole('button', { name: 'Export…' }).click()
  await expect.poll(() => fs.existsSync(file)).toBe(true)
  const out = JSON.parse(fs.readFileSync(file, 'utf8'))
  expect(out).toMatchObject({ vertexBible: 1, data: { prayers: [{ text: 'For rain' }] } })
  await prayer('For sun')
  await expect(st!.getByText('1 highlight, 2 prayers')).toBeVisible()
  await st!.getByRole('button', { name: 'Import…' }).click()
  await st!.locator('dialog').getByRole('button', { name: 'Merge' }).click()
  await expect.poll(async () => (await data()).prayers.length).toBe(2)
  await st!.getByRole('button', { name: 'Import…' }).click()
  await st!.locator('dialog').getByRole('button', { name: 'Replace' }).click()
  await expect.poll(async () => (await data()).prayers.map((p) => p.text)).toEqual(['For rain'])
  // What was replaced is in the newest backup.
  expect(JSON.parse(fs.readFileSync(path.join(profile, 'bible-user.json.1'), 'utf8')).prayers).toHaveLength(2)
  fs.writeFileSync(file, '{"vertexBackup":1}')
  await st!.getByRole('button', { name: 'Import…' }).click()
  await expect(st!.locator('.toast').last()).toContainText('isn’t Vertex Bible data')

  // Removing the last widget that shows prayers: kept, unless "delete", and then not before 15 minutes.
  const main = (fn: string, arg: unknown) => app.evaluate((_e, [f, a]) => (globalThis as never as { __vxWidgetTest: Record<string, (x: unknown) => void> }).__vxWidgetTest[f as string](a), [fn, arg] as const)
  await main('addType', { type: 'clock', name: 'Clock', description: '', category: 'time', icon: 'clock', size: { default: { w: 6, h: 3 }, min: { w: 1, h: 1 }, max: { w: 12, h: 8 } }, settings: [], permissions: [], refresh: 0, multi: true, bible: ['prayers', 'notes'] })
  expect(await nt.evaluate((i) => window.vertex!.invoke('bible.leaving', [i]), id)).toBe('1 prayer')
  const drop = async () => {
    await nt.evaluate((i) => window.vertex!.invoke('bible.dropWith', [i]), id)
    const b = (await s.doc()).boards[0]
    await nt.evaluate((x) => window.vertex!.invoke('board.put', x as never), { ...b, widgets: b.widgets.filter((w) => w.id !== id) })
    return b
  }
  const other = (await s.doc()).boards[0].widgets.find((w) => w.id !== id)!.id
  const kept = async () => ((await nt.evaluate((i) => window.vertex!.invoke('wsys', i, 'bible.data', []), other)) as { prayers: unknown[] }).prayers.length
  const before = await drop()
  await nt.waitForTimeout(2200)
  await nt.evaluate((x) => window.vertex!.invoke('board.put', x as never), before) // undo
  await main('sweepBible', Date.now() + 3_600_000)
  expect(await kept()).toBe(1)
  await drop()
  await main('sweepBible', Date.now() + 600_000)
  expect(await kept()).toBe(1)
  await main('sweepBible', Date.now() + 3_600_000)
  expect(await kept()).toBe(0)
  expect(Object.keys(((await nt.evaluate((i) => window.vertex!.invoke('wsys', i, 'bible.data', []), other)) as { highlights: object }).highlights)).toEqual(['John.3.16'])
  expect(errors).toEqual([])
})

test('your Bible data survives a restart and a damaged file, and stays out of private windows', async () => {
  const { app, profile } = s
  const id = (await s.widget('clock')).id
  const call = (p: Page, op: string, ...args: unknown[]) => p.evaluate(([i, o, a]) => window.vertex!.invoke('wsys', i as string, o as never, a as unknown[]), [id, op, args] as const) as Promise<unknown>
  await call(s.nt, 'bible.edit', { op: 'put', kind: 'prayers', item: { text: 'For rain' } })

  await s.nt.evaluate(() => window.vertex!.invoke('action.run', 'window.private'))
  const isPrivate = (w: Page) => w.url().startsWith('vertex://newtab') && w !== s.nt
  let priv: Page | undefined
  await expect.poll(() => !!(priv = app.windows().find(isPrivate))).toBe(true)
  expect(await call(priv!, 'bible.data')).toMatchObject({ prayers: [], notes: [] })
  expect(await call(priv!, 'bible.edit', { op: 'put', kind: 'prayers', item: { text: 'secret' } })).toBeNull()
  expect(await call(s.nt, 'bible.data')).toMatchObject({ prayers: [{ text: 'For rain' }] })

  await closeApp(app)
  const file = path.join(profile, 'bible-user.json')
  expect(JSON.parse(fs.readFileSync(file, 'utf8')).prayers).toHaveLength(1)
  fs.copyFileSync(file, file + '.1')
  fs.writeFileSync(file, '{"version":1,"pray')
  s = await start(profile)
  expect(await call(s.nt, 'bible.data')).toMatchObject({ prayers: [{ text: 'For rain' }] })
  expect(fs.readdirSync(profile).some((f) => f.startsWith('bible-user.json.corrupt-'))).toBe(true)
})

test('Verse of the Day and Scripture Search: the day’s verse, Next, Save, a reference, a search with keys, and “b ” from the address bar', async () => {
  const { nt } = s
  const errors: string[] = []
  nt.on('pageerror', (e) => errors.push(e.message))
  const at = (id: string, type: string, x: number, y: number, w: number, h: number) => ({
    id,
    type,
    rect: { x, y, w, h },
    z: 1,
    settings: {},
    style: {}
  })
  await nt.evaluate(
    async (ws) => {
      const b = ((await window.vertex!.invoke('board.doc')) as { doc: BoardsDoc }).doc.boards[0]
      await window.vertex!.invoke('board.put', { ...b, widgets: ws } as never)
    },
    [at('v', 'votd', 0, 0, 5, 3), at('q', 'biblesearch', 5, 0, 5, 3)]
  )
  const votd = nt.locator('section.w[data-id=v]')
  const chip = votd.locator('.bv-foot .bv-ref')
  await expect(chip).not.toBeEmpty()
  await expect(votd.locator('blockquote.scripture')).not.toBeEmpty()
  const first = await chip.textContent()
  await votd.hover()
  await votd.getByRole('button', { name: 'Next verse' }).click()
  await expect(chip).not.toHaveText(first!)
  await votd.getByRole('button', { name: 'Save to My Verses' }).click()
  await expect(votd.locator('[aria-pressed=true]')).toHaveCount(1)
  const saved = (await nt.evaluate(() => window.vertex!.invoke('wsys', 'v', 'bible.data' as never, []))) as {
    saved: { ref: string }[]
  }
  expect(saved.saved).toHaveLength(1)

  const search = nt.locator('section.w[data-id=q]')
  const input = search.locator('input')
  await input.fill('jn 3 16')
  await expect(nt.locator('.bs-passage .bv-ref')).toHaveText('John 3:16')
  await input.fill('love one another')
  await expect(nt.locator('.bs-hit').first()).toBeVisible({ timeout: 60_000 })
  await expect(nt.locator('.bs-hit')).toHaveCount(13)
  await input.press('ArrowDown')
  await expect(input).toHaveAttribute('aria-activedescendant', /-h0$/)
  await input.press('Enter')
  await expect(nt.locator('.bs-target')).toHaveCount(1)
  await input.press('Escape')
  await expect(nt.locator('.bs-hit')).toHaveCount(13)
  await nt.locator('.bs-more').click()
  await expect(nt.locator('.bs-hit')).toHaveCount(
    Math.min(34, Number((await nt.locator('.bs-status').first().textContent())!.split(' ')[0]))
  )

  // "b 1 cor 13:4-7" in the address bar opens the new tab at #bible=…
  await nt.evaluate(() => (location.hash = '#bible=' + encodeURIComponent('1 cor 13:4-7')))
  await expect(nt.locator('.bs-passage .bv-ref')).toHaveText('1 Corinthians 13:4–7')
  await expect.poll(() => nt.evaluate(() => location.hash)).toBe('')
  expect(errors).toEqual([])
})

test('Passage Reader: select, highlight, note in the margin, picker, parallel with the WEB’s Romans doxology, its place after a reload, Open from Verse of the Day', async () => {
  const { nt } = s
  const errors: string[] = []
  nt.on('pageerror', (e) => errors.push(e.message))
  const at = (id: string, type: string, x: number, y: number, w: number, h: number) => ({ id, type, rect: { x, y, w, h }, z: 1, settings: {}, style: {} })
  await nt.evaluate(async (ws) => {
    const b = ((await window.vertex!.invoke('board.doc')) as { doc: BoardsDoc }).doc.boards[0]
    await window.vertex!.invoke('board.put', { ...b, widgets: ws } as never)
  }, [at('r', 'reader', 0, 0, 7, 6), at('v', 'votd', 7, 0, 3, 2)])
  const r = nt.locator('section.w[data-id=r]')
  const data = () => nt.evaluate(() => window.vertex!.invoke('wsys', 'r', 'bible.data' as never, [])) as Promise<{ highlights: Record<string, { accent: number }>; notes: { ref: string; end?: number; text: string }[] }>
  await expect(r.locator('.rd-place')).toHaveText('John 1')
  await r.locator('.rv[data-n="3"]').first().click()
  await r.locator('.rv[data-n="4"]').first().click({ modifiers: ['Shift'] })
  await expect(r.locator('.rd-sellabel')).toHaveText('John 1:3–4')
  await r.getByRole('button', { name: 'Highlight in accent 3' }).click()
  await expect.poll(async () => Object.keys((await data()).highlights)).toEqual(['John.1.3', 'John.1.4'])
  await expect(r.locator('.rv.hl3')).toHaveCount(2)
  await r.getByRole('button', { name: 'Note', exact: true }).click()
  await r.locator('.rd-notearea').fill('All things through Him')
  await r.locator('.rd-notearea').press('Control+Enter')
  await expect(r.locator('.rd-note')).toContainText('All things through Him')
  expect((await data()).notes).toMatchObject([{ ref: 'John.1.3', end: 4, text: 'All things through Him' }])

  await r.locator('.rd-place').click()
  await r.locator('.rd-go').fill('rom 14')
  await r.locator('.rd-go').press('Enter')
  await expect(r.locator('.rd-place')).toHaveText('Romans 14')
  await r.locator('select[aria-label=Translation]').selectOption('web')
  await r.getByRole('button', { name: /^Parallel/ }).click()
  await r.locator('select[aria-label="Second translation"]').selectOption('kjv')
  await expect(r.locator('.rd-row')).toHaveCount(26)
  await expect(r.locator('.rd-row').nth(23).locator('.rv').nth(1)).toContainText('Now to him that is of power')
  await nt.waitForTimeout(800)
  await nt.reload()
  await expect(r.locator('.rd-place')).toHaveText('Romans 14')
  await expect(r.locator('.rd-row')).toHaveCount(26)

  const v = nt.locator('section.w[data-id=v]')
  await v.hover()
  await v.getByRole('button', { name: 'Open in Passage Reader' }).click()
  await expect(r.locator('.rd-sellabel')).toHaveText((await v.locator('.bv-foot .bv-ref').textContent())!)
  expect(errors).toEqual([])
})

test('Reading Plan: start a plan, missed days wait with today’s, check off, shift, a passage opens in the reader, your own plan', async () => {
  const { nt } = s
  const errors: string[] = []
  nt.on('pageerror', (e) => errors.push(e.message))
  const at = (id: string, type: string, x: number, y: number, w: number, h: number) => ({ id, type, rect: { x, y, w, h }, z: 1, settings: {}, style: {} })
  await nt.evaluate(async (ws) => {
    const b = ((await window.vertex!.invoke('board.doc')) as { doc: BoardsDoc }).doc.boards[0]
    await window.vertex!.invoke('board.put', { ...b, widgets: ws } as never)
  }, [at('p', 'readingplan', 0, 0, 5, 5), at('p2', 'readingplan', 5, 0, 2, 1), at('r', 'reader', 0, 5, 5, 3)])
  type Plan = { id: string; plan: string; days: number; start: string; missed: string; done: Record<string, string> }
  const plans = async () => ((await nt.evaluate(() => window.vertex!.invoke('wsys', 'p', 'bible.data' as never, []))) as { plans: Plan[] }).plans
  const p = nt.locator('section.w[data-id=p]')
  // Plans from earlier tests may be there; start a new one either way.
  await p.locator('.rp-empty, .rp-head').first().waitFor()
  if (await p.getByRole('button', { name: 'Start a reading plan' }).count()) await p.getByRole('button', { name: 'Start a reading plan' }).click()
  else await p.locator('select.rp-menu').selectOption('new')
  const dlg = nt.locator('dialog.rp-dialog')
  await dlg.getByText('Gospels in 21 days').click()
  await dlg.getByRole('button', { name: 'Start' }).click()
  await expect(p.locator('.rp-name')).toHaveText('Gospels in 21 days')
  const mine = (await plans()).find((x) => x.plan === 'gospels-21')!
  expect(mine).toMatchObject({ days: 21, missed: 'catchUp', done: {} })

  // Started three days ago: four days' readings, today's first.
  const d = new Date(Date.now() - 3 * 86_400_000)
  const start = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  await nt.evaluate(([pl, st]) => window.vertex!.invoke('wsys', 'p', 'bible.edit' as never, [{ op: 'put', kind: 'plans', item: { ...pl, start: st } }]), [mine, start] as const)
  await expect(p.locator('.rp-day')).toHaveText(['Today', 'Day 3', 'Day 2', 'Day 1'])
  await p.locator('.rp-item input').first().check()
  await expect.poll(async () => Object.keys((await plans()).find((x) => x.id === mine.id)!.done)).toEqual(['3:0'])
  await expect(p.locator('.rp-item.done')).toHaveCount(1)
  await expect(p.locator('.rp-streak')).toHaveText('1 day in a row')

  await p.locator('select.rp-menu').selectOption('missed')
  await expect.poll(async () => (await plans()).find((x) => x.id === mine.id)!.missed).toBe('shift')
  await expect(p.locator('.rp-item')).toHaveCount(1)
  await p.locator('.rp-open').first().click()
  await expect(nt.locator('section.w[data-id=r] .rd-place')).toHaveText('Matthew 1')

  await p.locator('select.rp-menu').selectOption('new')
  await dlg.getByText('Your own').click()
  await dlg.locator('label.rp-book', { hasText: 'Ruth' }).locator('input').check()
  await dlg.locator('.rp-days').fill('2')
  await dlg.getByRole('button', { name: 'Start' }).click()
  await expect(p.locator('.rp-name')).toHaveText('Ruth in 2 days')
  await expect(p.locator('.rp-item')).toHaveText(['Ruth 1–2'])
  expect(errors).toEqual([])
})

test('Memory Verse, Prayer List and My Verses: learn a verse, review it, pray and mark answered, find saved verses and highlights', async () => {
  const { nt } = s
  const errors: string[] = []
  nt.on('pageerror', (e) => errors.push(e.message))
  const at = (id: string, type: string, x: number, y: number, w: number, h: number) => ({ id, type, rect: { x, y, w, h }, z: 1, settings: {}, style: {} })
  await nt.evaluate(async (ws) => {
    const b = ((await window.vertex!.invoke('board.doc')) as { doc: BoardsDoc }).doc.boards[0]
    await window.vertex!.invoke('board.put', { ...b, widgets: ws } as never)
  }, [at('m', 'memoryverse', 0, 0, 5, 3), at('pr', 'prayerlist', 5, 0, 5, 5), at('my', 'myverses', 0, 3, 5, 5), at('r', 'reader', 5, 5, 8, 5)])
  const sys = (op: string, ...args: unknown[]) => nt.evaluate(([o, a]) => window.vertex!.invoke('wsys', 'm', o as never, a as unknown[]), [op, args] as const) as Promise<never>
  type Data = { memory: { ref: string; step: number; due: string }[]; prayers: { text: string; answered?: number }[] }

  // Memory Verse: add by reference, turn the card, Got it.
  const m = nt.locator('section.w[data-id=m]')
  for (const x of ((await sys('bible.data')) as { memory: { id: string }[] }).memory) await sys('bible.edit', { op: 'remove', kind: 'memory', id: x.id })
  await m.hover()
  await m.getByRole('button', { name: /^Add a verse/ }).first().click()
  const dlg = nt.locator('dialog.w-dialog')
  await dlg.locator('input').first().fill('Ps 119:105')
  await dlg.getByRole('button', { name: 'Add' }).click()
  await expect(m.locator('.mv-front')).toContainText('Psalm 119:105')
  await m.locator('.mv-card').press('Enter')
  await expect(m.locator('.mv-card')).toHaveAttribute('aria-pressed', 'true')
  await expect(m.locator('.mv-text')).toContainText('lamp')
  await m.getByRole('button', { name: 'Got it' }).click()
  await expect.poll(async () => ((await sys('bible.data')) as Data).memory.map((x) => [x.ref, x.step])).toEqual([['Ps.119.105', 1]])
  await expect(m.locator('.mv-front')).toContainText('Next review in 2 days')

  // Prayer List: three to pray for, mark one answered.
  const pr = nt.locator('section.w[data-id=pr]')
  for (const text of ['One', 'Two', 'Three', 'Four']) await sys('bible.edit', { op: 'put', kind: 'prayers', item: { text } })
  await expect(pr.locator('.pl-section').first()).toHaveText('Pray for today')
  const first = pr.locator('.pl-item').first()
  await first.hover()
  await first.getByRole('button', { name: /^Mark/ }).click()
  await expect.poll(async () => ((await sys('bible.data')) as Data).prayers.filter((x) => x.answered).length).toBe(1)
  await expect(pr.locator('.pl-answered')).toHaveText(/Answered \(1\)/)

  // My Verses: a saved verse and a highlight; filter; open in the reader.
  await sys('bible.edit', { op: 'put', kind: 'saved', item: { ref: 'Rom.12.2', translation: 'bsb', tags: ['mind'] } })
  await sys('bible.edit', { op: 'highlight', refs: ['Isa.26.3', 'Isa.26.4'], accent: 1 })
  const my = nt.locator('section.w[data-id=my]')
  await expect(my.locator('.myv-head .bv-ref', { hasText: 'Isa 26:3–4' })).toHaveCount(1)
  await expect(my.locator('.myv-head .bv-ref', { hasText: 'Rom 12:2' })).toHaveCount(1)
  await my.locator('select[aria-label=Tag]').selectOption('mind')
  await expect(my.locator('.myv-head .bv-ref')).toHaveText(['Rom 12:2'])
  await expect(my.locator('.myv-text').first()).toContainText('transformed')
  await my.locator('button.myv-open').first().click()
  await expect(nt.locator('section.w[data-id=r] .rd-sellabel')).toHaveText('Rom 12:2')
  expect(errors).toEqual([])
})
