// Tuner: listens through the microphone (after Vertex's own permission prompt, and only while you have
// it switched on), shows the nearest note with a needle for cents sharp or flat, and can play a
// reference tone. The microphone is released as soon as you stop, hide the tab or remove the widget.
import { h } from '../common/dom'
import { icons } from '../common/icons'
import type { WidgetContext, WidgetHandle } from './api'
import { detectPitch, midiToHz, noteOf } from './lib-pitch'
import './styles/tools.css'

type S = { a4: number; names: 'sharps' | 'flats' }

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wtuner')
  ctx.el.append(root)
  let audio: AudioContext | null = null
  let stream: MediaStream | null = null
  let analyser: AnalyserNode | null = null
  let buf: Float32Array<ArrayBuffer> | null = null
  let listening = false
  let tone: { osc: OscillatorNode; gain: GainNode } | null = null
  let toneMidi = 69
  let smooth: number | null = null
  let lastHeard = 0
  const s = () => ctx.settings as S
  const noteEl = h('div.tnote', '–')
  const hzEl = h('div.wk-sub.thz', ' ')
  const needle = h('i.tneedle')
  const dial = h('div.tdial', h('span.tmark.l', '−50'), h('span.tmark.c', '0'), h('span.tmark.r', '+50'), needle)
  const status = h('div.wk-sub.tstat', { 'aria-live': 'polite' })
  const controls = h('div.trow')

  const show = (hz: number | null) => {
    if (hz === null) {
      if (performance.now() - lastHeard > 1200) {
        noteEl.textContent = '–'
        hzEl.textContent = listening ? 'Play a note' : ' '
        needle.style.setProperty('--c', '0')
        root.classList.remove('intune')
        smooth = null
      }
      return
    }
    lastHeard = performance.now()
    smooth = smooth === null || Math.abs(smooth - hz) / hz > 0.03 ? hz : smooth * 0.7 + hz * 0.3
    const n = noteOf(smooth, s().a4, s().names)
    noteEl.replaceChildren(n.name, h('sub', String(n.octave)))
    hzEl.textContent = `${smooth.toFixed(1)} Hz · ${n.cents > 0 ? '+' : ''}${n.cents} cents`
    needle.style.setProperty('--c', String(Math.max(-50, Math.min(50, n.cents))))
    root.classList.toggle('intune', Math.abs(n.cents) <= 5)
  }

  ctx.frame(() => {
    if (!listening || !analyser || !buf || !audio) return
    analyser.getFloatTimeDomainData(buf)
    show(detectPitch(buf, audio.sampleRate))
  })

  const stopListening = () => {
    listening = false
    stream?.getTracks().forEach((t) => t.stop())
    stream = null
    analyser = null
    show(null)
    drawControls()
  }

  const listen = async () => {
    if (ctx.preview) return
    if (!(await ctx.permission('microphone'))) {
      status.textContent = 'The Tuner needs the microphone. Allow it when Vertex asks.'
      return
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } })
    } catch {
      status.textContent = 'Couldn’t open the microphone (is one connected?)'
      return
    }
    audio ??= new AudioContext()
    await audio.resume()
    analyser = audio.createAnalyser()
    analyser.fftSize = 4096
    buf = new Float32Array(analyser.fftSize)
    audio.createMediaStreamSource(stream).connect(analyser)
    listening = true
    status.textContent = ''
    drawControls()
  }

  const playTone = async () => {
    if (tone) {
      tone.gain.gain.setTargetAtTime(0, audio!.currentTime, 0.05)
      tone.osc.stop(audio!.currentTime + 0.3)
      tone = null
      return drawControls()
    }
    audio ??= new AudioContext()
    await audio.resume()
    const osc = audio.createOscillator()
    const gain = audio.createGain()
    osc.type = 'sine'
    osc.frequency.value = midiToHz(toneMidi, s().a4)
    gain.gain.value = 0
    gain.gain.setTargetAtTime(0.15, audio.currentTime, 0.05)
    osc.connect(gain).connect(audio.destination)
    osc.start()
    tone = { osc, gain }
    drawControls()
  }

  const drawControls = () => {
    const n = noteOf(midiToHz(toneMidi, s().a4), s().a4, s().names)
    controls.replaceChildren(
      h('button.wk-btn.primary', { type: 'button', onclick: () => (listening ? stopListening() : void listen()) }, h('span', { html: listening ? icons.pause : icons.volume }), listening ? 'Stop listening' : 'Listen'),
      h('span.grow'),
      h('button.wk-icon', { type: 'button', title: 'Lower reference note', 'aria-label': 'Lower reference note', onclick: () => ((toneMidi = Math.max(28, toneMidi - 1)), tone && (tone.osc.frequency.value = midiToHz(toneMidi, s().a4)), drawControls()) }, '−'),
      h(`button.wk-btn${tone ? '.on' : ''}`, { type: 'button', 'aria-pressed': String(!!tone), title: 'Play a reference tone', onclick: () => void playTone() }, `${n.name}${n.octave} tone`),
      h('button.wk-icon', { type: 'button', title: 'Higher reference note', 'aria-label': 'Higher reference note', onclick: () => ((toneMidi = Math.min(96, toneMidi + 1)), tone && (tone.osc.frequency.value = midiToHz(toneMidi, s().a4)), drawControls()) }, '+')
    )
  }

  root.append(h('div.tread', noteEl, hzEl), dial, controls, status)
  drawControls()
  if (ctx.preview) {
    noteEl.replaceChildren('A', h('sub', '4'))
    hzEl.textContent = '441.2 Hz · +5 cents'
    needle.style.setProperty('--c', '5')
    root.classList.add('intune')
  }
  return {
    update: () => {
      drawControls()
      if (tone) tone.osc.frequency.value = midiToHz(toneMidi, s().a4)
    },
    hide: () => listening && stopListening(),
    unmount: () => {
      stopListening()
      tone?.osc.stop()
      void audio?.close()
    }
  }
}
