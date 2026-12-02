// What Windows says about glass (LIQUID-GLASS.md §8): whether "Transparency effects" are off, and whether
// the PC runs on battery. Pages get both with the rest of the system state.
import { app, nativeTheme, powerMonitor } from 'electron'
import { execFile } from 'node:child_process'
import { offscreen } from './testmode'

const KEY = 'HKCU\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize'

export const glassSys = { reduceTransparency: false, onBattery: false }
let ready: () => void = () => undefined
/** Settled once Windows has been asked the first time (pages wait for it, so glass never flashes). */
export const glassSysReady = new Promise<void>((r) => (ready = r))

/** Off-screen tests can play Windows' part (set from the test through the main process). */
interface TestHook {
  __vxTestTransparency?: boolean
}

function readTransparency(): Promise<boolean> {
  const hook = (globalThis as TestHook).__vxTestTransparency
  if (offscreen && hook !== undefined) return Promise.resolve(!hook)
  // Electron knows on some systems; the registry is what the Windows setting writes.
  const electronSays = (nativeTheme as { prefersReducedTransparency?: boolean }).prefersReducedTransparency === true
  if (process.platform !== 'win32') return Promise.resolve(electronSays)
  return new Promise((resolve) => {
    execFile('reg', ['query', KEY, '/v', 'EnableTransparency'], { windowsHide: true, timeout: 3000 }, (err, out) => {
      const m = /EnableTransparency\s+REG_DWORD\s+0x([0-9a-f]+)/i.exec(out ?? '')
      resolve(electronSays || (!err && !!m && parseInt(m[1], 16) === 0))
    })
  })
}

/** Starts watching; `changed` is called when either value changes. */
export function initGlassSys(changed: () => void): void {
  const set = (patch: Partial<typeof glassSys>) => {
    const before = JSON.stringify(glassSys)
    Object.assign(glassSys, patch)
    if (JSON.stringify(glassSys) !== before) changed()
  }
  const check = () =>
    void readTransparency().then((v) => {
      set({ reduceTransparency: v })
      ready()
    })
  glassSys.onBattery = powerMonitor.isOnBatteryPower()
  powerMonitor.on('on-battery', () => set({ onBattery: true }))
  powerMonitor.on('on-ac', () => set({ onBattery: false }))
  // The setting is changed in Windows Settings: look again when the theme changes and when Vertex comes back to the front.
  nativeTheme.on('updated', check)
  app.on('browser-window-focus', check)
  check()
}
