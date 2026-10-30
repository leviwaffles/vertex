// Shared bits for internal pages: page header with the live logo.
import { logoSvg } from '@shared/logo'
import type { ResolvedTheme } from '@shared/theme'
import { h } from './dom'

export function pageHeader(title: string, theme: ResolvedTheme, extra?: HTMLElement): HTMLElement {
  return h('header.page-head', h('span.logo', { html: logoSvg(theme.accents.accents, { size: 28, dot: 'var(--text)' }) }), h('h1', title), h('div.grow'), extra ?? null)
}

export function dayLabel(ms: number): string {
  const d = new Date(ms)
  const today = new Date()
  const y = new Date(Date.now() - 86400000)
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString()
  if (same(d, today)) return 'Today'
  if (same(d, y)) return 'Yesterday'
  return d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' })
}
