// Preload for the browser chrome (title bar, tabs, toolbar), the overlay layer and the AI panel.
import { injectBrowserAction } from 'electron-chrome-extensions/browser-action'
import { contextBridge, webUtils } from 'electron'
import { exposeBridge } from './bridge'

if (location.protocol === 'vertex:' && ['chrome', 'overlay', 'aipanel'].includes(location.hostname)) {
  exposeBridge()
  // Extension toolbar buttons (<browser-action-list>) in the browser chrome only.
  if (location.hostname === 'chrome') {
    injectBrowserAction()
    // Where a file dropped on the tab strip is on disk (pages and PDFs open as tabs).
    contextBridge.exposeInMainWorld('vertexFiles', { pathFor: (f: File) => webUtils.getPathForFile(f) })
  }
}
