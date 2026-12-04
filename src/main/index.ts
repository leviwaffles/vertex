// Vertex — app entry point.
import { app } from 'electron'
import { registerSchemePrivileges } from './protocol'
import { settings } from './settings'
import { initIpc } from './ipc'
import { initHistory, closeHistory } from './history'
import { initBookmarks, flushBookmarks } from './bookmarks'
import { initDownloads, flushDownloads } from './downloads'
import { initPasswords, flushPasswords } from './passwords'
import { initAi } from './ai'
import { flushBoards, initBoardIpc, initBoards } from './widgets/boards'
import { flushStats } from './widgets/stats'
import { flushReading } from './widgets/reading'
import { initExtensionIpc, initExtensions } from './extensions'
import { hardenDefaultSessions } from './security'
import { initBrowser, restoreOrOpen } from './browser'
import { initAdblock } from './adblock'
import { initUpdater } from './updater'
import { refreshDesktopEntry, urlFromArgs } from './defaultBrowser'
import { cleanUserAgent } from '@shared/useragent'
import { currentWindow, openUrl, runAction } from './actions'
import { BrowserWin } from './window'
import { initTestMode } from './testmode'

// Development only: VERTEX_PROFILE=<folder> runs with a separate profile (handy for testing),
// and VERTEX_TEST_OFFSCREEN=1 keeps windows off-screen for automated tests (see testmode.ts).
initTestMode()
if (!app.isPackaged && process.env.VERTEX_PROFILE) app.setPath('userData', process.env.VERTEX_PROFILE)

app.setAppUserModelId('com.vertex.browser')
registerSchemePrivileges()
// Websites see a standard Chromium user-agent (Google blocks sign-in from ones that say "Electron").
app.userAgentFallback = cleanUserAgent(app.userAgentFallback)

const L = (m: string) => process.env.VERTEX_DEBUG && process.stdout.write(`[q] ${m}\n`)

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', (_e, argv) => {
    const url = urlFromArgs(argv)
    if (url) openUrl(url)
    else if (!BrowserWin.all.size) runAction(null, 'window.new')
    const w = currentWindow()
    if (w) {
      if (w.win.isMinimized()) w.win.restore()
      w.win.focus()
    }
  })

  app.whenReady().then(() => {
    settings.init()
    initHistory()
    initBookmarks()
    initDownloads(() => {})
    initPasswords()
    initBoards()
    initIpc()
    hardenDefaultSessions()
    initBrowser()
    initAi()
    initExtensionIpc()
    initBoardIpc()
    void initExtensions().catch((err) => console.error('extensions failed to start', err))
    restoreOrOpen(urlFromArgs(process.argv))
    void initAdblock()
    void initUpdater().catch((err) => console.error('updates failed to start', err))
    refreshDesktopEntry()
  })

  app.on('window-all-closed', () => {
    L('all closed')
    app.quit()
  })
  app.on('before-quit', () => L('before-quit'))
  app.on('will-quit', () => {
    L('will-quit')
    settings.flush()
    L('settings')
    flushBookmarks()
    L('bookmarks')
    flushDownloads()
    flushPasswords()
    flushBoards()
    flushStats()
    flushReading()
    L('downloads')
    closeHistory()
    L('history')
  })
  app.on('quit', () => L('quit'))
  process.on('exit', () => L('exit'))
  if (process.env.VERTEX_DEBUG) process.on('uncaughtException', (e) => L('UNCAUGHT ' + (e?.stack ?? e)))
}
