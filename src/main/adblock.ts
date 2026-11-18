// Ad + tracker blocking with Ghostery's filter engine (network-level; no preload is injected into pages).
import { webContents } from 'electron'
import fs from 'node:fs'
import { ElectronBlocker, fromElectronDetails } from '@ghostery/adblocker-electron'
import { hostOf } from '@shared/url'
import { settings } from './settings'
import { setRequestFilter } from './security'
import { dataPath } from './store'
import { countBlocked } from './widgets/stats'
import { BrowserWin } from './window'

let blocker: ElectronBlocker | null = null
const ENGINE_FILE = () => dataPath('adblock-engine.bin')
const WEEK = 7 * 24 * 3600 * 1000

export async function initAdblock(): Promise<void> {
  const file = ENGINE_FILE()
  try {
    if (fs.existsSync(file) && Date.now() - fs.statSync(file).mtimeMs > WEEK) fs.rmSync(file) // refresh lists weekly
  } catch {
    /* ignore */
  }
  try {
    blocker = await ElectronBlocker.fromPrebuiltAdsAndTracking(fetch, {
      path: file,
      read: (p: string) => fs.promises.readFile(p),
      write: (p: string, buf: Uint8Array) => fs.promises.writeFile(p, buf)
    })
  } catch (err) {
    console.warn('Ad blocker unavailable (offline?):', err)
    return
  }
  setRequestFilter((details, cb) => {
    if (!blocker || !settings.value.privacy.adblock || details.resourceType === 'mainFrame') return cb({})
    const wc = details.webContentsId ? webContents.fromId(details.webContentsId) : undefined
    const pageUrl = wc && !wc.isDestroyed() ? wc.getURL() : details.referrer
    if (settings.value.sites[hostOf(pageUrl)]?.adblock === false) return cb({})
    let result: ReturnType<ElectronBlocker['match']>
    try {
      result = blocker.match(fromElectronDetails(details))
    } catch {
      return cb({})
    }
    if (result.redirect) {
      count(details.webContentsId)
      return cb({ redirectURL: result.redirect.dataUrl })
    }
    if (result.match) {
      count(details.webContentsId)
      return cb({ cancel: true })
    }
    cb({})
  })
}

function count(wcId?: number): void {
  countBlocked()
  if (!wcId) return
  for (const w of BrowserWin.all) {
    const tab = w.tabs.find((t) => t.wc?.id === wcId)
    if (tab) {
      tab.blocked++
      w.pushState()
      return
    }
  }
}
