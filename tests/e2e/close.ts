// Close the app, and don't let a stuck exit hang the tests. On a saturated machine Electron sometimes
// finishes quitting (its 'quit' event fires, everything is saved) while its GPU process never ends;
// see PROGRESS.md. The process tree this test started is ended then.
import type { ElectronApplication } from '@playwright/test'
import { spawnSync } from 'node:child_process'

export async function closeApp(app: ElectronApplication): Promise<void> {
  const pid = app.process().pid
  const closed = app.close().catch(() => undefined)
  const done = await Promise.race([closed.then(() => true), new Promise<boolean>((r) => setTimeout(() => r(false), 8000))])
  if (done || !pid) return
  console.warn('the app did not exit by itself; ending it')
  if (process.platform === 'win32') spawnSync('taskkill', ['/F', '/T', '/PID', String(pid)])
  else app.process().kill('SIGKILL')
  await Promise.race([closed, new Promise((r) => setTimeout(r, 3000))])
}
