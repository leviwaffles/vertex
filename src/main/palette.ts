// Command palette search and address-bar suggestions.
import { ACTIONS } from '@shared/defaults'
import { fuzzyScore } from '@shared/fuzzy'
import type { PaletteItem } from '@shared/ipc'
import { SECTIONS, SETTINGS_INDEX } from '@shared/settings-index'
import { allPalettes, allThemes } from '@shared/theme'
import type { Suggestion } from '@shared/types'
import { bibleKeyword, displayUrl, resolveInput } from '@shared/url'
import { settings } from './settings'
import { BrowserWin } from './window'
import * as bookmarks from './bookmarks'
import * as history from './history'
import { boardsDoc } from './widgets/boards'
import { boardsFor } from '@shared/widgets/collection'
import { CATALOG, CATEGORY_LABELS } from '@shared/widgets/catalog'
import { durationText, parseCapture } from '@shared/widgets/capture'

export function paletteQuery(text: string, win?: BrowserWin): PaletteItem[] {
  const s = settings.value
  const q = text.trim()
  const items: (PaletteItem & { score: number })[] = []
  const add = (item: PaletteItem, hay: string, boost = 0) => {
    const sc = fuzzyScore(q, hay)
    if (sc >= 0) items.push({ ...item, score: sc + boost })
  }

  for (const w of BrowserWin.all) {
    for (const t of w.tabs) add({ id: `tab:${t.id}`, group: 'Open tabs', title: t.title || t.url, subtitle: displayUrl(t.url), icon: t.favicon, run: { type: 'tab', tabId: t.id } }, `${t.title} ${t.url}`, 40)
  }
  for (const a of ACTIONS) {
    if (a.id.endsWith('2') && a.id.startsWith('page.') && a.id !== 'page.zoomIn2') continue
    add({ id: `action:${a.id}`, group: 'Actions', title: a.label, subtitle: s.shortcuts[a.id] || undefined, run: { type: 'action', action: a.id } }, `${a.label} ${a.category}`, 20)
  }
  add({ id: 'action:workspace.new', group: 'Actions', title: 'New workspace', run: { type: 'setting', section: 'workspaces' } }, 'new workspace create')
  // Boards and widgets.
  if (win) {
    const boards = boardsFor(boardsDoc(), win.workspaceId)
    if (boards.length > 1) for (const b of boards) add({ id: `board:${b.id}`, group: 'Boards', title: b.name, subtitle: 'Switch board', run: { type: 'action', action: 'board.switch', arg: b.id } }, `board ${b.name}`, 10)
    if (q && !win.isPrivate) for (const d of CATALOG) add({ id: `widget:${d.type}`, group: 'Widgets', title: `Add widget: ${d.name}`, subtitle: CATEGORY_LABELS[d.category], run: { type: 'action', action: 'board.add', arg: d.type } }, `add widget ${d.name}`, -15)
  }
  for (const ws of s.workspaces) add({ id: `ws:${ws.id}`, group: 'Workspaces', title: ws.name, subtitle: 'Switch workspace', run: { type: 'action', action: 'workspace.switch', arg: ws.id } }, `workspace ${ws.name}`, 10)
  for (const t of allThemes(s)) add({ id: `theme:${t.id}`, group: 'Themes', title: t.name, subtitle: 'Apply theme', run: { type: 'action', action: 'theme.apply', arg: t.id } }, `theme ${t.name}`)
  for (const p of allPalettes(s)) add({ id: `palette:${p.id}`, group: 'Palettes', title: p.name, subtitle: 'Use palette', icon: `palette:${p.accents.join(',')}`, run: { type: 'action', action: 'palette.apply', arg: p.id } }, `palette accents ${p.name}`)
  for (const sec of SECTIONS) add({ id: `section:${sec.id}`, group: 'Settings', title: `Settings › ${sec.label}`, run: { type: 'setting', section: sec.id } }, `settings ${sec.label}`)
  for (const r of SETTINGS_INDEX) add({ id: `setting:${r.section}:${r.key}`, group: 'Settings', title: r.label, subtitle: SECTIONS.find((x) => x.id === r.section)?.label, run: { type: 'setting', section: r.section, key: r.key } }, `${r.label} ${r.keywords ?? ''}`, -10)
  const cap = win && !win.isPrivate ? parseCapture(q) : null
  if (cap) {
    const title = cap.kind === 'todo' ? `Add to-do “${cap.text}”` : cap.kind === 'note' ? `Add note “${cap.text.slice(0, 60)}”` : `Start a ${durationText(cap.ms)} timer`
    items.push({ id: 'capture', group: 'Quick capture', title, run: { type: 'action', action: 'board.capture', arg: q }, score: 10_000 })
  }
  if (q) {
    for (const b of bookmarks.allBookmarks()) add({ id: `bm:${b.url}`, group: 'Bookmarks', title: b.title, subtitle: displayUrl(b.url), run: { type: 'url', url: b.url } }, `${b.title} ${b.url}`, 15)
    for (const h of history.suggestHistory(q)) add({ id: `hist:${h.url}`, group: 'History', title: h.title || h.url, subtitle: displayUrl(h.url), run: { type: 'url', url: h.url } }, `${h.title} ${h.url}`)
    items.push({ id: 'go', group: 'Go', title: `Go to “${q}”`, subtitle: displayUrl(resolveInput(q, s)), run: { type: 'url', url: resolveInput(q, s) }, score: -5 })
  }
  items.sort((a, b) => b.score - a.score)
  const out: PaletteItem[] = []
  const perGroup = new Map<string, number>()
  for (const it of items) {
    const n = perGroup.get(it.group) ?? 0
    if (n >= (q ? 6 : 8)) continue
    perGroup.set(it.group, n + 1)
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { score, ...rest } = it
    out.push(rest)
    if (out.length >= 40) break
  }
  return out
}

export function suggest(text: string, win: BrowserWin | undefined): Suggestion[] {
  const s = settings.value
  const q = text.trim()
  if (!q) return []
  const out: Suggestion[] = []
  const seen = new Set<string>()
  const push = (x: Suggestion) => {
    if (seen.has(x.url) || out.length >= 8) return
    seen.add(x.url)
    out.push(x)
  }
  const target = resolveInput(q, s)
  const bible = bibleKeyword(q, s)
  if (bible !== null) push({ kind: 'search', title: `Search the Bible for ${bible}`, url: target })
  const looksLikeUrl = !target.includes(encodeURIComponent(q)) || /^https?:|^vertex:/.test(q)
  push({ kind: looksLikeUrl ? 'url' : 'search', title: looksLikeUrl ? displayUrl(target) : q, url: target })
  if (win) {
    for (const t of win.visibleTabs()) {
      if (t.id !== win.activeId && fuzzyScore(q, `${t.title} ${t.url}`) > 300) push({ kind: 'tab', title: t.title, url: t.url, tabId: t.id })
    }
  }
  for (const b of bookmarks.allBookmarks()) {
    if (fuzzyScore(q, `${b.title} ${b.url}`) > 300) push({ kind: 'bookmark', title: b.title, url: b.url })
  }
  for (const h of win?.isPrivate ? [] : history.suggestHistory(q)) push({ kind: 'history', title: h.title || displayUrl(h.url), url: h.url })
  return out
}
