// End-to-end smoke test: launch, open a tab, navigate, change an accent, open settings,
// restart, and verify settings + session persisted. Runs against the built app (npm run build).
import { test, expect, _electron as electron, type ElectronApplication } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { closeApp } from './close'

const root = path.join(__dirname, '..', '..')
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'vertex-e2e-'))

async function launch(): Promise<ElectronApplication> {
  // Off-screen: the test never pops a window up on the desktop.
  return electron.launch({ args: [root, '--vxtest'], cwd: root, env: { ...process.env, VERTEX_PROFILE: profile, VERTEX_TEST_OFFSCREEN: '1' } })
}

/** The browser UI page (Playwright may also list tab views as windows). */
async function chromePage(app: ElectronApplication) {
  for (let i = 0; i < 100; i++) {
    const p = app.windows().find((w) => w.url().startsWith('vertex://chrome'))
    if (p) return p
    await new Promise((r) => setTimeout(r, 100))
  }
  throw new Error('chrome UI did not load')
}

const urls = (app: ElectronApplication) => app.evaluate(({ webContents }) => webContents.getAllWebContents().map((w) => w.getURL()))

test.afterAll(async () => {
  for (let i = 0; i < 10; i++) {
    try {
      fs.rmSync(profile, { recursive: true, force: true })
      return
    } catch {
      await new Promise((r) => setTimeout(r, 500))
    }
  }
})

test('browse, customize, restart', async () => {
  let app = await launch()
  const chrome = await chromePage(app)
  await chrome.waitForSelector('.titlebar')
  await expect(chrome.locator('.tab')).toHaveCount(1)

  // New tab page loads inside a tab view.
  await expect.poll(async () => (await urls(app)).some((u) => u.startsWith('vertex://newtab'))).toBe(true)

  // Navigate via the address bar to an internal page (works offline).
  await chrome.locator('.address input').click()
  await chrome.locator('.address input').fill('vertex://settings')
  await chrome.keyboard.press('Enter')
  await expect.poll(async () => (await urls(app)).some((u) => u.startsWith('vertex://settings'))).toBe(true)

  // Open a second tab. (Playwright's synthetic keys bypass Electron's before-input-event,
  // so the shortcut itself is exercised by real key presses in manual testing; here we run its action.)
  await chrome.evaluate(() => window.vertex!.invoke('action.run', 'tab.new'))
  await expect(chrome.locator('.tab')).toHaveCount(2)

  // Changing an accent applies live to the chrome UI.
  await chrome.evaluate(() => window.vertex!.invoke('settings.set', 'palettes', [{ id: 'e2e', name: 'E2E', accents: ['#C77398', '#4F9A94', '#B8923F'], mode: 'three', roles: { primaryButtons: 1, activeTab: 1, progress: 2, focus: 2, controls: 1, links: 2, badges: 3, commandPalette: 2, siteIcons: 1, widgets: 1 }, bgMix: [0.5, 0.3, 0.2] }]))
  await chrome.evaluate(() => window.vertex!.invoke('settings.set', 'accents.activePaletteId', 'e2e'))
  await expect.poll(() => chrome.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--a-activeTab').trim())).toBe('#C77398')

  // Web pages never get the bridge: the chrome has it, but a data: page in a tab would not (checked in unit tests).
  expect(await chrome.evaluate(() => typeof window.vertex)).toBe('object')

  // Restart and verify persistence.
  await closeApp(app) // waits for the process to exit (releases the single-instance lock)
  const saved = JSON.parse(fs.readFileSync(path.join(profile, 'settings.json'), 'utf8'))
  expect(saved.accents.activePaletteId).toBe('e2e')

  app = await launch()
  const chrome2 = await chromePage(app)
  await chrome2.waitForSelector('.titlebar')
  await expect(chrome2.locator('.tab')).toHaveCount(2)
  // Background tabs are restored asleep (no page loaded until clicked), so check the tab strip.
  await expect(chrome2.locator('.tab', { hasText: 'Settings' })).toHaveCount(1)
  await expect(chrome2.locator('.tab.sleeping')).toHaveCount(1)
  await closeApp(app)
})

test('switching workspaces animates and lands where you went', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vertex-e2e-ws-'))
  const app = await electron.launch({ args: [root, '--vxtest'], cwd: root, env: { ...process.env, VERTEX_PROFILE: dir, VERTEX_TEST_OFFSCREEN: '1' } })
  try {
    const chrome = await chromePage(app)
    await chrome.waitForSelector('.titlebar')
    await chrome.evaluate(async () => {
      const s = (await window.vertex!.invoke('settings.get')) as { workspaces: unknown[] }
      await window.vertex!.invoke('settings.set', 'workspaces', [...s.workspaces, { id: 'w2', name: 'Work', pinned: [], isolated: false }])
    })
    await chrome.evaluate(() => window.vertex!.invoke('action.run', 'open.settings'))
    await expect.poll(async () => (await urls(app)).some((u) => u.startsWith('vertex://settings'))).toBe(true)
    // The page on top during the switch is the captured old page; afterwards it's hidden again.
    const fxVisible = () => app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].contentView.children.some((v) => v.getVisible?.() && (v as Electron.WebContentsView).webContents?.getURL().startsWith('data:')))
    const ids = ['w2', 'default', 'w2']
    for (const id of ids) await chrome.evaluate((i) => window.vertex!.invoke('action.run', 'workspace.switch', i), id)
    await expect.poll(async () => ((await chrome.evaluate(() => window.vertex!.invoke('window.state'))) as { workspaceId: string }).workspaceId).toBe('w2')
    await expect.poll(fxVisible).toBe(false)
  } finally {
    await closeApp(app)
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
  }
})
