// Google apps: Docs, Sheets, Forms, Drive, Gmail and the rest as tiles, icons or a list, drawn as line
// icons in the theme's accents (not Google's logos). A + on Docs, Sheets and the like starts a new one.
import { h } from '../common/dom'
import { googleUrl, shownApps, type GoogleApp } from '@shared/widgets/google-apps'
import type { WidgetContext, WidgetHandle } from './api'
import './styles/browser.css'

type S = { set: string; look: 'tiles' | 'icons' | 'list'; color: 'mix' | 'one' | 'soft' | 'plain'; account: number; quickNew: boolean; newTab: boolean } & Record<string, unknown>

// 24×24 line drawings, stroked in currentColor.
const ICON: Record<string, string> = {
  search: '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/>',
  gmail: '<rect x="3" y="5.5" width="18" height="13" rx="2"/><path d="M3.5 7l8.5 6.5L20.5 7"/>',
  drive: '<path d="M8.5 4h7l6 10.5-3.5 6h-12L2.5 14.5z"/><path d="M8.5 4l6 10.5h7M15.5 4l-9.5 16.5M2.5 14.5h12"/>',
  docs: '<path d="M6 3h8.5L19 7.5V21H6z"/><path d="M14 3v5h5M9 12h7M9 15h7M9 18h4.5"/>',
  sheets: '<path d="M6 3h8.5L19 7.5V21H6z"/><path d="M14 3v5h5"/><rect x="8.5" y="11" width="8" height="7"/><path d="M8.5 14.5h8M12.5 11v7"/>',
  slides: '<path d="M6 3h8.5L19 7.5V21H6z"/><path d="M14 3v5h5"/><rect x="8.5" y="11.5" width="8" height="5.5" rx=".8"/>',
  forms: '<path d="M6 3h8.5L19 7.5V21H6z"/><path d="M14 3v5h5"/><circle cx="9.5" cy="12.5" r=".9"/><circle cx="9.5" cy="16.5" r=".9"/><path d="M12 12.5h4.5M12 16.5h4.5"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/><path d="M10 13.5h1.5v4.5M14.5 13.5c1.2 0 1.8.6 1.8 1.4 0 .9-1 1.3-1.8 1.3.9 0 2 .4 2 1.4 0 .9-.8 1.4-2 1.4"/>',
  meet: '<rect x="3" y="6.5" width="12.5" height="11" rx="2"/><path d="M15.5 10.5l5-3.5v10l-5-3.5"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9.5h8M8 12.5h5"/>',
  keep: '<path d="M12 3a6 6 0 0 0-3.5 10.9V17h7v-3.1A6 6 0 0 0 12 3z"/><path d="M9.5 20h5"/>',
  tasks: '<circle cx="12" cy="12" r="8.5"/><path d="M8.2 12.3l2.6 2.6 5-5.2"/>',
  sites: '<rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="M3 9h18M9 9v10.5"/>',
  contacts: '<circle cx="12" cy="9" r="3.5"/><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5"/>',
  classroom: '<rect x="3" y="4" width="18" height="12.5" rx="1.5"/><circle cx="12" cy="9" r="2"/><path d="M8.5 14c.6-1.5 1.9-2.4 3.5-2.4s2.9.9 3.5 2.4M7 20h10"/>',
  photos: '<path d="M12 12V4a4 4 0 0 1 0 8zM12 12h8a4 4 0 0 1-8 0zM12 12v8a4 4 0 0 1 0-8zM12 12H4a4 4 0 0 1 8 0z"/>',
  maps: '<path d="M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.4"/>',
  youtube: '<rect x="2.5" y="5.5" width="19" height="13" rx="3.5"/><path d="M10 9.2v5.6l4.8-2.8z"/>',
  translate: '<path d="M3 5h9M7.5 3v2M5 5c.8 3 2.8 5.5 5.5 7M10 5c-.7 3.3-2.6 6-6 8"/><path d="M12.5 21l4-10 4 10M14 17.5h5"/>',
  news: '<rect x="3" y="4.5" width="15" height="15" rx="1.5"/><path d="M18 8.5h2.5V18a1.5 1.5 0 0 1-3 0M6.5 8.5h8M6.5 12h8M6.5 15.5h5"/>',
  gemini: '<path d="M12 3c.6 4.8 4.2 8.4 9 9-4.8.6-8.4 4.2-9 9-.6-4.8-4.2-8.4-9-9 4.8-.6 8.4-4.2 9-9z"/>',
  notebooklm: '<path d="M5 4.5h11.5A2.5 2.5 0 0 1 19 7v13H7.5A2.5 2.5 0 0 1 5 17.5z"/><path d="M5 17.5A2.5 2.5 0 0 1 7.5 15H19M9 8.5h6"/>',
  account: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="10" r="2.8"/><path d="M6.6 18.3c1.1-2.2 3-3.3 5.4-3.3s4.3 1.1 5.4 3.3"/>'
}
const svg = (id: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[id] ?? ICON.search}</svg>`
const PLUS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 6v12M6 12h12"/></svg>'

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wgapps')
  ctx.el.append(root)
  const s = () => ctx.settings as S

  const go = (url: string, e: MouseEvent) => {
    if (ctx.preview) return
    ctx.open(url, s().newTab || e.ctrlKey || e.metaKey || e.button === 1)
  }
  const link = (cls: string, url: string, title: string, e: (ev: MouseEvent) => void, ...kids: (Node | string)[]) =>
    h(`a.${cls}`, { href: url, title, onclick: (ev: MouseEvent) => (ev.preventDefault(), ev.stopPropagation(), e(ev)), onauxclick: (ev: MouseEvent) => ev.button === 1 && (ev.preventDefault(), ev.stopPropagation(), e(ev)) }, ...kids)

  const tile = (a: GoogleApp, i: number) => {
    const v = s()
    const url = googleUrl(a.url, Number(v.account))
    const n = (i % 3) + 1
    const style = v.color === 'mix' ? `--g:var(--accent-${n});--on-g:var(--on-accent-${n});--g-ink:var(--ink-s-${n})` : ''
    const kids: (Node | string)[] = [h('span.gic', { html: svg(a.id) })]
    if (v.look !== 'icons') kids.push(h('span.gname', a.name))
    const el = link('gapp', url, v.look === 'icons' ? a.name : `Open ${a.name}`, (e) => go(url, e), ...kids)
    const wrap = h('div.gcell', { style }, el)
    if (v.quickNew && a.create) {
      const make = googleUrl(a.create, Number(v.account))
      wrap.append(link('gnew', make, `New in ${a.name}`, (e) => go(make, e), h('span', { html: PLUS })))
    }
    return wrap
  }

  const draw = () => {
    const v = s()
    const apps = shownApps(v.set, v)
    root.className = `wgapps look-${v.look} col-${v.color}`
    if (!apps.length) {
      root.replaceChildren()
      ctx.state.empty('Pick some apps in this widget’s settings')
      return
    }
    ctx.state.ready()
    root.replaceChildren(...apps.map(tile))
    fit()
  }

  // Even layout at any widget shape: pick the number of columns that gives the biggest tiles, then
  // size every cell the same (the last row is centered). Cramped tiles drop their names before they scroll.
  const fit = () => {
    const n = root.childElementCount
    // Layout size including any scrollbar (not shrunk by a scrollbar, nor by the board's zoom animation).
    const cs = getComputedStyle(root)
    const W = parseFloat(cs.width) - 0.5, H = parseFloat(cs.height) - 0.5
    if (!n || !W || !H) return
    const look = s().look
    // Columns that give the biggest cells; among equal sizes, the one with the fullest last row.
    const best = (aspect: number) => {
      let cols = 1, size = 0, empty = Infinity
      for (let c = 1; c <= n; c++) {
        const r = Math.ceil(n / c)
        const sz = Math.min(W / c, H / r / aspect)
        const e = c * r - n
        if (sz > size + 1 || (sz > size - 1 && e < empty)) {
          cols = c
          size = Math.max(size, sz)
          empty = e
        }
      }
      return { cols, size }
    }
    let cols: number, ch: number, compact = false, unit: number
    if (look === 'list') {
      const most = Math.max(1, Math.min(n, Math.floor(W / 110)))
      cols = most
      for (let c = 1; c <= most; c++) if (Math.ceil(n / c) * 28 <= H) {
        cols = c
        break
      }
      ch = Math.max(28, H / Math.ceil(n / cols))
      unit = ch
    } else {
      let b = look === 'tiles' ? best(1.2) : best(1)
      // Too cramped for names: show icons only rather than scroll.
      if (look === 'tiles' && b.size < 58) {
        b = best(1)
        compact = true
      }
      const aspect = look === 'tiles' && !compact ? 1.2 : 1
      const min = aspect > 1 ? 58 : 32
      cols = b.size < min ? Math.max(1, Math.min(n, Math.floor(W / min))) : b.cols
      unit = Math.max(min, b.size)
      ch = Math.max(min * aspect, H / Math.ceil(n / cols))
    }
    root.classList.toggle('compact', compact)
    // Scroll only when the cells really do not fit; then leave room for the scrollbar.
    const scrolls = Math.ceil(n / cols) * ch > H + 0.5
    root.classList.toggle('scrolls', scrolls)
    const cw = (scrolls ? root.clientWidth - 0.5 || W - 10 : W) / cols
    root.style.setProperty('--cw', `${Math.floor(cw * 100) / 100}px`)
    root.style.setProperty('--ch', `${Math.floor(ch * 100) / 100}px`)
    root.style.setProperty('--ic', `${Math.round(Math.max(22, Math.min(64, unit * (look === 'tiles' && !compact ? 0.56 : 0.7))))}px`)
  }
  const ro = new ResizeObserver(() => fit())
  ro.observe(root)
  draw()
  return { update: draw, unmount: () => ro.disconnect() }
}
