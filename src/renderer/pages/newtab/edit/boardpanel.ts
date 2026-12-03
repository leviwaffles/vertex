// The Boards panel (edit mode): your boards (new, switch, order, duplicate, delete, import, export,
// share codes), this board's options (layout, scrolling, background, palette, workspaces) and which
// board new tabs open on. Board option changes are undoable like any other edit.
import { h } from '../../../common/dom'
import { icons } from '../../../common/icons'
import { vx } from '../../../common/vx'
import { allPalettes } from '@shared/theme'
import { widgetDef } from '@shared/widgets/catalog'
import { deriveLayout, resolveOverlaps, limitsOn } from '@shared/widgets/layout'
import { FIB_COLS, FIB_GAPS, FIB_ROWS } from '@shared/widgets/fibsize'
import { fibBoard, newBoard, type Board, type BoardsDoc } from '@shared/widgets/model'
import { availableStarters, starterBoard } from '@shared/widgets/starters'
import { decodeBoardCode, encodeBoardCode } from '@shared/widgets/sharecode'
import type { ShapeStyle } from '@shared/types'
import { hasCode } from '../runtime/registry'
import type { Runtime } from '../runtime/runtime'
import { fieldRow, segmented, sliderEl, switchEl } from './form'
import { showMenu, toast } from './ui'

export interface BoardPanelHost {
  rt: Runtime
  /** Save a changed board as one undo step. */
  apply(board: Board, key: string): void
}

const SHAPES: { value: ShapeStyle; label: string }[] = [
  { value: 'vertices', label: 'Vertices' },
  { value: 'circles', label: 'Circles' },
  { value: 'triangles', label: 'Triangles' },
  { value: 'hexagons', label: 'Hexagons' },
  { value: 'squares', label: 'Squares' },
  { value: 'lines', label: 'Lines' },
  { value: 'arcs', label: 'Arcs' },
  { value: 'blobs', label: 'Soft blobs' },
  { value: 'dots', label: 'Dot grid' },
  { value: 'topo', label: 'Topographic' },
  { value: 'mixed', label: 'Mixed' }
]

let panel: HTMLElement | null = null
let tab: 'boards' | 'board' = 'boards'

export const boardPanelOpen = (): boolean => !!panel

export function closeBoardPanel(): void {
  panel?.remove()
  panel = null
  if (!document.querySelector('.wpanel, .gallery')) document.documentElement.classList.remove('panel-open')
}

/** Wait (briefly) for a board added in main to arrive here through the live update. */
async function arrived(rt: Runtime, id: string): Promise<boolean> {
  for (let i = 0; i < 60; i++) {
    if (rt.boards().some((b) => b.id === id)) return true
    await new Promise((r) => setTimeout(r, 25))
  }
  return false
}

export function openBoardPanel(host: BoardPanelHost, which: 'boards' | 'board' = tab): void {
  tab = which
  const keep = panel?.querySelector('.pbody')?.scrollTop ?? 0
  const same = panel?.dataset.tab === which
  panel?.remove()
  const body = h('div.pbody', { role: 'tabpanel' }, which === 'boards' ? boardsTab(host) : boardTab(host))
  const el = h(
    'aside.wpanel.board-panel',
    { role: 'dialog', 'aria-label': 'Boards', dataset: { tab: which } },
    h('header', h('div.ptitle', which === 'boards' ? 'Boards' : host.rt.board.name), h('button.icon-btn', { type: 'button', title: 'Close (Esc)', 'aria-label': 'Close', html: icons.close, onclick: closeBoardPanel })),
    h(
      'div.ptabs',
      { role: 'tablist' },
      ...(['boards', 'board'] as const).map((t) =>
        h(`button${t === which ? '.on' : ''}`, { type: 'button', role: 'tab', 'aria-selected': String(t === which), onclick: () => openBoardPanel(host, t) }, t === 'boards' ? 'All boards' : 'This board')
      )
    ),
    body
  )
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      closeBoardPanel()
    }
  })
  panel = el
  document.body.append(el)
  document.documentElement.classList.add('panel-open')
  if (same) body.scrollTop = keep
}

/** Re-render the open panel (after an undo, a live update or a board switch). */
export function refreshBoardPanel(host: BoardPanelHost): void {
  if (panel) openBoardPanel(host, tab)
}

// ---------------- all boards ----------------
function boardsTab(host: BoardPanelHost): HTMLElement {
  const rt = host.rt
  const list = rt.boards()
  const all = rt.doc.boards
  const rows = h('div.blist', { role: 'list' })
  list.forEach((b, i) => {
    const on = b.id === rt.board.id
    const shared = b.workspaces === 'all'
    const del = h('button.icon-btn', { type: 'button', title: 'Delete board', 'aria-label': `Delete ${b.name}`, html: icons.trash, disabled: all.length <= 1 })
    let armed = false
    del.addEventListener('click', async () => {
      // Two clicks: the first arms it (the board and its widgets' data go after 15 minutes).
      if (!armed) {
        armed = true
        del.classList.add('armed')
        del.title = 'Click again to delete'
        setTimeout(() => {
          armed = false
          del.classList.remove('armed')
          del.title = 'Delete board'
        }, 2500)
        return
      }
      const next = list.find((x) => x.id !== b.id)
      if (on && next) rt.switchTo(next.id)
      if (await vx.invoke('board.remove', b.id)) toast(`Deleted ${b.name}`)
    })
    const move = (d: -1 | 1) => {
      const ids = all.map((x) => x.id)
      const j = list[i + d]
      if (!j) return
      const a = ids.indexOf(b.id)
      const c = ids.indexOf(j.id)
      ;[ids[a], ids[c]] = [ids[c], ids[a]]
      void vx.invoke('board.order', ids)
    }
    rows.append(
      h(
        `div.brow${on ? '.on' : ''}`,
        { role: 'listitem' },
        h('button.bname', { type: 'button', title: on ? 'Showing now' : `Show ${b.name}`, onclick: () => rt.switchTo(b.id) }, h('span.bdot'), h('span', b.name), i < 9 ? h('span.bkey', `Alt+${i + 1}`) : null),
        h('span.btag', shared ? 'All workspaces' : `${b.workspaces.length} workspace${b.workspaces.length === 1 ? '' : 's'}`),
        h('button.icon-btn', { type: 'button', title: 'Move up', 'aria-label': `Move ${b.name} up`, html: icons.chevronUp, disabled: i === 0, onclick: () => move(-1) }),
        h('button.icon-btn', { type: 'button', title: 'Move down', 'aria-label': `Move ${b.name} down`, html: icons.chevronDown, disabled: i === list.length - 1, onclick: () => move(1) }),
        h('button.icon-btn', {
          type: 'button',
          title: 'Duplicate (with its widgets’ data)',
          'aria-label': `Duplicate ${b.name}`,
          html: icons.copy,
          onclick: async () => {
            const id = await vx.invoke('board.duplicate', b.id)
            if (id && (await arrived(rt, id))) rt.switchTo(id)
          }
        }),
        del
      )
    )
  })

  const addNew = async (board: Board | null) => {
    if (!board) return
    // New boards start in this workspace only when you have several; otherwise they're shared.
    const ws = rt.settings().workspaces.length > 1 ? [rt.workspaceId()] : 'all'
    try {
      const id = await vx.invoke('board.add', { ...board, workspaces: ws })
      if (id && (await arrived(rt, id))) rt.switchTo(id)
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Couldn’t add the board')
    }
  }
  const newBtn = h('button.btn.small.primary', { type: 'button' }, 'New board')
  newBtn.addEventListener('click', () => {
    const r = newBtn.getBoundingClientRect()
    showMenu(
      r.left,
      r.bottom + 4,
      [
        { label: 'Blank board', icon: 'plus', run: () => void addNew(newBoard(`Board ${all.length + 1}`)) },
        { separator: true, label: '' },
        ...availableStarters(hasCode).map((s) => ({ label: s.name, hint: s.description, icon: 'grid' as const, run: () => void addNew(starterBoard(s.id)) }))
      ],
      'New board'
    )
  })

  // Import / export / share codes
  let withData = false
  const dataSwitch = switchEl(false, (v) => (withData = v), 'Include widget data')
  const exportBtn = (label: string, ids: string[] | null) =>
    h('button.btn.small', {
      type: 'button',
      onclick: async () => {
        try {
          if (await vx.invoke('board.export', ids, withData)) toast('Exported')
        } catch (err) {
          toast(err instanceof Error ? err.message : 'Export failed')
        }
      }
    }, label)
  const afterImport = async (r: { ids: string[]; names: string[]; skipped: number } | null) => {
    if (!r) return
    toast(`Imported ${r.names.join(', ')}${r.skipped ? ` (${r.skipped} widget${r.skipped === 1 ? '' : 's'} Vertex doesn’t have were left out)` : ''}`)
    if (r.ids[0] && (await arrived(rt, r.ids[0]))) rt.switchTo(r.ids[0])
  }
  const codeOut = h('input.input', { readonly: true, placeholder: 'Code for this board', 'aria-label': 'Share code for this board' }) as HTMLInputElement
  const codeIn = h('input.input', { placeholder: 'Paste a board code (VXB1-…)', 'aria-label': 'Board code to import', spellcheck: 'false' }) as HTMLInputElement

  return h(
    'div',
    rows,
    h('div.pactions', newBtn),
    h('h4.psub', 'New tabs open on'),
    openOnEditor(host),
    h('h4.psub', 'Export and import'),
    fieldRow('Include widget data', dataSwitch, { help: 'Notes, to-dos and other things widgets saved. Keys and passwords are never exported.' }),
    h('div.pactions', exportBtn('Export this board…', [rt.board.id]), exportBtn('Export all boards…', null)),
    h(
      'div.pactions',
      h('button.btn.small', {
        type: 'button',
        onclick: async () => {
          try {
            await afterImport(await vx.invoke('board.import'))
          } catch (err) {
            toast(err instanceof Error ? err.message : 'Import failed')
          }
        }
      }, 'Import from file…')
    ),
    h('h4.psub', 'Share code'),
    h('p.fhelp', 'A short code with this board’s layout and widget settings (no widget data). Anyone with Vertex can paste it to get a copy.'),
    h(
      'div.inline',
      codeOut,
      h('button.btn.small', {
        type: 'button',
        onclick: async () => {
          codeOut.value = await encodeBoardCode([rt.board])
          codeOut.select()
          try {
            await navigator.clipboard.writeText(codeOut.value)
            toast('Code copied')
          } catch {
            toast('Code ready: copy it from the box')
          }
        }
      }, 'Copy code')
    ),
    h(
      'div.inline',
      codeIn,
      h('button.btn.small', {
        type: 'button',
        onclick: async () => {
          try {
            await afterImport(await vx.invoke('board.importRaw', await decodeBoardCode(codeIn.value)))
            codeIn.value = ''
          } catch (err) {
            toast(err instanceof Error ? err.message : 'That code didn’t work')
          }
        }
      }, 'Import')
    )
  )
}

function openOnEditor(host: BoardPanelHost): HTMLElement {
  const rt = host.rt
  const doc = rt.doc
  const o = doc.openOn
  const save = (openOn: BoardsDoc['openOn']) => vx.invoke('board.meta', { openOn }).then(() => setTimeout(() => refreshBoardPanel(host), 60))
  const boardSelect = (value: string | undefined, onPick: (id: string) => void, label: string) => {
    const s = h('select.input', { 'aria-label': label }, ...doc.boards.map((b) => h('option', { value: b.id }, b.name))) as HTMLSelectElement
    s.value = value && doc.boards.some((b) => b.id === value) ? value : doc.boards[0].id
    s.addEventListener('change', () => onPick(s.value))
    return s
  }
  const box = h('div.fform')
  box.append(
    segmented(o.mode, [{ value: 'last', label: 'Last used' }, { value: 'fixed', label: 'One board' }, { value: 'schedule', label: 'By time of day' }], (mode) => {
      if (mode === 'last') void save({ mode: 'last' })
      if (mode === 'fixed') void save({ mode: 'fixed', boardId: o.boardId ?? rt.board.id })
      if (mode === 'schedule') void save({ mode: 'schedule', schedule: o.schedule?.length ? o.schedule : [{ from: '08:00', boardId: rt.board.id }] })
    }, 'New tabs open on')
  )
  if (o.mode === 'fixed') box.append(fieldRow('Board', boardSelect(o.boardId, (id) => void save({ mode: 'fixed', boardId: id }), 'Board new tabs open on')))
  if (o.mode === 'schedule') {
    const sched = [...(o.schedule ?? [])]
    sched.forEach((s, i) => {
      const time = h('input.input.time', { type: 'time', value: s.from, 'aria-label': `From time ${i + 1}` }) as HTMLInputElement
      time.addEventListener('change', () => {
        if (!/^\d\d:\d\d$/.test(time.value)) return
        sched[i] = { ...s, from: time.value }
        void save({ mode: 'schedule', schedule: sched })
      })
      box.append(
        h(
          'div.inline.sched',
          h('span.fhelp', 'From'),
          time,
          boardSelect(s.boardId, (id) => {
            sched[i] = { ...s, boardId: id }
            void save({ mode: 'schedule', schedule: sched })
          }, `Board from ${s.from}`),
          h('button.icon-btn', { type: 'button', title: 'Remove', 'aria-label': `Remove the ${s.from} entry`, html: icons.close, disabled: sched.length <= 1, onclick: () => void save({ mode: 'schedule', schedule: sched.filter((_, j) => j !== i) }) })
        )
      )
    })
    box.append(h('button.btn.small', { type: 'button', disabled: sched.length >= 24, onclick: () => void save({ mode: 'schedule', schedule: [...sched, { from: '18:00', boardId: rt.board.id }] }) }, 'Add a time'))
  }
  return box
}

// ---------------- this board ----------------
function boardTab(host: BoardPanelHost): HTMLElement {
  const rt = host.rt
  const b = rt.board
  const set = (patch: Partial<Board>, key: string) => {
    host.apply({ ...rt.board, ...patch }, `board:${b.id}:${key}`)
  }
  const name = h('input.input', { value: b.name, maxlength: '40', 'aria-label': 'Board name' }) as HTMLInputElement
  name.addEventListener('input', () => {
    if (name.value.trim()) set({ name: name.value.trim() }, 'name')
  })

  // Workspaces
  const wsList = rt.settings().workspaces
  const wsBox = h('div.fform')
  const drawWs = () => {
    const cur = rt.board.workspaces
    wsBox.replaceChildren(
      fieldRow('All workspaces', switchEl(cur === 'all', (on) => (set({ workspaces: on ? 'all' : [rt.workspaceId()] }, 'ws'), drawWs()), 'Show in all workspaces')),
      ...(cur === 'all'
        ? []
        : wsList.map((w) =>
            fieldRow(
              w.name,
              switchEl(cur.includes(w.id), (on) => {
                const now = rt.board.workspaces === 'all' ? [] : rt.board.workspaces
                const next = on ? [...new Set([...now, w.id])] : now.filter((x) => x !== w.id)
                if (!next.length) return toast('A board needs at least one workspace')
                set({ workspaces: next }, 'ws')
              }, `Show in ${w.name}`)
            )
          ))
    )
  }
  drawWs()

  // Layout conversions keep widgets where they are when the grid or mode changes.
  const limits = (id: string) => {
    const t = b.widgets.find((w) => w.id === id)?.type
    return t ? limitsOn(widgetDef(t)?.size, rt.board.sizing === 'fib', 1, 1) : undefined
  }
  const setSizing = async (sizing: Board['sizing']) => {
    const cur = rt.board
    if (sizing === cur.sizing) return
    if (sizing === 'fib') set({ ...fibBoard(cur) }, 'sizing')
    else set({ sizing }, 'sizing')
    setTimeout(() => refreshBoardPanel(host), 0)
  }
  const useOld = async () => {
    const old = await vx.invoke('board.oldLayout', rt.board.id)
    if (!old) return toast('There’s no earlier layout for this board')
    const at = new Map(old.widgets.map((w) => [w.id, w]))
    set({ sizing: 'free', grid: old.grid, widgets: rt.board.widgets.map((w) => (at.has(w.id) ? { ...w, rect: at.get(w.id)!.rect, layouts: at.get(w.id)!.layouts } : w)) }, 'old-layout')
    toast('This board has its old layout back, with free sizes')
    setTimeout(() => refreshBoardPanel(host), 0)
  }
  const setCols = (cols: number) => {
    const cur = rt.board
    if (cur.mode !== 'grid' || cols === cur.grid.cols) return
    const items = cur.widgets.map((w) => ({ id: w.id, rect: w.rect, locked: w.locked }))
    const laid = resolveOverlaps(deriveLayout(items, cur.grid.cols, cols, limits), cols, limits)
    const rect = new Map(laid.map((i) => [i.id, i.rect]))
    set({ grid: { ...cur.grid, cols }, widgets: cur.widgets.map((w) => ({ ...w, rect: rect.get(w.id) ?? w.rect, layouts: undefined })) }, 'cols')
  }
  const setMode = (mode: Board['mode']) => {
    const cur = rt.board
    if (mode === cur.mode) return
    const { colW, rowH, gap } = rt.geometry()
    const cw = colW + gap
    const rh = rowH + gap
    let widgets = cur.widgets
    if (mode === 'freeform') {
      widgets = cur.widgets.map((w) => ({ ...w, rect: { x: Math.round(w.rect.x * cw), y: Math.round(w.rect.y * rh), w: Math.round(w.rect.w * colW + (w.rect.w - 1) * gap), h: Math.round(w.rect.h * rowH + (w.rect.h - 1) * gap) }, layouts: undefined }))
    } else {
      const items = cur.widgets.map((w) => ({ id: w.id, locked: w.locked, rect: { x: Math.round(w.rect.x / cw), y: Math.round(w.rect.y / rh), w: Math.max(1, Math.round((w.rect.w + gap) / cw)), h: Math.max(1, Math.round((w.rect.h + gap) / rh)) } }))
      const rect = new Map(resolveOverlaps(items, cur.grid.cols, limits).map((i) => [i.id, i.rect]))
      widgets = cur.widgets.map((w) => ({ ...w, rect: rect.get(w.id)!, layouts: undefined }))
    }
    set({ mode, widgets, collision: mode === 'grid' && cur.collision === 'overlap' ? 'push' : cur.collision }, 'mode')
    setTimeout(() => refreshBoardPanel(host), 0)
  }

  // Background and palette
  const bg = b.background
  const own = bg.settings
  const bgBox = h('div.fform')
  const setBg = (patch: Partial<Board['background']>, key: string) => set({ background: { ...rt.board.background, ...patch } }, `bg-${key}`)
  bgBox.append(
    fieldRow(
      'Background scrolling',
      segmented(bg.mode, [{ value: 'fixed', label: 'Fixed' }, { value: 'scroll', label: 'Scrolls' }, { value: 'parallax', label: 'Parallax' }], (m) => setBg({ mode: m }, 'mode'), 'Background scrolling'),
      { stack: true, help: 'Fixed stays still behind the widgets; Scrolls makes one seamless background as tall as the board; Parallax moves it slower than the widgets.' }
    ),
    fieldRow(
      'Own background',
      switchEl(!!own, (on) => {
        setBg({ settings: on ? { kind: 'generated', style: 'vertices', seed: Math.floor(Math.random() * 1e6) } : undefined }, 'own')
        setTimeout(() => refreshBoardPanel(host), 0)
      }, 'Use this board’s own background'),
      { help: 'Off: the workspace background.' }
    )
  )
  if (own) {
    const shape = h('select.input', { 'aria-label': 'Shape style' }, ...SHAPES.map((s) => h('option', { value: s.value }, s.label))) as HTMLSelectElement
    shape.value = own.style ?? 'vertices'
    shape.addEventListener('change', () => setBg({ settings: { ...own, kind: 'generated', style: shape.value as ShapeStyle } }, 'style'))
    bgBox.append(
      fieldRow(
        'Wallpaper',
        segmented(
          own.kind ?? rt.settings().background.kind,
          [{ value: 'generated', label: 'Shapes' }, ...(own.imagePath ? [{ value: 'image' as const, label: 'Image' }] : []), { value: 'gradient', label: 'Gradient' }, { value: 'solid', label: 'Solid' }],
          (kind) => {
            setBg({ settings: { ...rt.board.background.settings, kind, ...(kind === 'gradient' ? { animate: true } : {}) } }, 'kind')
            setTimeout(() => refreshBoardPanel(host), 0)
          },
          'Wallpaper'
        ),
        { stack: true }
      ),
      own.kind === 'gradient' ? fieldRow('Colors', segmented(own.gradientStops ?? 3, [{ value: 2, label: '2' }, { value: 3, label: '3' }], (v) => setBg({ settings: { ...rt.board.background.settings, gradientStops: v as 2 | 3 } }, 'stops'), 'Gradient colors')) : '',
      own.kind === 'solid'
        ? fieldRow('Color', segmented(own.solidColor ?? 'theme', [{ value: 'theme', label: 'Theme' }, { value: 'accent1', label: 'Accent 1' }, { value: 'accent2', label: 'Accent 2' }, { value: 'accent3', label: 'Accent 3' }], (v) => setBg({ settings: { ...rt.board.background.settings, solidColor: v } }, 'solid'), 'Solid color'), { stack: true })
        : '',
      fieldRow('Shapes', shape),
      h(
        'div.pactions',
        h('button.btn.small', { type: 'button', onclick: () => setBg({ settings: { ...rt.board.background.settings, seed: Math.floor(Math.random() * 1e6) } }, 'seed') }, 'Reshuffle'),
        h('button.btn.small', {
          type: 'button',
          onclick: async () => {
            try {
              const file = await vx.invoke('background.pickImage')
              if (file) setBg({ settings: { ...rt.board.background.settings, kind: 'image', imagePath: file } }, 'image')
            } catch (err) {
              toast(err instanceof Error ? err.message : 'Couldn’t use that image')
            }
          }
        }, 'Use an image…'),
        own.kind === 'image' ? h('button.btn.small.ghost', { type: 'button', onclick: () => setBg({ settings: { ...rt.board.background.settings, kind: 'generated' } }, 'shapes') }, 'Back to shapes') : null
      )
    )
  }
  const pal = h('select.input', { 'aria-label': 'Accent palette' }, h('option', { value: '' }, 'Workspace palette'), ...allPalettes(rt.settings()).map((p) => h('option', { value: p.id }, p.name))) as HTMLSelectElement
  pal.value = b.paletteId ?? ''
  pal.addEventListener('change', () => set({ paletteId: pal.value || undefined }, 'palette'))

  const g = b.grid
  return h(
    'div',
    h(
      'div.fform',
      fieldRow('Name', name, { stack: true }),
      fieldRow('Accent palette', pal, { stack: true, help: 'Colors for this board only.' })
    ),
    h('h4.psub', 'Workspaces'),
    wsBox,
    h('h4.psub', 'Layout'),
    h(
      'div.fform',
      fieldRow('Placement', segmented(b.mode, [{ value: 'grid', label: 'Grid' }, { value: 'freeform', label: 'Freeform' }], setMode, 'Placement'), { help: 'Freeform places widgets by the pixel and lets them overlap.' }),
      b.mode === 'grid'
        ? fieldRow('Widget sizes', segmented(b.sizing, [{ value: 'fib', label: 'Fibonacci' }, { value: 'free', label: 'Free' }], (v) => void setSizing(v), 'Widget sizes'), { help: 'Fibonacci: widths and heights of 1, 2, 3, 5, 8 or 13 cells.' })
        : null,
      b.mode === 'grid' && b.sizing === 'fib' ? fieldRow('Columns', segmented(String(g.cols), FIB_COLS.map((n) => ({ value: String(n), label: String(n) })), (v) => setCols(Number(v)), 'Columns')) : null,
      b.mode === 'grid' && b.sizing === 'fib' ? fieldRow('Row height', segmented(String(g.row), FIB_ROWS.slice(0, 5).map((n) => ({ value: String(n), label: String(n) })), (v) => set({ grid: { ...rt.board.grid, row: Number(v) } }, 'row'), 'Row height'), { stack: true }) : null,
      b.mode === 'grid' && b.sizing === 'fib' ? fieldRow('Gap', segmented(String(g.gap), FIB_GAPS.map((n) => ({ value: String(n), label: String(n) })), (v) => set({ grid: { ...rt.board.grid, gap: Number(v) } }, 'gap'), 'Gap'), { stack: true }) : null,
      b.mode === 'grid' && b.sizing === 'fib' ? fieldRow('Layout from before', h('button.btn.small', { type: 'button', onclick: () => void useOld() }, 'Use it'), { help: 'The sizes and places this board had before Fibonacci sizes. Switches it to free sizes; undo works.' }) : null,
      b.mode === 'grid' && b.sizing === 'free' ? fieldRow('Columns', sliderEl(g.cols, 4, 24, 1, String, (v) => setCols(v), 'Columns'), { stack: true }) : null,
      b.mode === 'grid' && b.sizing === 'free' ? fieldRow('Row height', sliderEl(g.row, 24, 240, 4, (v) => `${v}px`, (v) => set({ grid: { ...rt.board.grid, row: v } }, 'row'), 'Row height'), { stack: true }) : null,
      b.mode === 'freeform' || b.sizing === 'free' ? fieldRow('Gap', sliderEl(g.gap, 0, 48, 1, (v) => `${v}px`, (v) => set({ grid: { ...rt.board.grid, gap: v } }, 'gap'), 'Gap'), { stack: true }) : null,
      fieldRow(
        'When widgets meet',
        segmented(b.collision, [{ value: 'push', label: 'Push' }, { value: 'swap', label: 'Swap' }, ...(b.mode === 'freeform' ? [{ value: 'overlap' as const, label: 'Overlap' }] : [])], (v) => set({ collision: v }, 'collision'), 'When widgets meet'),
        { stack: true }
      ),
      b.mode === 'grid'
        ? fieldRow('When the window is narrow or wide', segmented(b.reflow ? 'reflow' : 'keep', [{ value: 'keep', label: 'Keep the layout' }, { value: 'reflow', label: 'Rearrange' }], (v) => set({ reflow: v === 'reflow' || undefined }, 'reflow'), 'When the window is narrow or wide'), { stack: true, help: 'Keep the layout: widgets stay where they are and only get narrower or wider. Rearrange: narrow windows use the narrow layout and very wide ones the wide layout.' })
        : null,
      b.mode === 'grid' ? fieldRow('Auto-compact', switchEl(b.compact, (v) => set({ compact: v }, 'compact'), 'Auto-compact'), { help: 'Widgets float up to fill gaps.' }) : null,
      fieldRow('Align', segmented(b.align, [{ value: 'center', label: 'Center' }, { value: 'top', label: 'Top' }], (v) => set({ align: v }, 'align'), 'Align'), { help: 'Where a short board sits in the window.' }),
      fieldRow('Max width', sliderEl(b.maxWidth, 480, 4000, 20, (v) => (v >= 4000 ? 'Full' : `${v}px`), (v) => set({ maxWidth: v }, 'maxw'), 'Max width'), { stack: true }),
      fieldRow('Margin', sliderEl(b.margin, 0, 200, 4, (v) => `${v}px`, (v) => set({ margin: v }, 'margin'), 'Margin'), { stack: true })
    ),
    h('h4.psub', 'Scrolling'),
    h(
      'div.fform',
      fieldRow('Long boards', segmented(b.fit, [{ value: 'scroll', label: 'Scroll' }, { value: 'fit', label: 'Scale to fit' }], (v) => set({ fit: v }, 'fit'), 'Long boards'), { help: 'Scale to fit shrinks the board so it never scrolls.' }),
      fieldRow('Snap by screen', switchEl(b.snapScroll, (v) => set({ snapScroll: v }, 'snap'), 'Snap by screen'), { help: 'Scrolling stops at each screen-height section, like pages.' }),
      fieldRow('Remember scroll position', switchEl(b.rememberScroll, (v) => set({ rememberScroll: v }, 'remember'), 'Remember scroll position'), { help: 'Off: new tabs open at the top.' })
    ),
    h('h4.psub', 'Background'),
    bgBox
  )
}
