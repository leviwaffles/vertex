// Updates, off-screen against a local server with a throwaway key: a good release is downloaded and
// offered; an unsigned one is never requested; a changed file is thrown away. Nothing is installed.
import { test, expect, _electron as electron } from '@playwright/test'
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import type { AddressInfo } from 'node:net'
import { closeApp } from './close'

const root = path.join(__dirname, '..', '..')
const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const KEY = publicKey.export({ format: 'der', type: 'spki' }).toString('base64')

async function run(opts: { signed: boolean; tamper: boolean }) {
  const version = '99.0.0'
  const exe = randomBytes(300_000)
  const name = `Vertex-Setup-${version}-x64.exe`
  const sha = createHash('sha512').update(exe).digest('base64')
  const sig = sign(null, Buffer.from(['vertex-update-1', version, `${name} ${exe.length} ${sha}`].join('\n')), privateKey).toString('base64')
  const yml = `version: ${version}\nfiles:\n  - url: ${name}\n    sha512: ${sha}\n    size: ${exe.length}\npath: ${name}\nsha512: ${sha}\nreleaseDate: '2026-01-01T00:00:00.000Z'\n${opts.signed ? `vertexSignature: ${sig}\n` : ''}`
  const asked: string[] = []
  const server = http.createServer((q, res) => {
    asked.push(q.url!.split('?')[0])
    if (q.url!.startsWith('/latest.yml')) return res.end(yml)
    if (q.url!.startsWith(`/${name}`)) return res.end(opts.tamper ? Buffer.concat([exe.subarray(0, -1), Buffer.from([exe[exe.length - 1] ^ 1])]) : exe)
    res.statusCode = 404
    res.end()
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'vertex-e2e-u-'))
  const app = await electron.launch({
    args: [root, '--vxtest'],
    cwd: root,
    env: { ...process.env, VERTEX_PROFILE: profile, VERTEX_TEST_OFFSCREEN: '1', VERTEX_UPDATE_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, VERTEX_UPDATE_KEY: KEY }
  })
  try {
    await expect.poll(() => app.windows().some((w) => w.url().startsWith('vertex://chrome')), { timeout: 20_000 }).toBe(true)
    const chrome = app.windows().find((w) => w.url().startsWith('vertex://chrome'))!
    await chrome.waitForSelector('.titlebar')
    await chrome.evaluate(() => window.vertex!.invoke('action.run', 'open.settings', 'about'))
    let page = app.windows().find((w) => w.url().startsWith('vertex://settings'))
    await expect.poll(() => !!(page = app.windows().find((w) => w.url().startsWith('vertex://settings')))).toBe(true)
    await page!.waitForLoadState()
    // The updater starts shortly after the window; ask until it answers.
    await expect.poll(async () => {
      await page!.evaluate(() => window.vertex!.invoke('updates.check'))
      return ((await page!.evaluate(() => window.vertex!.invoke('updates.status'))) as { state: string }).state
    }, { timeout: 30_000 }).toMatch(/ready|error/)
    const status = (await page!.evaluate(() => window.vertex!.invoke('updates.status'))) as { state: string; version?: string; message?: string }
    const dot = await chrome.locator('.tb-menu.update-ready').count()
    return { status, asked, name, dot }
  } finally {
    await closeApp(app)
    server.close()
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
  }
}

test('a signed update is downloaded and offered', async () => {
  const r = await run({ signed: true, tamper: false })
  expect(r.status).toMatchObject({ state: 'ready', version: '99.0.0' })
  expect(r.dot).toBe(1)
})

test('an unsigned update is never downloaded', async () => {
  const r = await run({ signed: false, tamper: false })
  expect(r.status.state).toBe('error')
  expect(r.asked).not.toContain(`/${r.name}`)
  expect(r.dot).toBe(0)
})

test('a changed file is thrown away', async () => {
  const r = await run({ signed: true, tamper: true })
  expect(r.status.state).toBe('error')
  expect(r.status.message).toMatch(/damaged or changed/)
  expect(r.dot).toBe(0)
})
