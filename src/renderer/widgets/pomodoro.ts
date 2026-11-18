// Pomodoro: focus rounds and breaks with a daily count. The phase's end time is saved and the end
// notification is scheduled in main, so it keeps going with the tab closed. Optionally blocks the
// sites you list for the length of each focus round (main enforces it with Vertex's site blocking and
// lifts it by itself when the round ends).
import { h } from '../common/dom'
import { icons } from '../common/icons'
import type { WidgetContext, WidgetHandle } from './api'
import { clockText, dayKey } from './lib-time'
import { chime } from './lib-ui'
import './styles/time.css'

type S = { work: number; short: number; long: number; rounds: number; auto: boolean; notify: boolean; block: boolean; sites: string }
type Phase = 'work' | 'short' | 'long'
interface Data {
  phase: Phase
  endAt: number | null
  left: number | null
  /** Focus rounds finished in the current set. */
  round: number
  /** dayKey → finished focus rounds. */
  days: Record<string, number>
  /** End times already counted (so two open tabs don't count one round twice). */
  counted: number[]
}

const LABEL: Record<Phase, string> = { work: 'Focus', short: 'Short break', long: 'Long break' }
const fresh = (): Data => ({ phase: 'work', endAt: null, left: null, round: 0, days: {}, counted: [] })

export function sitesOf(text: string): string[] {
  return text
    .split(/[\s,]+/)
    .map((x) => x.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, ''))
    .filter((x) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(x))
    .slice(0, 100)
}

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wpomo')
  ctx.el.append(root)
  let d: Data = fresh()
  let ready = false
  const s = () => ctx.settings as S
  const lengthOf = (p: Phase) => (p === 'work' ? s().work : p === 'short' ? s().short : s().long) * 60_000
  const save = () => ctx.data.set(d)

  const nextPhase = (): Phase => (d.phase !== 'work' ? 'work' : d.round + 1 >= s().rounds ? 'long' : 'short')

  const notify = async () => {
    if (ctx.preview || !s().notify || !d.endAt) return
    if (!(await ctx.permission('notifications'))) return
    const msg = d.phase === 'work' ? 'Focus round done. Time for a break.' : 'Break’s over. Ready to focus?'
    void ctx.sys('notify.schedule', 'phase', d.endAt, LABEL[d.phase], msg).catch(() => {})
  }
  const block = (on: boolean) => {
    if (ctx.preview || !s().block) return
    void ctx.sys('focus.block', on ? sitesOf(s().sites) : [], on ? (d.endAt ?? 0) : 0).catch(() => {})
  }
  const cancelNotify = () => {
    if (!ctx.preview) void ctx.sys('notify.cancel', 'phase').catch(() => {})
  }

  const start = () => {
    const left = d.left ?? lengthOf(d.phase)
    d = { ...d, endAt: Date.now() + left, left: null }
    save()
    void notify()
    if (d.phase === 'work') block(true)
    draw()
  }
  const pause = () => {
    if (!d.endAt) return
    d = { ...d, left: Math.max(0, d.endAt - Date.now()), endAt: null }
    cancelNotify()
    if (d.phase === 'work') block(false)
    save()
    draw()
  }
  const skip = () => {
    cancelNotify()
    if (d.phase === 'work') block(false)
    finish(false)
  }
  const reset = () => {
    cancelNotify()
    block(false)
    d = { ...fresh(), days: d.days, counted: d.counted }
    save()
    draw()
  }

  /** A phase ended (by time, or skipped). Counts focus rounds once, moves on. */
  const finish = (byTime: boolean) => {
    const endedAt = d.endAt
    if (d.phase === 'work' && byTime && endedAt && !d.counted.includes(endedAt)) {
      const k = dayKey(new Date(endedAt))
      d.days = { ...d.days, [k]: (d.days[k] ?? 0) + 1 }
      d.counted = [endedAt, ...d.counted].slice(0, 20)
    }
    const next = nextPhase()
    if (d.phase === 'work') d.round = next === 'long' ? 0 : d.round + 1
    d = { ...d, phase: next, endAt: null, left: null }
    // Old days fall off after two weeks.
    const keep = Object.keys(d.days).sort().slice(-14)
    d.days = Object.fromEntries(keep.map((k) => [k, d.days[k]]))
    if (byTime && document.visibilityState === 'visible') chime()
    save()
    if (s().auto && byTime && Date.now() - (endedAt ?? 0) < 60_000) start()
    else draw()
  }

  let face: HTMLElement | null = null
  let ring: SVGCircleElement | null = null
  const tick = () => {
    if (!ready || !d.endAt) return
    const left = d.endAt - Date.now()
    if (left <= 0) return finish(true)
    if (face) face.textContent = clockText(left)
    if (ring) ring.style.strokeDashoffset = String(1 - left / lengthOf(d.phase))
  }

  const draw = () => {
    const running = !!d.endAt
    const total = lengthOf(d.phase)
    const left = running ? d.endAt! - Date.now() : (d.left ?? total)
    const today = d.days[dayKey()] ?? 0
    face = h('div.face.wk-num', clockText(left))
    const svg = `<svg viewBox="0 0 100 100" class="ring" aria-hidden="true"><circle cx="50" cy="50" r="45" pathLength="1" class="track"/><circle cx="50" cy="50" r="45" pathLength="1" class="prog" style="stroke-dashoffset:${(1 - left / total).toFixed(4)}"/></svg>`
    const dial = h('div.dial', { html: svg }, face, h('div.phase', LABEL[d.phase]))
    ring = dial.querySelector('circle.prog')
    const dots = h('div.rounds', { 'aria-label': `Round ${d.round + (d.phase === 'work' ? 1 : 0)} of ${s().rounds}` }, ...Array.from({ length: s().rounds }, (_, i) => h(`i${i < d.round ? '.on' : ''}`)))
    const ctl = running
      ? h('div.ctl', h('button.wk-btn.primary', { type: 'button', onclick: pause }, h('span', { html: icons.pause }), 'Pause'), h('button.wk-btn', { type: 'button', onclick: skip }, 'Skip'))
      : h(
          'div.ctl',
          h('button.wk-btn.primary', { type: 'button', onclick: start }, h('span', { html: icons.play }), d.left ? 'Resume' : d.phase === 'work' ? 'Focus' : 'Start break'),
          d.left || d.round ? h('button.wk-btn', { type: 'button', onclick: reset }, 'Reset') : d.phase !== 'work' ? h('button.wk-btn', { type: 'button', onclick: skip }, 'Skip') : null
        )
    root.className = `wpomo ${d.phase}${running ? ' running' : ''}`
    root.replaceChildren(dial, h('div.side', dots, ctl, h('div.wk-sub', `${today} focus round${today === 1 ? '' : 's'} today${running && d.phase === 'work' && s().block ? ' · sites blocked' : ''}`)))
    stopFrame?.()
    stopFrame = running ? ctx.every(1000, tick, { align: 'second', immediate: false }) : null
  }
  let stopFrame: (() => void) | null = null

  const load = async () => {
    const saved = ctx.preview ? null : await ctx.data.get<Data>()
    if (saved && typeof saved === 'object' && saved.phase) d = { ...fresh(), ...saved }
    ready = true
    // A phase that ended while the tab was closed.
    if (d.endAt && d.endAt <= Date.now()) finish(true)
    else draw()
  }
  void load()
  ctx.data.watch<Data>((v) => {
    if (v && v.phase) {
      d = v
      draw()
    }
  })
  return { update: draw, show: draw }
}
