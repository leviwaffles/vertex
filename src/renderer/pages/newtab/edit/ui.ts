// Small UI pieces for edit mode: a context menu (with one level of submenus) and an undo toast.
import { h } from '../../../common/dom'
import { icons } from '../../../common/icons'

export interface MenuItem {
  label: string
  /** A second, quieter line under the label. */
  hint?: string
  icon?: keyof typeof icons
  run?: () => void
  disabled?: boolean
  danger?: boolean
  sub?: MenuItem[]
  separator?: boolean
}

let openMenu: HTMLElement | null = null

export function closeMenu(): void {
  openMenu?.remove()
  openMenu = null
}

/** Show a menu at a point (clamped inside the window). Keyboard: arrows, Enter, Escape. */
export function showMenu(x: number, y: number, items: MenuItem[], label = 'Widget menu'): void {
  closeMenu()
  const el = build(items, label)
  document.body.append(el)
  openMenu = el
  const r = el.getBoundingClientRect()
  el.style.left = `${Math.max(6, Math.min(x, innerWidth - r.width - 6))}px`
  el.style.top = `${Math.max(6, Math.min(y, innerHeight - r.height - 6))}px`
  ;(el.querySelector('button:not([disabled])') as HTMLElement | null)?.focus()
  const away = (e: Event) => {
    if (openMenu && !openMenu.contains(e.target as Node)) {
      closeMenu()
      cleanup()
    }
  }
  const cleanup = () => {
    removeEventListener('pointerdown', away, true)
    removeEventListener('blur', onBlur)
    removeEventListener('scroll', onBlur, true)
  }
  const onBlur = () => {
    closeMenu()
    cleanup()
  }
  setTimeout(() => {
    addEventListener('pointerdown', away, true)
    addEventListener('blur', onBlur)
    addEventListener('scroll', onBlur, true)
  })
}

function build(items: MenuItem[], label: string): HTMLElement {
  const el = h('div.vx-menu', { role: 'menu', 'aria-label': label })
  for (const it of items) {
    if (it.separator) {
      el.append(h('div.sep', { role: 'separator' }))
      continue
    }
    const btn = h(
      `button.item${it.danger ? '.danger' : ''}${it.hint ? '.hinted' : ''}`,
      { type: 'button', role: 'menuitem', disabled: it.disabled || (it.sub && !it.sub.length) || undefined, 'aria-haspopup': it.sub ? 'menu' : undefined },
      h('span.ic', { html: it.icon ? icons[it.icon] : '' }),
      it.hint ? h('span.l', h('span.t', it.label), h('span.hint', it.hint)) : h('span.l', it.label),
      it.sub ? h('span.more', { html: icons.chevronRight }) : null
    )
    if (it.sub) {
      const openSub = () => {
        el.querySelector('.vx-menu')?.remove()
        const sub = build(it.sub!, it.label)
        sub.classList.add('sub')
        el.append(sub)
        const br = btn.getBoundingClientRect()
        const er = el.getBoundingClientRect()
        const sr = sub.getBoundingClientRect()
        const right = er.right + sr.width + 6 < innerWidth
        sub.style.left = right ? `${er.width - 4}px` : `${-sr.width + 4}px`
        sub.style.top = `${Math.min(br.top - er.top - 4, innerHeight - er.top - sr.height - 6)}px`
        return sub
      }
      btn.addEventListener('pointerenter', () => openSub())
      btn.addEventListener('click', () => (openSub().querySelector('button:not([disabled])') as HTMLElement | null)?.focus())
      btn.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight') (openSub().querySelector('button:not([disabled])') as HTMLElement | null)?.focus()
      })
    } else {
      btn.addEventListener('pointerenter', () => el.querySelector(':scope > .vx-menu')?.remove())
      btn.addEventListener('click', () => {
        closeMenu()
        it.run?.()
      })
    }
    el.append(btn)
  }
  el.addEventListener('keydown', (e) => {
    const list = [...el.querySelectorAll(':scope > button:not([disabled])')] as HTMLElement[]
    const i = list.indexOf(document.activeElement as HTMLElement)
    if (e.key === 'ArrowDown') list[(i + 1) % list.length]?.focus()
    else if (e.key === 'ArrowUp') list[(i - 1 + list.length) % list.length]?.focus()
    else if (e.key === 'Escape' || (e.key === 'ArrowLeft' && el.classList.contains('sub'))) {
      if (el.classList.contains('sub')) {
        const parent = el.parentElement
        el.remove()
        ;(parent?.querySelector('button[aria-haspopup]') as HTMLElement | null)?.focus()
      } else closeMenu()
    } else return
    e.preventDefault()
    e.stopPropagation()
  })
  return el
}

let toastEl: HTMLElement | null = null
let toastTimer: ReturnType<typeof setTimeout> | undefined

/** A short message at the bottom, optionally with an action (Undo). */
export function toast(message: string, action?: { label: string; run: () => void }, ms = 6000): void {
  toastEl?.remove()
  clearTimeout(toastTimer)
  const el = h(
    'div.vx-toast',
    { role: 'status', 'aria-live': 'polite' },
    h('span', message),
    action
      ? h(
          'button.btn.small',
          {
            type: 'button',
            onclick: () => {
              el.remove()
              action.run()
            }
          },
          action.label
        )
      : null
  )
  document.body.append(el)
  toastEl = el
  toastTimer = setTimeout(() => el.remove(), ms)
}

export function dismissToast(): void {
  toastEl?.remove()
  toastEl = null
  clearTimeout(toastTimer)
}
