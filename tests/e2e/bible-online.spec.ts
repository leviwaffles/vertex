// Online translations against a local stand-in for the ESV API, API.Bible and FUMS (placeholder text only,
// shaped like the providers' documented replies). Nothing goes out before a key is saved; keys are kept
// encrypted; text is cached within each provider's terms; without a connection the bundled translation is
// shown with a note; removing a key removes what was read with it.
import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import type { AddressInfo } from 'node:net'
import { closeApp } from './close'
import { BOOKS } from '../../src/shared/bible/books'
import type { BoardsDoc } from '../../src/shared/widgets/model'

const root = path.join(__dirname, '..', '..')
const ESV_KEY = 'testkey-esv-0000000001'
const API_KEY = 'testkey-api-0000000002'
test.describe.configure({ timeout: 150_000 })

interface Hit {
  path: string
  auth: string
}
const hits: Hit[] = []
let server: http.Server
let base = ''

function stand(): http.Server {
  return http.createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://x')
    hits.push({ path: u.pathname + u.search, auth: String(req.headers.authorization ?? req.headers['api-key'] ?? '') })
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(body))
    }
    if (u.pathname === '/esv/v3/passage/text/') {
      if (req.headers.authorization !== `Token ${ESV_KEY}`) return json(403, { detail: 'Invalid token.' })
      const q = u.searchParams.get('q') ?? ''
      const m = /^(.*) (\d+)(?::\d+)?$/.exec(q)
      const b = BOOKS.find((x) => x.name === m?.[1])
      if (!b || !m) return json(400, {})
      const id = b.order * 1_000_000 + Number(m[2]) * 1000
      return json(200, { query: q, canonical: q, parsed: [[id + 1, id + 3]], passages: [`[1] Esv one.\n\n[2] Esv two\nline two.\n[3] Esv three.`] })
    }
    if (u.pathname.startsWith('/api/v1/')) {
      if (req.headers['api-key'] !== API_KEY) return json(401, { message: 'Unauthorized' })
      if (u.pathname === '/api/v1/bibles') return json(200, { data: [{ id: 'test-tlt-01', abbreviation: 'TLT', name: 'Test Living Translation', language: { id: 'eng' } }] })
      if (u.pathname === '/api/v1/bibles/test-tlt-01') return json(200, { data: { id: 'test-tlt-01', abbreviation: 'TLT', name: 'Test Living Translation', copyright: '<p>© Test Publisher. Used by permission.</p>' } })
      const m = /^\/api\/v1\/bibles\/test-tlt-01\/chapters\/([1-3A-Z]{3})\.(\d+)$/.exec(u.pathname)
      if (m) {
        const id = `${m[1]}.${m[2]}`
        const t = (text: string, n: number) => ({ type: 'text', text, attrs: { verseId: `${id}.${n}` } })
        const v = (n: number) => ({ name: 'verse', type: 'tag', attrs: { number: String(n), style: 'v' }, items: [{ type: 'text', text: String(n) }] })
        return json(200, {
          data: { id, content: [{ name: 'para', type: 'tag', attrs: { style: 's1' }, items: [{ type: 'text', text: 'Test Heading' }] }, { name: 'para', type: 'tag', attrs: { style: 'p' }, items: [v(1), t('Api one.', 1), v(2), t('Api two.', 2)] }], copyright: '© Test Publisher.' },
          meta: { fumsToken: 'tok123' }
        })
      }
      return json(404, {})
    }
    if (u.pathname === '/fums/f3') return json(200, {})
    json(404, {})
  })
}

/** Settings › Bible in a tab of its own, in front (tab.open replaces the tab it's called from, so from a second new tab). */
async function openSettings(): Promise<Page> {
  await nt.evaluate(() => window.vertex!.invoke('action.run', 'tab.new'))
  let second: Page | undefined
  await expect.poll(() => !!(second = app.windows().find((w) => w.url().startsWith('vertex://newtab') && w !== nt))).toBe(true)
  await second!.evaluate(() => window.vertex!.invoke('tab.open', 'vertex://settings/#bible')).catch(() => {})
  let st: Page | undefined
  await expect.poll(() => !!(st = app.windows().find((w) => w.url().startsWith('vertex://settings')))).toBe(true)
  await st!.waitForSelector('[data-key=esv]')
  return st!
}
async function closeTab(p: Page): Promise<void> {
  await p.evaluate(() => window.vertex!.invoke('action.run', 'tab.close')).catch(() => {})
  await expect.poll(() => app.windows().includes(p)).toBe(false)
}

let app: ElectronApplication
let nt: Page
let profile: string

test.beforeAll(async () => {
  server = stand()
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  profile = fs.mkdtempSync(path.join(os.tmpdir(), 'vertex-e2e-online-'))
  app = await electron.launch({ args: [root, '--vxtest'], cwd: root, env: { ...process.env, VERTEX_PROFILE: profile, VERTEX_TEST_OFFSCREEN: '1', VERTEX_TEST_BIBLE_ONLINE: base } })
  await expect.poll(() => !!(nt = app.windows().find((w) => w.url().startsWith('vertex://newtab'))!), { timeout: 20_000 }).toBe(true)
  await nt.waitForSelector('section.w .w-content > *')
})
test.afterAll(async () => {
  await closeApp(app)
  server.close()
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
})

test('online translations: keys, the ESV and an API.Bible translation, notices, cache, offline, removing a key', async () => {
  const errors: string[] = []
  nt.on('pageerror', (e) => errors.push(e.message))
  const at = (id: string, type: string, x: number, y: number, w: number, h: number, settings = {}) => ({ id, type, rect: { x, y, w, h }, z: 1, settings, style: {} })
  await nt.evaluate(async (ws) => {
    const b = ((await window.vertex!.invoke('board.doc')) as { doc: BoardsDoc }).doc.boards[0]
    await window.vertex!.invoke('board.put', { ...b, widgets: ws } as never)
  }, [at('e', 'reader', 0, 0, 8, 5, { translation: 'esv' })])

  // No key: the bundled translation, a note, and no request at all.
  const e = nt.locator('section.w[data-id=e]')
  await expect(e.locator('.bv-attr')).toContainText('ESV isn’t available (no key in Settings › Bible)')
  expect(hits).toEqual([])

  // Settings › Bible: save the keys, choose the API.Bible translation.
  let settings = await openSettings()
  await settings.getByLabel('ESV (English Standard Version) key').fill('not-a-key')
  await settings.getByRole('button', { name: 'Save key' }).first().click()
  await expect(settings.locator('.toast, .vx-toast').last()).toContainText('doesn’t look like an API key')
  await settings.getByLabel('ESV (English Standard Version) key').fill(ESV_KEY)
  await settings.getByRole('button', { name: 'Save key' }).first().click()
  await expect(settings.locator('[data-key=esv]')).toContainText('Key saved')
  await settings.getByLabel('API.Bible key').fill(API_KEY)
  await settings.getByRole('button', { name: 'Save key' }).click()
  await expect(settings.getByLabel('API.Bible translation')).toBeVisible()
  await expect(settings.getByLabel('API.Bible translation').locator('option')).toHaveCount(2)
  await settings.getByLabel('API.Bible translation').selectOption('test-tlt-01')
  await expect.poll(() => settings.evaluate(() => window.vertex!.invoke('settings.get' as never).then((s) => (s as { bible: { online: unknown } }).bible.online))).toEqual({ esv: true, api: { id: 'test-tlt-01', short: 'TLT', name: 'Test Living Translation' } })
  if (process.env.VX_SHOTS) await settings.locator('[data-key=online]').first().screenshot({ path: path.join(process.env.VX_SHOTS, 'online-settings.png') })
  // Keys are only in the encrypted file.
  expect(fs.readFileSync(path.join(profile, 'settings.json'), 'utf8')).not.toContain('testkey')
  expect(fs.existsSync(path.join(profile, 'bible-keys.bin'))).toBe(true)
  expect(fs.readFileSync(path.join(profile, 'bible-keys.bin')).includes(Buffer.from('testkey'))).toBe(false)

  // The ESV and the API.Bible translation in readers, with their notices.
  await closeTab(settings)
  await nt.evaluate(async (ws) => {
    const b = ((await window.vertex!.invoke('board.doc')) as { doc: BoardsDoc }).doc.boards[0]
    await window.vertex!.invoke('board.put', { ...b, widgets: ws } as never)
  }, [at('e', 'reader', 0, 0, 8, 5, { translation: 'esv' }), at('a', 'reader', 0, 5, 8, 5, { translation: 'api' })])
  await expect(e.locator('.rd-text')).toContainText('Esv one.')
  await expect(e.locator('.rd-text')).toContainText('Esv two line two.')
  await expect(e.locator('.bv-attr')).toContainText('ESV')
  await expect(e.locator('.bv-attr')).toContainText('esv.org')
  const a = nt.locator('section.w[data-id=a]')
  await expect(a.locator('.rd-text')).toContainText('Api one.')
  await expect(a.locator('.rd-head')).toHaveText('Test Heading')
  await expect(a.locator('.bv-attr')).toContainText('api.bible')
  await a.locator('.bv-copy').click()
  await expect(a.locator('.bv-notice')).toContainText('Test Living Translation (TLT). © Test Publisher.')
  expect(hits.some((h) => h.path.startsWith('/fums/f3?t=tok123&dId='))).toBe(true)
  if (process.env.VX_SHOTS) await nt.screenshot({ path: path.join(process.env.VX_SHOTS, 'online-readers.png') })
  expect(hits.filter((h) => h.path.startsWith('/esv/')).every((h) => h.auth === `Token ${ESV_KEY}`)).toBe(true)
  expect(fs.existsSync(path.join(profile, 'bible-online', 'esv', 'John.1.json'))).toBe(true)

  // Offline: what's stored still shows; a new chapter falls back to the bundled one, with a note.
  server.close()
  server.closeAllConnections()
  await nt.reload()
  await expect(e.locator('.rd-text')).toContainText('Esv one.')
  await e.getByRole('button', { name: 'Next chapter' }).click()
  await expect(e.locator('.bv-attr')).toContainText('ESV isn’t available (not connected)')
  await expect(e.locator('.rd-text')).toContainText('On the third day a wedding')

  // Removing the key removes what was read with it.
  settings = await openSettings()
  await settings.locator('[data-key=esv]').getByRole('button', { name: 'Remove key' }).click()
  await expect(settings.getByLabel('ESV (English Standard Version) key')).toBeVisible()
  expect(fs.existsSync(path.join(profile, 'bible-online', 'esv'))).toBe(false)
  expect(errors).toEqual([])
})
