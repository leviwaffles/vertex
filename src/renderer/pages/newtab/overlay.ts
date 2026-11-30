// The board on top of a page (vertex://newtab/?overlay): the same widgets over the page you're on. Esc, a
// click on empty space, the close button or the shortcut puts it away.
import { vx } from '../../common/vx'
import { h } from '../../common/dom'
import { icons } from '../../common/icons'

export const isOverlay = new URLSearchParams(location.search).has('overlay')

const close = () => void vx.invoke('board.overlayClose')

export function initOverlay(dock: HTMLElement): void {
  document.documentElement.classList.add('overlay')
  document.title = 'Board'
  dock.replaceChildren(h('button.icon-btn', { type: 'button', title: 'Close the board (Esc)', 'aria-label': 'Close the board', html: icons.close, onclick: close }))
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('dialog[open], .vx-menu')) return
    // Esc in a field leaves the field first.
    const t = e.target as HTMLElement
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable) return t.blur()
    close()
  })
  document.addEventListener('click', (e) => {
    const t = e.target as HTMLElement
    if (t === document.documentElement || t === document.body || t.id === 'board') close()
  })
}
