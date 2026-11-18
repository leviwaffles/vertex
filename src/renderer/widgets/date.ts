// Date: today in several formats, with the week number and the day of the year.
import { h } from '../common/dom'
import type { WidgetContext, WidgetHandle } from './api'
import { dayKey, dayOfYear, daysInYear, weekNumber } from './lib-time'
import './styles/time.css'

type S = { format: 'long' | 'short' | 'numeric' | 'iso' | 'tile'; year: boolean; week: boolean; dayOfYear: boolean }

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wdate')
  ctx.el.append(root)

  const draw = (now: Date) => {
    const s = ctx.settings as S
    const g = ctx.globals()
    const extras: string[] = []
    if (s.week) extras.push(`Week ${weekNumber(now, g.weekStart)}`)
    if (s.dayOfYear) extras.push(`Day ${dayOfYear(now)} of ${daysInYear(now.getFullYear())}`)
    const meta = extras.length ? h('div.meta', extras.join(' · ')) : null
    root.className = `wdate ${s.format}`
    if (s.format === 'tile') {
      root.replaceChildren(
        h(
          'div.tile',
          h('div.mon', now.toLocaleDateString(undefined, { month: 'short' }).toUpperCase() + (s.year ? ` ${now.getFullYear()}` : '')),
          h('div.day', String(now.getDate())),
          h('div.wd', now.toLocaleDateString(undefined, { weekday: 'long' }))
        ),
        meta ?? ''
      )
      return
    }
    const text =
      s.format === 'iso'
        ? dayKey(now)
        : s.format === 'numeric'
          ? now.toLocaleDateString(undefined, { year: 'numeric', month: 'numeric', day: 'numeric' })
          : now.toLocaleDateString(undefined, {
              weekday: s.format === 'long' ? 'long' : 'short',
              month: s.format === 'long' ? 'long' : 'short',
              day: 'numeric',
              ...(s.year ? { year: 'numeric' } : {})
            })
    root.replaceChildren(h('div.main', text), meta ?? '')
  }
  let stop = ctx.every(60_000, draw, { align: 'minute', immediate: true })
  return {
    update: () => {
      stop()
      stop = ctx.every(60_000, draw, { align: 'minute', immediate: true })
    }
  }
}
