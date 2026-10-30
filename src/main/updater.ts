// Auto-updates via electron-updater (GitHub Releases). Disabled in development builds.
import { app } from 'electron'
import type { UpdateStatus } from '@shared/ipc'
import { broadcast } from './ipc'
import { settings } from './settings'

let status: UpdateStatus = { state: app.isPackaged ? 'idle' : 'disabled', message: app.isPackaged ? undefined : 'Updates are off in development builds.' }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let updater: any = null

function set(s: UpdateStatus): void {
  status = s
  broadcast('updates', s)
}

export const updateStatus = () => status

export async function initUpdater(): Promise<void> {
  if (!app.isPackaged) return
  const mod = await import('electron-updater')
  updater = mod.autoUpdater
  updater.autoDownload = true
  updater.autoInstallOnAppQuit = true
  updater.on('checking-for-update', () => set({ state: 'checking' }))
  updater.on('update-available', (i: { version: string }) => set({ state: 'downloading', version: i.version, progress: 0 }))
  updater.on('update-not-available', () => set({ state: 'none', message: 'You’re on the latest version.' }))
  updater.on('download-progress', (p: { percent: number }) => set({ ...status, state: 'downloading', progress: p.percent / 100 }))
  updater.on('update-downloaded', (i: { version: string }) => set({ state: 'ready', version: i.version }))
  updater.on('error', (e: Error) => set({ state: 'error', message: e?.message ?? String(e) }))
  if (settings.value.advanced.checkUpdates) {
    void checkForUpdates()
    setInterval(() => settings.value.advanced.checkUpdates && void checkForUpdates(), 4 * 3600 * 1000)
  }
}

export async function checkForUpdates(): Promise<void> {
  if (!updater) return set(status)
  try {
    await updater.checkForUpdates()
  } catch (e) {
    set({ state: 'error', message: (e as Error).message })
  }
}

export function installUpdate(): void {
  if (status.state === 'ready') updater?.quitAndInstall()
}
