// Timer and stopwatch. The running state is saved (end time / start time), so closing the tab doesn't
// stop anything, and the "done" notification is scheduled in main so it arrives even then.
import { h } from '../common/dom'
import { icons } from '../common/icons'
import type { WidgetContext, WidgetHandle } from './api'
import { clockText } from './lib-time'
import { chime } from './lib-ui'
import './styles/time.css'

type S = { presets: string; notify: boolean; sound: boolean }
interface TimerState {
  total: number // ms
  endAt: number | null // running
  left: number | null // paused
  doneAt: number | null
}
interface SwState {
  startAt: number | null
  acc: number
  laps: number[]
}
interface Data {
  mode: 'timer' | 'stopwatch'
  timer: TimerState
  sw: SwState
}

const fresh = (): Data => ({ mode: 'timer', timer: { total: 5 * 60_000, endAt: null, left: null, doneAt: null }, sw: { startAt: null, acc: 0, laps: [] } })

export function presetsOf(text: string): number[] {
  return [...new Set(text.split(/[,\s]+/).map(Number).filter((n) => Number.isFinite(n) && n > 0 && n <= 24 * 60))].slice(0, 6)
}

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wtimer')
  ctx.el.append(root)
  let d: Data = fresh()
  let ready = false

  const save = () => ctx.data.set(d)
  const s = () => ctx.settings as S

  const scheduleNotice = async () => {
    if (!s().notify || ctx.preview || !d.timer.endAt) return
    if (!(await ctx.permission('notifications'))) return
    void ctx.sys('notify.schedule', 'timer', d.timer.endAt, 'Timer done', `${clockText(d.timer.total)} timer finished.`).catch(() => {})
  }
  const cancelNotice = () => {
    if (!ctx.preview) void ctx.sys('notify.cancel', 'timer').catch(() => {})
  }

  // ---- timer actions ----
  const setTotal = (ms: number) => {
    d.timer = { total: Math.max(1000, Math.min(ms, 24 * 3600_000)), endAt: null, left: null, doneAt: null }
    cancelNotice()
    save()
    draw()
  }
  const startTimer = () => {
    const left = d.timer.left ?? d.timer.total
    d.timer = { ...d.timer, endAt: Date.now() + left, left: null, doneAt: null }
    save()
    void scheduleNotice()
    draw()
  }
  const pauseTimer = () => {
    if (!d.timer.endAt) return
    d.timer = { ...d.timer, left: Math.max(0, d.timer.endAt - Date.now()), endAt: null }
    cancelNotice()
    save()
    draw()
  }
  const resetTimer = () => setTotal(d.timer.total)

  // ---- stopwatch actions ----
  const swElapsed = () => d.sw.acc + (d.sw.startAt ? Date.now() - d.sw.startAt : 0)
  const swToggle = () => {
    d.sw = d.sw.startAt ? { ...d.sw, acc: swElapsed(), startAt: null } : { ...d.sw, startAt: Date.now() }
    save()
    draw()
  }
  const swLap = () => {
    d.sw = { ...d.sw, laps: [swElapsed(), ...d.sw.laps].slice(0, 50) }
    save()
    draw()
  }
  const swReset = () => {
    d.sw = { startAt: null, acc: 0, laps: [] }
    save()
    draw()
  }

  const btn = (label: string, icon: keyof typeof icons | null, run: () => void, primary = false) => h(`button.wk-btn${primary ? '.primary' : ''}`, { type: 'button', onclick: run }, icon ? h('span', { html: icons[icon] }) : null, label)

  let face: HTMLElement | null = null
  const tick = () => {
    if (!ready) return
    if (d.mode === 'timer' && d.timer.endAt) {
      const left = d.timer.endAt - Date.now()
      if (left <= 0) {
        d.timer = { ...d.timer, endAt: null, left: null, doneAt: d.timer.endAt }
        if (s().sound && document.visibilityState === 'visible') chime()
        save()
        draw()
        return
      }
      if (face) face.textContent = clockText(left)
    } else if (d.mode === 'stopwatch' && d.sw.startAt && face) face.textContent = clockText(swElapsed(), true)
  }

  // Only tick while something runs.
  let stopFrame: (() => void) | null = null
  const ticking = () => {
    const on = (d.mode === 'timer' && !!d.timer.endAt) || (d.mode === 'stopwatch' && !!d.sw.startAt)
    if (on && !stopFrame) stopFrame = ctx.frame(() => tick())
    if (!on && stopFrame) {
      stopFrame()
      stopFrame = null
    }
  }

  const draw = () => {
    ticking()
    const seg = h(
      'div.wk-seg',
      { role: 'tablist' },
      ...(['timer', 'stopwatch'] as const).map((m) =>
        h(`button${d.mode === m ? '.on' : ''}`, { type: 'button', role: 'tab', 'aria-selected': String(d.mode === m), onclick: () => ((d.mode = m), save(), draw()) }, m === 'timer' ? 'Timer' : 'Stopwatch')
      )
    )
    if (d.mode === 'timer') {
      const t = d.timer
      const running = !!t.endAt
      const done = !!t.doneAt && !running
      const left = running ? t.endAt! - Date.now() : (t.left ?? t.total)
      face = h(`div.face.wk-big${done ? '.done' : ''}`, { role: 'timer', 'aria-live': 'off' }, done ? 'Done' : clockText(left))
      const presets = presetsOf(s().presets)
      const controls = running
        ? h('div.ctl', btn('Pause', 'pause', pauseTimer, true), btn('Reset', null, resetTimer))
        : done
          ? h('div.ctl', btn('Again', 'reload', () => ((d.timer.doneAt = null), startTimer()), true), btn('OK', null, resetTimer))
          : h(
              'div.ctl',
              btn(t.left ? 'Resume' : 'Start', 'play', startTimer, true),
              h('button.wk-icon', { type: 'button', 'aria-label': 'One minute less', title: '−1 min', onclick: () => setTotal((t.left ?? t.total) - 60_000) }, '−'),
              h('button.wk-icon', { type: 'button', 'aria-label': 'One minute more', title: '+1 min', onclick: () => setTotal((t.left ?? t.total) + 60_000) }, '+'),
              t.left ? btn('Reset', null, resetTimer) : null
            )
      const pre = !running && presets.length ? h('div.presets', ...presets.map((m) => h(`button.chip${t.total === m * 60_000 && !t.left ? '.on' : ''}`, { type: 'button', onclick: () => setTotal(m * 60_000) }, `${m} min`))) : null
      root.className = `wtimer timer${running ? ' running' : ''}${done ? ' done' : ''}`
      root.replaceChildren(seg, face, controls, pre ?? '')
      return
    }
    const sw = d.sw
    const running = !!sw.startAt
    face = h('div.face.wk-big', { role: 'timer' }, clockText(swElapsed(), true))
    const laps = sw.laps.length
      ? h(
          'div.laps.wk-list',
          ...sw.laps.map((at, i) => {
            const prev = sw.laps[i + 1] ?? 0
            return h('div.wk-row', h('span.s', `Lap ${sw.laps.length - i}`), h('span.t.wk-num', clockText(at - prev, true)), h('span.s.wk-num', clockText(at, true)))
          })
        )
      : null
    root.className = `wtimer stopwatch${running ? ' running' : ''}`
    root.replaceChildren(
      seg,
      face,
      h('div.ctl', btn(running ? 'Stop' : swElapsed() ? 'Resume' : 'Start', running ? 'pause' : 'play', swToggle, true), running ? btn('Lap', 'flag', swLap) : swElapsed() ? btn('Reset', null, swReset) : null),
      laps ?? ''
    )
  }

  const load = async () => {
    const saved = await ctx.data.get<Data>()
    if (saved && typeof saved === 'object' && saved.timer && saved.sw) d = { ...fresh(), ...saved }
    ready = true
    draw()
  }
  void load()
  ctx.data.watch<Data>((v) => {
    if (v && v.timer && v.sw) {
      d = v
      draw()
    }
  })
  return {
    update: draw,
    show: draw
  }
}
