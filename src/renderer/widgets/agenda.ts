// Agenda: upcoming events from one or more iCal feeds, read-only. Feeds are fetched through Vertex's
// widget network service (only the addresses typed into this widget's settings), parsed with ical.js
// (recurring events and time zones expanded properly), and shared with the Calendar widget.
import { h } from '../common/dom'
import type { WidgetContext, WidgetHandle } from './api'
import { WidgetFetchError } from './api'
import { CH_AGENDA, type AgendaPayload } from './channels'
import { dayKey, hm } from './lib-time'
import type { AgendaEvent } from './lib-ics'
import './styles/time.css'

type Feed = { url: string; name: string; accent: '1' | '2' | '3' }
type S = { feeds: Feed[]; days: number; hour: 'global' | '12' | '24' }

const SAMPLE = (now: Date): AgendaEvent[] => {
  const at = (d: number, hh: number, mm = 0) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + d, hh, mm)
  return [
    { uid: '1', title: 'Team stand-up', start: at(0, 9, 30), end: at(0, 9, 45), allDay: false, location: '', feed: 0 },
    { uid: '2', title: 'Design review', start: at(0, 14), end: at(0, 15), allDay: false, location: 'Room 4', feed: 1 },
    { uid: '3', title: 'Holiday', start: at(2, 0), end: at(3, 0), allDay: true, location: '', feed: 2 },
    { uid: '4', title: 'Dentist', start: at(3, 11), end: at(3, 12), allDay: false, location: '', feed: 0 }
  ]
}

export function mount(ctx: WidgetContext): WidgetHandle {
  const list = h('div.wagenda.wk-list', { role: 'list' })
  ctx.el.append(list)
  let events: AgendaEvent[] = []
  let errors: string[] = []

  const draw = () => {
    const s = ctx.settings as S
    const h24 = s.hour === 'global' ? ctx.globals().hour24 : s.hour === '24'
    const now = new Date()
    const horizon = new Date(now.getFullYear(), now.getMonth(), now.getDate() + s.days)
    const upcoming = events.filter((e) => e.end > now && e.start < horizon)
    if (!upcoming.length) {
      list.replaceChildren()
      if (errors.length) ctx.state.error(errors[0], () => void load(true))
      else ctx.state.empty(s.feeds.some((f) => f.url) ? `Nothing in the next ${s.days} days` : 'Add a calendar feed in this widget’s settings')
      return
    }
    ctx.state.ready()
    const groups = new Map<string, AgendaEvent[]>()
    for (const e of upcoming) {
      const k = e.start < now ? dayKey(now) : dayKey(e.start)
      ;(groups.get(k) ?? groups.set(k, []).get(k)!).push(e)
    }
    const today = dayKey(now)
    const tomorrow = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1))
    const rows: HTMLElement[] = []
    for (const [k, list2] of groups) {
      const [y, m, d] = k.split('-').map(Number)
      const label = k === today ? 'Today' : k === tomorrow ? 'Tomorrow' : new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })
      rows.push(h('div.day', label))
      for (const e of list2) {
        const t = hm(e.start.getHours(), e.start.getMinutes(), h24)
        const accent = s.feeds[e.feed]?.accent ?? '1'
        const live = e.start <= now && e.end > now
        rows.push(
          h(
            `div.ev${live ? '.now' : ''}`,
            { role: 'listitem' },
            h(`i.mark.a${accent}`),
            h('span.time.wk-num', e.allDay ? 'All day' : `${t.text}${t.ampm ? ' ' + t.ampm.toLowerCase() : ''}`),
            h('span.t', e.title, e.location ? h('span.loc', ` · ${e.location}`) : null)
          )
        )
      }
    }
    if (errors.length) rows.push(h('div.wk-sub.warn', errors.join(' · ')))
    list.replaceChildren(...rows)
  }

  const publish = () => {
    const s = ctx.settings as S
    const payload: AgendaPayload = {
      events: events.slice(0, 400).map((e) => ({ title: e.title, start: e.start.getTime(), end: e.end.getTime(), allDay: e.allDay, accent: Number(s.feeds[e.feed]?.accent ?? 1) as 1 | 2 | 3 }))
    }
    ctx.bus.emit(CH_AGENDA, payload)
  }

  let oldest = 0
  const load = async (fresh = false) => {
    const s = ctx.settings as S
    const now = new Date()
    const from = new Date(now.getFullYear(), now.getMonth(), now.getDate())
    // Calendar shows a whole month around today, so read a bit more than the agenda shows.
    const to = new Date(from.getFullYear(), from.getMonth(), from.getDate() + Math.max(s.days, 42))
    if (ctx.preview) {
      events = SAMPLE(now)
      draw()
      return
    }
    const feeds = s.feeds.map((f, i) => ({ ...f, i })).filter((f) => f.url)
    if (!feeds.length) {
      events = []
      errors = []
      draw()
      publish()
      return
    }
    const { eventsBetween } = await import('./lib-ics')
    const all: AgendaEvent[] = []
    const errs: string[] = []
    oldest = 0
    for (const f of feeds) {
      try {
        const r = await ctx.fetch(f.url.replace(/^webcal:/i, 'https:'), { ttl: 10 * 60_000, maxBytes: 5_000_000, fresh, headers: { accept: 'text/calendar, */*;q=0.5' } })
        if (r.stale) oldest = oldest ? Math.min(oldest, r.fetchedAt) : r.fetchedAt
        all.push(...eventsBetween(r.text, from, to, f.i))
      } catch (err) {
        const name = f.name || new URL(f.url).hostname
        errs.push(err instanceof WidgetFetchError ? `${name}: ${err.message}` : `${name}: couldn’t read this calendar`)
      }
    }
    // The list shows `days` ahead; the Calendar gets the whole window.
    events = all.sort((a, b) => a.start.getTime() - b.start.getTime())
    errors = errs
    draw()
    publish()
    if (oldest) ctx.state.offline(oldest)
    if (errs.length === feeds.length) throw new Error(errs[0])
  }

  ctx.refresh(() => load())
  // Re-sort / drop finished events each minute without refetching.
  ctx.every(60_000, draw, { align: 'minute', immediate: false })
  return {
    update: () => void load(true).catch(() => {})
  }
}
