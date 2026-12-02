// "wsys": what browser and system data a widget can ask main for. Each operation names the permission
// it needs; main checks the calling widget's type declares it (and, for sensitive ones, that you
// allowed it). Private windows get nothing personal back and record nothing.
import { BrowserWindow, type WebContents } from 'electron'
import type { WidgetPermission } from '@shared/widgets/catalog'
import type { WsysOp } from '@shared/ipc'
import { settings } from '../settings'
import { BrowserWin } from '../window'
import { topPages } from '../history'
import { downloadAction, listDownloads } from '../downloads'
import { findInstance } from './boards'
import { hasPermission } from './permissions'
import { blockedStats, clearSiteTime, siteTime } from './stats'
import { hasThumb, thumbId } from './thumbs'
import { cancel, schedule, show } from './notify'
import { focusBlockState, setFocusBlock } from './focusblock'
import { suggest } from '../palette'
import { sysStats } from './sysinfo'
import { mediaAct, mediaList } from './media'
import { TRANSLATION_IDS, bundledFor, isReading } from '@shared/bible/types'
import { bibleChapter, bibleInfo, bibleSearch, warmSearch } from '../bible/service'
import { bibleEdit, bibleUserData } from '../bible/userstore'
import { emptyUserData } from '@shared/bible/userdata'

const isPrivate = (wc: WebContents) => BrowserWin.fromWebContents(wc)?.isPrivate ?? false
const str = (x: unknown, max = 200) => (typeof x === 'string' ? x.slice(0, max) : '')
const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : 0)
// Search and its index are bundled-only: an online translation searches the bundled one instead.
const translation = (x: unknown) => TRANSLATION_IDS.find((t) => t === x) ?? (isReading(x) ? bundledFor(x) : 'bsb')
const reading = (x: unknown) => (isReading(x) ? x : 'bsb')

interface Op {
  perm: WidgetPermission | null
  /** Personal: private windows get `empty` instead. */
  personal?: boolean
  empty?: unknown
  run: (ctx: { wc: WebContents; id: string }, args: unknown[]) => unknown
}

const OPS: Record<WsysOp, Op> = {
  'tabs.list': {
    perm: 'tabs',
    personal: true,
    empty: [],
    run: () => {
      const out: unknown[] = []
      ;[...BrowserWin.all].forEach((w, wi) => {
        if (w.isPrivate) return
        for (const t of w.tabs) {
          if (t.url.startsWith('vertex://newtab')) continue
          out.push({ id: t.id, title: t.title, url: t.url, favicon: t.favicon, workspaceId: t.workspaceId, window: wi + 1, active: w.activeId === t.id, audible: t.audible, pinned: t.pinned })
        }
      })
      return out
    }
  },
  'tabs.activate': {
    perm: 'tabs',
    run: (_c, [id]) => {
      for (const w of BrowserWin.all) {
        const t = w.tabs.find((x) => x.id === id)
        if (!t || w.isPrivate) continue
        if (t.workspaceId !== w.workspaceId) w.switchWorkspace(t.workspaceId, false)
        w.activate(t.id)
        if (w.win.isMinimized()) w.win.restore()
        w.win.focus()
        return true
      }
      return false
    }
  },
  'history.top': {
    perm: 'history',
    personal: true,
    empty: { mostVisited: [], recent: [] },
    run: (_c, [limit]) => {
      const r = topPages(Math.min(24, Math.max(1, num(limit) || 8)))
      const thumb = (url: string) => (hasThumb(url) ? `vertex://thumb/${thumbId(url)}.jpg` : null)
      return {
        mostVisited: r.mostVisited.map((p) => ({ ...p, thumb: thumb(p.url) })),
        recent: r.recent.map((p) => ({ ...p, thumb: thumb(p.url) }))
      }
    }
  },
  'downloads.list': { perm: 'history', personal: true, empty: [], run: () => listDownloads().slice(0, 30) },
  'downloads.open': {
    perm: 'history',
    run: (_c, [id, how]) => downloadAction(str(id, 80), how === 'show' ? 'show' : 'open')
  },
  'privacy.stats': { perm: null, run: () => ({ ...blockedStats(), on: settings.value.privacy.adblock }) },
  'siteTime.get': { perm: 'tracking', personal: true, empty: { today: [], days: [], since: null, on: false }, run: () => ({ ...siteTime(), on: settings.value.privacy.siteTime }) },
  'siteTime.clear': { perm: 'tracking', run: () => clearSiteTime() },
  'notify.schedule': {
    perm: 'notifications',
    run: (c, [key, at, title, body]) => schedule({ key: `${c.id}:${str(key, 40)}`, at: num(at), title: str(title, 80), body: str(body, 200) })
  },
  'notify.cancel': { perm: 'notifications', run: (c, [key]) => cancel(`${c.id}:${str(key, 40)}`) },
  'notify.now': { perm: 'notifications', run: (_c, [title, body]) => show(str(title, 80), str(body, 200)) },
  'focus.block': {
    perm: null,
    run: (_c, [hosts, until]) => setFocusBlock(Array.isArray(hosts) ? hosts.filter((h): h is string => typeof h === 'string').slice(0, 100) : [], num(until))
  },
  'focus.state': { perm: null, run: () => focusBlockState() },
  // Search widget: matches from your history, bookmarks and open tabs (like the address bar).
  suggest: {
    perm: null,
    personal: true,
    empty: [],
    run: (c, [text]) => suggest(str(text, 200), BrowserWin.fromWebContents(c.wc)).filter((x) => x.kind !== 'search').slice(0, 6)
  },
  'workspace.switch': {
    perm: null,
    run: (c, [id]) => BrowserWin.fromWebContents(c.wc)?.switchWorkspaceAnimated(str(id, 64))
  },
  'system.stats': { perm: 'system', run: () => sysStats() },
  'media.list': { perm: 'tabs', personal: true, empty: [], run: () => mediaList() },
  'media.act': {
    perm: 'tabs',
    personal: true,
    empty: false,
    run: (_c, [tabId, act, arg]) => mediaAct(num(tabId), (['toggle', 'seek', 'mute', 'focus'] as const).find((a) => a === act) ?? 'focus', num(arg))
  },
  // Bundled Bible texts: public, offline, nothing recorded, so private windows may read them too.
  'bible.info': { perm: null, run: () => bibleInfo() },
  'bible.chapter': { perm: null, run: (_c, [t, book, chapter]) => bibleChapter(reading(t), str(book, 8), num(chapter)) },
  // args: translation, text, offset. 13 results first, then batches of 21.
  'bible.search': {
    perm: null,
    run: (_c, [t, text, offset]) => {
      const from = Math.min(50_000, Math.max(0, Math.floor(num(offset))))
      return bibleSearch(translation(t), str(text, 200), from ? 21 : 13, from)
    }
  },
  // Scripture Search is on a board: build its search index now, in the background.
  'bible.warm': { perm: null, run: (_c, [t]) => warmSearch(translation(t)) },
  // Your highlights, notes, prayers…: private windows see none of it and change nothing.
  'bible.data': { perm: null, personal: true, empty: emptyUserData(), run: () => bibleUserData() },
  'bible.edit': { perm: null, personal: true, empty: null, run: (_c, [edit]) => bibleEdit(edit) }
}

export const WSYS_OPS = Object.keys(OPS) as WsysOp[]

export function runWsys(wc: WebContents, instanceId: string, op: WsysOp, args: unknown[]): unknown {
  const inst = findInstance(instanceId)
  if (!inst) throw new Error('Unknown widget')
  const o = OPS[op]
  if (o.perm && !hasPermission(inst.type, o.perm)) throw new Error('Permission needed')
  if (o.personal && isPrivate(wc)) return o.empty
  return o.run({ wc, id: instanceId }, args.slice(0, 4))
}

/** The page in front, for site time: the focused, non-private window's active tab. */
export function foregroundUrl(): string | null {
  const focused = BrowserWindow.getFocusedWindow()
  const w = [...BrowserWin.all].find((x) => x.win === focused)
  if (!w || w.isPrivate) return null
  return w.active?.url ?? null
}
