// Media controls: what's playing in any tab, with play/pause, skip back/forward and jump-to-tab.
//
// How: tabs that are playing sound now, or did in the last 30 minutes, are asked about their <video> /
// <audio> elements from an isolated script world (the page's own scripts can't see or tamper with it).
// The "main" element is the one playing, or else the largest. Play/pause and ±seconds act on that
// element with a user gesture, so autoplay rules allow resuming.
//
// Limits (said in the widget too): only media in <video>/<audio> elements of the page itself (not in
// cross-origin iframes, Web Audio-only players, or DRM players that block seeking); "next track"
// isn't possible from outside a page, so the skip buttons seek; private windows and sleeping tabs are
// left out; titles come from the tab (the page's Media Session metadata is invisible from outside).
import { BrowserWin } from '../window'
import type { Tab } from '../tab'

const WORLD = 1207
const RECENT = 30 * 60_000

export interface MediaItem {
  tabId: number
  title: string
  url: string
  favicon?: string
  playing: boolean
  audible: boolean
  muted: boolean
  time: number
  duration: number
  kind: 'video' | 'audio'
}

/** Runs in the page's isolated world: describe the main media element, or act on it. */
const PROBE = (act: string, arg: number) => `(() => {
  const els = [...document.querySelectorAll('video, audio')].filter((e) => e.readyState > 0 || !e.paused)
  if (!els.length) return null
  const area = (e) => (e.tagName === 'VIDEO' ? e.clientWidth * e.clientHeight : 1)
  const el = els.find((e) => !e.paused && !e.ended) || els.sort((a, b) => area(b) - area(a))[0]
  const act = ${JSON.stringify(act)}
  if (act === 'toggle') { if (el.paused) el.play().catch(() => {}); else el.pause() }
  if (act === 'seek' && isFinite(el.duration)) el.currentTime = Math.max(0, Math.min(el.duration, el.currentTime + ${Number(arg) || 0}))
  return { playing: !el.paused && !el.ended, time: el.currentTime || 0, duration: isFinite(el.duration) ? el.duration : 0, kind: el.tagName === 'VIDEO' ? 'video' : 'audio' }
})()`

function candidates(): { w: BrowserWin; t: Tab }[] {
  const out: { w: BrowserWin; t: Tab }[] = []
  const now = Date.now()
  for (const w of BrowserWin.all) {
    if (w.isPrivate) continue
    for (const t of w.tabs) if (t.wc && !t.wc.isDestroyed() && /^https?:/.test(t.url) && (t.audible || now - t.lastAudibleAt < RECENT)) out.push({ w, t })
  }
  return out
}

async function probe(t: Tab, act = '', arg = 0): Promise<Omit<MediaItem, 'tabId' | 'title' | 'url' | 'favicon' | 'audible' | 'muted'> | null> {
  if (!t.wc || t.wc.isDestroyed()) return null
  try {
    return (await Promise.race([t.wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code: PROBE(act, arg) }], true), new Promise((r) => setTimeout(() => r(null), 1500))])) as never
  } catch {
    return null
  }
}

export async function mediaList(): Promise<MediaItem[]> {
  const list = await Promise.all(
    candidates().map(async ({ t }): Promise<MediaItem | null> => {
      const m = await probe(t)
      if (!m) return null
      return { tabId: t.id, title: t.title || t.url, url: t.url, favicon: t.favicon, audible: t.audible, muted: t.muted, ...m }
    })
  )
  return list.filter((x): x is MediaItem => !!x).sort((a, b) => Number(b.playing) - Number(a.playing) || Number(b.audible) - Number(a.audible))
}

export async function mediaAct(tabId: number, act: 'toggle' | 'seek' | 'mute' | 'focus', arg = 0): Promise<boolean> {
  const f = candidates().find((c) => c.t.id === tabId)
  if (!f) return false
  if (act === 'mute') {
    f.t.setMuted(!f.t.muted)
    return true
  }
  if (act === 'focus') {
    if (f.t.workspaceId !== f.w.workspaceId) f.w.switchWorkspace(f.t.workspaceId, false)
    f.w.activate(f.t.id)
    if (f.w.win.isMinimized()) f.w.win.restore()
    f.w.win.focus()
    return true
  }
  return !!(await probe(f.t, act, Math.max(-600, Math.min(600, arg))))
}
