// Development-only test mode: VERTEX_TEST_OFFSCREEN=1 keeps every Vertex window off-screen, so automated
// tests never pop up on your desktop or take keyboard focus. Ignored in installed (packaged) builds.
import { app, type BrowserWindow } from 'electron'

export const offscreen = !app.isPackaged && process.env.VERTEX_TEST_OFFSCREEN === '1'
const FAR = -20000

/** Must run before app 'ready': keep off-screen windows rendering normally. */
export function initTestMode(): void {
  if (!offscreen) return
  // Chromium stops painting windows it considers hidden or covered; off-screen counts as covered.
  app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')
  app.commandLine.appendSwitch('disable-renderer-backgrounding')
  app.commandLine.appendSwitch('disable-background-timer-throttling')
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows')
  // Every window (popups, extension popups, private windows) stays off-screen too.
  app.on('browser-window-created', (_e, win) => keepOffscreen(win))
}

/** Place a window off-screen and keep it there (tests may call center() or setBounds()). */
export function keepOffscreen(win: BrowserWindow): void {
  if (!offscreen) return
  win.setSkipTaskbar(true)
  const park = () => {
    if (win.isDestroyed()) return
    const [x, y] = win.getPosition()
    if (x > FAR / 2 || y > FAR / 2) win.setPosition(FAR, FAR)
  }
  park()
  win.on('move', park)
  win.on('resize', park)
}

/** Show without taking focus (off-screen windows still get input from tests). */
export function showWindow(win: BrowserWindow): void {
  if (offscreen) win.showInactive()
  else win.show()
}
