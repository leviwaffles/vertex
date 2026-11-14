// The widget gallery: a drawer listing every widget type, searchable and grouped by category, each
// with a live preview rendered by the real widget code in your theme. Click Add to drop a widget in the
// first free spot, or drag the card onto the board.
import { h } from '../../../common/dom'
import { icons } from '../../../common/icons'
import { CATALOG, CATEGORY_LABELS, PERMISSION_LABELS, type WidgetCategory, type WidgetDef } from '@shared/widgets/catalog'
import { newInstance } from '@shared/widgets/model'
import { hasCode } from '../runtime/registry'
import { WidgetHost } from '../runtime/host'
import type { Runtime } from '../runtime/runtime'

export interface GalleryHost {
  rt: Runtime
  add(type: string): void
  dragAdd(type: string, e: PointerEvent): void
  onClose(): void
}

const PREVIEW_W = 268
const PREVIEW_H = 120

let drawer: HTMLElement | null = null
let previews: WidgetHost[] = []
let io: IntersectionObserver | null = null
let lastQuery = ''
let lastCat: WidgetCategory | 'all' = 'all'

export const galleryOpen = (): boolean => !!drawer

export function closeGallery(): void {
  io?.disconnect()
  io = null
  for (const p of previews) p.destroy()
  previews = []
  drawer?.remove()
  drawer = null
  if (!document.querySelector('.wpanel, .gallery')) document.documentElement.classList.remove('panel-open')
}

/** Types that can be added (their code exists). */
const available = (): WidgetDef[] => CATALOG.filter((d) => hasCode(d.type))

export function openGallery(host: GalleryHost): void {
  if (drawer) return
  const search = h('input.input', { type: 'search', placeholder: 'Search widgets', value: lastQuery, 'aria-label': 'Search widgets' }) as HTMLInputElement
  const chips = h('div.gcats', { role: 'tablist', 'aria-label': 'Categories' })
  const list = h('div.glist')
  drawer = h(
    'aside.gallery',
    { role: 'dialog', 'aria-label': 'Add widgets' },
    h('header', h('div.ptitle', 'Add widgets'), h('button.icon-btn', { type: 'button', title: 'Close', 'aria-label': 'Close gallery', html: icons.close, onclick: () => (closeGallery(), host.onClose()) })),
    h('div.gsearch', h('span.ic', { html: icons.search }), search),
    chips,
    list
  )
  drawer.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      closeGallery()
      host.onClose()
    }
  })
  document.body.append(drawer)
  document.documentElement.classList.add('panel-open')
  io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) previews.find((p) => (e.target as HTMLElement).contains(p.el))?.setInView(e.isIntersecting)
    },
    { root: list, rootMargin: '200px 0px' }
  )

  const cats = [...new Set(available().map((d) => d.category))]
  const drawChips = () =>
    chips.replaceChildren(
      ...(['all', ...cats] as const).map((c) =>
        h(
          `button.chip${c === lastCat ? '.on' : ''}`,
          {
            type: 'button',
            role: 'tab',
            'aria-selected': String(c === lastCat),
            onclick: () => {
              lastCat = c
              drawChips()
              draw()
            }
          },
          c === 'all' ? 'All' : CATEGORY_LABELS[c]
        )
      )
    )

  const draw = () => {
    for (const p of previews) p.destroy()
    previews = []
    io?.disconnect()
    list.replaceChildren()
    const q = search.value.trim().toLowerCase()
    const onBoard = new Set(host.rt.board.widgets.map((w) => w.type))
    const shown = available().filter(
      (d) => (lastCat === 'all' || d.category === lastCat) && (!q || `${d.name} ${d.description} ${CATEGORY_LABELS[d.category]}`.toLowerCase().includes(q))
    )
    if (!shown.length) {
      list.append(h('p.gempty', 'No widgets match.'))
      return
    }
    for (const cat of cats) {
      const group = shown.filter((d) => d.category === cat)
      if (!group.length) continue
      list.append(h('h4.gcat', CATEGORY_LABELS[cat]))
      for (const d of group) list.append(card(host, d, !d.multi && onBoard.has(d.type)))
    }
  }

  search.addEventListener('input', () => {
    lastQuery = search.value
    draw()
  })
  drawChips()
  draw()
  search.focus()
}

function card(host: GalleryHost, d: WidgetDef, taken: boolean): HTMLElement {
  // The preview runs the real widget at its default size, scaled down to fit the card.
  const rt = host.rt
  const px = rt.toPx({ x: 0, y: 0, w: rt.freeform ? d.size.default.w * 80 : d.size.default.w, h: rt.freeform ? d.size.default.h * 72 : d.size.default.h })
  const scale = Math.min(1, PREVIEW_W / px.w, PREVIEW_H / px.h)
  const ph = new WidgetHost(newInstance(d.type, { x: 0, y: 0 }, { id: `preview-${d.type}` }), rt, true)
  previews.push(ph)
  Object.assign(ph.el.style, { left: '0', top: '0', width: `${px.w}px`, height: `${px.h}px` })
  const stage = h('div.gstage', { style: `width:${px.w}px;height:${px.h}px;transform:scale(${scale})` }, ph.el)
  const fit = h('div.gfit', { style: `width:${Math.round(px.w * scale)}px;height:${Math.round(px.h * scale)}px` }, stage)
  const box = h('div.gpreview', { inert: '', 'aria-hidden': 'true' }, fit)
  io?.observe(box)
  const add = h(
    'button.btn.small.primary',
    {
      type: 'button',
      disabled: taken,
      'aria-label': `Add ${d.name}`,
      onclick: (e: MouseEvent) => {
        e.stopPropagation()
        host.add(d.type)
      }
    },
    taken ? 'On board' : 'Add'
  )
  const el = h(
    'div.gcard',
    { dataset: { type: d.type } },
    box,
    h('div.gmeta', h('div.gname', h('span.ic', { html: icons[d.icon as keyof typeof icons] ?? icons.grid }), d.name), add),
    h('div.gdesc', d.description),
    d.permissions.length ? h('ul.perms', ...d.permissions.map((p) => h('li', PERMISSION_LABELS[p]))) : null
  )
  setTaken(el, taken)
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || el.classList.contains('taken') || (e.target as HTMLElement).closest('button')) return
    host.dragAdd(d.type, e)
  })
  return el
}

function setTaken(card: HTMLElement, taken: boolean): void {
  card.classList.toggle('taken', taken)
  card.title = taken ? 'Only one of this widget per board' : 'Drag onto the board, or click Add'
  const btn = card.querySelector('.gmeta button') as HTMLButtonElement
  btn.disabled = taken
  btn.textContent = taken ? 'On board' : 'Add'
}

/** The board changed: single-instance widgets already on it show "On board". */
export function refreshGallery(rt: Runtime): void {
  if (!drawer) return
  const onBoard = new Set(rt.board.widgets.map((w) => w.type))
  for (const card of drawer.querySelectorAll<HTMLElement>('.gcard')) {
    const d = CATALOG.find((x) => x.type === card.dataset.type)
    if (d) setTaken(card, !d.multi && onBoard.has(d.type))
  }
}
