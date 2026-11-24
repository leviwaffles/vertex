// Metronome: clicks scheduled ahead on the Web Audio clock (sample-accurate; a timer only tops up the
// queue), an accented first beat, tap tempo, and beat lights drawn from the scheduled times. It keeps
// time while the tab is in the background by scheduling further ahead, so it uses its own interval
// timer (stopped when the widget goes away) instead of the board scheduler, which pauses hidden widgets.
import { h, syncRange } from '../common/dom'
import { icons } from '../common/icons'
import type { WidgetContext, WidgetHandle } from './api'
import './styles/tools.css'

type S = { bpm: number; beats: number; unit: '4' | '8' | '2'; accent: boolean; sound: 'click' | 'wood' | 'beep'; volume: number }

/** Tempo from tap times (ms): the average of the recent gaps, ignoring a long pause. */
export function tapTempo(taps: number[]): number | null {
  const recent: number[] = []
  for (let i = taps.length - 1; i > 0 && recent.length < 6; i--) {
    const gap = taps[i] - taps[i - 1]
    if (gap > 2000) break
    recent.push(gap)
  }
  if (!recent.length) return null
  const avg = recent.reduce((a, b) => a + b, 0) / recent.length
  return Math.min(260, Math.max(30, Math.round(60000 / avg)))
}

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wmetro')
  ctx.el.append(root)
  let audio: AudioContext | null = null
  let running = false
  let nextTime = 0
  let beat = 0
  let timer: ReturnType<typeof setInterval> | null = null
  const queue: { time: number; beat: number }[] = []
  let shownBeat = -1
  let bpm = (ctx.settings as S).bpm
  const taps: number[] = []
  const s = () => ctx.settings as S

  const voice = (t: number, accent: boolean) => {
    const a = audio!
    const g = a.createGain()
    const vol = (s().volume / 100) * (accent ? 1 : 0.6)
    g.connect(a.destination)
    if (s().sound === 'click') {
      const len = Math.floor(a.sampleRate * 0.02)
      const b = a.createBuffer(1, len, a.sampleRate)
      const d = b.getChannelData(0)
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 4)
      const src = a.createBufferSource()
      src.buffer = b
      const f = a.createBiquadFilter()
      f.type = 'highpass'
      f.frequency.value = accent ? 2500 : 1600
      src.connect(f).connect(g)
      g.gain.setValueAtTime(vol, t)
      src.start(t)
      return
    }
    const o = a.createOscillator()
    o.type = s().sound === 'beep' ? 'square' : 'triangle'
    o.frequency.value = s().sound === 'beep' ? (accent ? 1760 : 880) : accent ? 1200 : 850
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(vol * (s().sound === 'beep' ? 0.25 : 0.8), t + 0.002)
    g.gain.exponentialRampToValueAtTime(0.0001, t + (s().sound === 'beep' ? 0.08 : 0.05))
    o.connect(g)
    o.start(t)
    o.stop(t + 0.1)
  }

  const secondsPerBeat = () => (60 / bpm) * (4 / Number(s().unit))
  const schedule = () => {
    if (!audio || !running) return
    // Look further ahead while hidden (background timers can be slowed to once a second).
    const ahead = document.hidden ? 1.6 : 0.15
    while (nextTime < audio.currentTime + ahead) {
      voice(nextTime, beat === 0 && s().accent)
      queue.push({ time: nextTime, beat })
      nextTime += secondsPerBeat()
      beat = (beat + 1) % s().beats
    }
  }

  const start = async () => {
    audio ??= new AudioContext({ latencyHint: 'interactive' })
    await audio.resume()
    running = true
    beat = 0
    queue.length = 0
    nextTime = audio.currentTime + 0.06
    schedule()
    timer = setInterval(schedule, 25)
    draw()
  }
  const stop = () => {
    running = false
    if (timer) clearInterval(timer)
    timer = null
    queue.length = 0
    shownBeat = -1
    draw()
  }

  const lights = h('div.mlights')
  ctx.frame(() => {
    if (!audio || !running) return
    while (queue.length && queue[0].time <= audio.currentTime) shownBeat = queue.shift()!.beat
    lights.querySelectorAll('i').forEach((el, i) => el.classList.toggle('on', i === shownBeat))
  })

  const setBpm = (v: number) => {
    bpm = Math.min(260, Math.max(30, Math.round(v)))
    draw()
  }

  const draw = () => {
    const slider = h('input.mslider', { type: 'range', min: '30', max: '260', value: String(bpm), 'aria-label': 'Tempo' }) as HTMLInputElement
    syncRange(slider)
    slider.addEventListener('input', () => {
      syncRange(slider)
      bpm = Number(slider.value)
      bpmEl.textContent = String(bpm)
    })
    const bpmEl = h('span.mbpm.wk-num', String(bpm))
    lights.replaceChildren(...Array.from({ length: s().beats }, (_, i) => h(`i${i === 0 && s().accent ? '.acc' : ''}`)))
    root.replaceChildren(
      h('div.mtop', h('button.wk-icon', { type: 'button', 'aria-label': 'Slower', title: 'Slower', onclick: () => setBpm(bpm - 1) }, '−'), h('div.mread', bpmEl, h('span.wk-sub', ` bpm · ${s().beats}/${s().unit}`)), h('button.wk-icon', { type: 'button', 'aria-label': 'Faster', title: 'Faster', onclick: () => setBpm(bpm + 1) }, '+')),
      slider,
      lights,
      h(
        'div.mrow',
        h('button.wk-btn.primary', { type: 'button', onclick: () => (running ? stop() : void start()) }, h('span', { html: running ? icons.pause : icons.play }), running ? 'Stop' : 'Start'),
        h(
          'button.wk-btn',
          {
            type: 'button',
            onclick: () => {
              taps.push(performance.now())
              if (taps.length > 8) taps.shift()
              const t = tapTempo(taps)
              if (t) setBpm(t)
            }
          },
          'Tap'
        )
      )
    )
  }
  draw()
  return {
    update: () => {
      bpm = s().bpm
      draw()
    },
    unmount: () => {
      stop()
      void audio?.close()
    }
  }
}
