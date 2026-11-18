// World clocks: a row per city with its time, how far ahead or behind it is, and day or night there
// (from the sun's actual altitude at that city, not a fixed 6-to-6 guess).
import { h } from '../common/dom'
import { icons } from '../common/icons'
import { cityById } from '@shared/widgets/cities'
import type { WidgetContext, WidgetHandle } from './api'
import { hm, offsetLabel, partsIn } from './lib-time'
import { sunAltitude } from './lib-astro'
import './styles/time.css'

type S = { cities: { city: string; name: string }[]; hour: 'global' | '12' | '24'; offset: boolean }

export function mount(ctx: WidgetContext): WidgetHandle {
  const list = h('div.wworld', { role: 'list' })
  ctx.el.append(list)

  const draw = (now: Date) => {
    const s = ctx.settings as S
    const h24 = s.hour === 'global' ? ctx.globals().hour24 : s.hour === '24'
    const rows = s.cities.map((c) => ({ ...c, def: cityById(c.city) })).filter((c) => c.def)
    if (!rows.length) {
      list.replaceChildren()
      ctx.state.empty('Add cities in this widget’s settings')
      return
    }
    ctx.state.ready()
    const localDay = now.getDate()
    list.replaceChildren(
      ...rows.map((c) => {
        const d = c.def!
        const p = partsIn(now, d.tz)
        const t = hm(p.h, p.m, h24)
        const alt = sunAltitude(now, d.lat, d.lon)
        const phase = alt > 0 ? 'day' : alt > -6 ? 'twilight' : 'night'
        const dayShift = p.d !== localDay ? (new Date(p.y, p.mo - 1, p.d) > new Date(now.getFullYear(), now.getMonth(), now.getDate()) ? 'Tomorrow' : 'Yesterday') : ''
        const sub = [s.offset ? offsetLabel(now, d.tz) : '', dayShift].filter(Boolean).join(' · ')
        return h(
          `div.city.${phase}`,
          { role: 'listitem', title: `${d.label}: ${phase === 'day' ? 'daytime' : phase === 'night' ? 'night' : 'twilight'}` },
          h('span.dn', { html: phase === 'night' ? icons.moon2 : icons.sun, 'aria-hidden': 'true' }),
          h('div.name', h('div.t', c.name?.trim() || d.label), sub ? h('div.s', sub) : null),
          h('div.when', t.text, t.ampm ? h('span.ampm', t.ampm) : null)
        )
      })
    )
  }
  let stop = ctx.every(60_000, draw, { align: 'minute', immediate: true })
  return {
    update: () => {
      stop()
      stop = ctx.every(60_000, draw, { align: 'minute', immediate: true })
    }
  }
}
