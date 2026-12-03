// Auto-updates via electron-updater from Vertex's own update server (electron-builder.yml → publish).
// Checked at start and every 4 hours, downloaded in the background, installed on restart or the next
// quit. Nothing is downloaded unless the release is signed with Vertex's release key (updatesig.ts).
// Off in development builds, except for tests: VERTEX_UPDATE_URL and VERTEX_UPDATE_KEY (unpackaged only)
// point it at a local server, and nothing is ever installed there.
import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import type { UpdateStatus } from '@shared/ipc'
import { broadcast } from './ipc'
import { settings } from './settings'
import { checkUpdateSignature, UPDATE_PUBLIC_KEY } from './updatesig'

const testUrl = !app.isPackaged ? process.env.VERTEX_UPDATE_URL : undefined
const publicKey = (!app.isPackaged && process.env.VERTEX_UPDATE_KEY) || UPDATE_PUBLIC_KEY

/** Which installer to take. On Linux only the AppImage can replace itself (its launcher sets APPIMAGE). */
const system = process.platform === 'linux' ? 'linux' : 'win32'
const linuxOther = system === 'linux' && !process.env.APPIMAGE && !testUrl
let status: UpdateStatus = linuxOther
  ? { state: 'disabled', message: 'Updates work in the AppImage version of Vertex.' }
  : { state: app.isPackaged || testUrl ? 'idle' : 'disabled', message: app.isPackaged || testUrl ? undefined : 'Updates are off in development builds.' }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let updater: any = null
/** A downloaded update stays offered while later checks run (or fail, offline). */
let ready: string | null = null
let checking = false

function set(s: UpdateStatus): void {
  status = ready && s.state !== 'downloading' ? { state: 'ready', version: ready } : s
  broadcast('updates', status)
}

export const updateStatus = () => status

export async function initUpdater(): Promise<void> {
  if ((!app.isPackaged && !testUrl) || linuxOther) return
  const mod = await import('electron-updater')
  // A lazy getter on the CommonJS module: not among the named exports an ES import sees.
  updater = mod.autoUpdater ?? mod.default?.autoUpdater
  // The signature is checked first; see checkForUpdates.
  updater.autoDownload = false
  updater.autoInstallOnAppQuit = app.isPackaged
  updater.allowDowngrade = false
  updater.disableDifferentialDownload = true
  if (testUrl) {
    const cfg = path.join(app.getPath('userData'), 'test-update.yml')
    fs.writeFileSync(cfg, `provider: generic\nurl: ${testUrl}\nupdaterCacheDirName: vertex-updater-test\n`)
    updater.forceDevUpdateConfig = true
    updater.updateConfigPath = cfg
  }
  updater.on('checking-for-update', () => set({ state: 'checking' }))
  updater.on('update-not-available', () => set({ state: 'none', message: 'You’re on the latest version.' }))
  updater.on('download-progress', (p: { percent: number }) => set({ ...status, state: 'downloading', progress: p.percent / 100 }))
  updater.on('update-downloaded', (i: { version: string }) => {
    ready = i.version
    set({ state: 'ready', version: i.version })
  })
  updater.on('error', (e: Error) => set({ state: 'error', message: friendly(e) }))
  if (testUrl) return
  if (settings.value.advanced.checkUpdates) void checkForUpdates()
  setInterval(() => settings.value.advanced.checkUpdates && void checkForUpdates(), 4 * 3600 * 1000)
}

function friendly(e: unknown): string {
  const m = (e as Error)?.message ?? String(e)
  if (/ERR_INTERNET_DISCONNECTED|ENOTFOUND|ERR_NAME_NOT_RESOLVED|ERR_NETWORK|ETIMEDOUT|ECONNREFUSED|ERR_CONNECTION/i.test(m)) return 'Couldn’t reach the update server.'
  if (/sha512 checksum mismatch/i.test(m)) return 'The download was damaged or changed, so it was thrown away.'
  return m.split('\n')[0].slice(0, 200)
}

export async function checkForUpdates(): Promise<void> {
  if (!updater) return set(status)
  if (checking) return
  checking = true
  try {
    const r = await updater.checkForUpdates()
    if (!r?.isUpdateAvailable) return
    const why = checkUpdateSignature(r.updateInfo, publicKey, system)
    if (why) return set({ state: 'error', message: why })
    if (ready === r.updateInfo.version) return set(status)
    set({ state: 'downloading', version: r.updateInfo.version, progress: 0 })
    // Downloads exactly the release just checked (nothing runs in between), against its signed SHA-512.
    await updater.downloadUpdate()
  } catch (e) {
    set({ state: 'error', message: friendly(e) })
  } finally {
    checking = false
  }
}

export function installUpdate(): void {
  if (status.state === 'ready' && app.isPackaged) updater?.quitAndInstall(true, true)
}
