// App-level callbacks that windows and tabs call into. browser.ts fills these in at startup,
// which keeps window.ts / tab.ts free of circular imports.
import type { NativeImage, Session } from 'electron'
import type { Tab } from './tab'
import type { BrowserWin } from './window'

export const hooks: {
  onInput?: (win: BrowserWin, tab: Tab | null, input: Electron.Input) => boolean
  onContextMenu?: (win: BrowserWin, tab: Tab, params: Electron.ContextMenuParams) => void
  onTabClosed?: (tab: Tab) => void
  onWindowClosing?: (win: BrowserWin) => void
  onWindowClosed?: (win: BrowserWin) => void
  onSession?: (ses: Session) => void
  closeWhenEmpty?: (win: BrowserWin) => boolean
  currentIcon?: () => NativeImage | undefined
  reduceMotion?: () => boolean
  /** A page finished loading (or changed in place): look for sign-in forms. */
  onPageLoaded?: (tab: Tab) => void
  /** Window state changed (tab switch, navigation, title): refresh the AI panel. */
  onAiState?: (win: BrowserWin) => void
  /** A tab is gone for good: drop its AI conversation. */
  onTabDestroyed?: (tabId: number) => void
  /** A tab got its page view (created, woken up, or moved to another window): extensions track it. */
  onTabView?: (tab: Tab) => void
  /** A tab became the active one in its window. */
  onTabActivated?: (tab: Tab) => void
  /** A key press no Vertex shortcut used: an extension command may want it. True if one ran. */
  onExtensionShortcut?: (win: BrowserWin, shortcut: string) => boolean
} = {}
