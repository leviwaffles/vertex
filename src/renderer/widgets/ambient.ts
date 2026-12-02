// Ambient sound: rain, wind and white / pink / brown noise, all generated live with Web Audio (no
// sound files). Each has its own level; one Play button; an optional fade-out timer. Levels are saved.
import { h, syncRange } from '../common/dom'
import { icons } from '../common/icons'
import type { WidgetContext, WidgetHandle } from './api'
import './styles/tools.css'

type S = { timer: '0' | '15' | '30' | '60' }
type Kind = 'rain' | 'wind' | 'white' | 'pink' | 'brown'
type Data = { levels: Record<Kind, number> }

const KINDS: { id: Kind; label: string }[] = [
  { id: 'rain', label: 'Rain' },
  { id: 'wind', label: 'Wind' },
  { id: 'white', label: 'White noise' },
  { id: 'pink', label: 'Pink noise' },
  { id: 'brown', label: 'Brown noise' }
]

/** Fill a buffer with noise of a color (white, pink via Paul Kellet's filter, brown by integration). */
export function noise(out: Float32Array, color: 'white' | 'pink' | 'brown', rnd = Math.random): Float32Array {
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0
  for (let i = 0; i < out.length; i++) {
    const w = rnd() * 2 - 1
    if (color === 'white') out[i] = w * 0.5
    else if (color === 'pink') {
      b0 = 0.99886 * b0 + w * 0.0555179
      b1 = 0.99332 * b1 + w * 0.0750759
      b2 = 0.969 * b2 + w * 0.153852
      b3 = 0.8665 * b3 + w * 0.3104856
      b4 = 0.55 * b4 + w * 0.5329522
      b5 = -0.7616 * b5 - w * 0.016898
      out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11
      b6 = w * 0.115926
    } else {
      last = (last + 0.02 * w) / 1.02
      out[i] = Math.max(-1, Math.min(1, last * 3.5)) // the walk can stray a little past full scale
    }
  }
  return out
}

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wamb')
  ctx.el.append(root)
  let audio: AudioContext | null = null
  let master: GainNode | null = null
  const gains = new Map<Kind, GainNode>()
  const stops: (() => void)[] = []
  let playing = false
  let fadeTimer: ReturnType<typeof setTimeout> | null = null
  let d: Data = { levels: { rain: 0.6, wind: 0.3, white: 0, pink: 0, brown: 0 } }
  const s = () => ctx.settings as S

  const loop = (color: 'white' | 'pink' | 'brown') => {
    const a = audio!
    const b = a.createBuffer(1, a.sampleRate * 4, a.sampleRate)
    noise(b.getChannelData(0), color)
    const src = a.createBufferSource()
    src.buffer = b
    src.loop = true
    src.start()
    stops.push(() => src.stop())
    return src
  }

  const build = () => {
    const a = audio!
    master = a.createGain()
    master.gain.value = 0
    master.connect(a.destination)
    for (const k of KINDS) {
      const g = a.createGain()
      g.gain.value = d.levels[k.id] ** 2
      g.connect(master)
      gains.set(k.id, g)
    }
    loop('white').connect(gains.get('white')!)
    loop('pink').connect(gains.get('pink')!)
    loop('brown').connect(gains.get('brown')!)
    // Rain: band-passed pink noise for the hiss, plus a slow random flutter in level.
    const hiss = a.createBiquadFilter()
    hiss.type = 'bandpass'
    hiss.frequency.value = 2800
    hiss.Q.value = 0.6
    const rainLevel = a.createGain()
    rainLevel.gain.value = 0.9
    loop('pink').connect(hiss).connect(rainLevel).connect(gains.get('rain')!)
    const flutter = a.createOscillator()
    const flutterAmt = a.createGain()
    flutter.frequency.value = 0.31
    flutterAmt.gain.value = 0.15
    flutter.connect(flutterAmt).connect(rainLevel.gain)
    flutter.start()
    stops.push(() => flutter.stop())
    // Drops: short bursts of white noise through a high band, at random times.
    const drops = a.createBiquadFilter()
    drops.type = 'highpass'
    drops.frequency.value = 4000
    drops.connect(gains.get('rain')!)
    const dropBuf = a.createBuffer(1, Math.floor(a.sampleRate * 0.012), a.sampleRate)
    const dd = dropBuf.getChannelData(0)
    for (let i = 0; i < dd.length; i++) dd[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / dd.length, 3)
    const dropTimer = setInterval(() => {
      if (!audio || audio.state !== 'running') return
      const t0 = audio.currentTime
      for (let i = 0; i < 14; i++) {
        const src = audio.createBufferSource()
        src.buffer = dropBuf
        const g = audio.createGain()
        g.gain.value = 0.15 + Math.random() * 0.35
        src.connect(g).connect(drops)
        src.start(t0 + Math.random() * 0.25)
      }
    }, 250)
    stops.push(() => clearInterval(dropTimer))
    // Wind: brown noise through a moving band, swelling slowly.
    const band = a.createBiquadFilter()
    band.type = 'bandpass'
    band.frequency.value = 500
    band.Q.value = 1.2
    const windLevel = a.createGain()
    windLevel.gain.value = 0.9
    loop('brown').connect(band).connect(windLevel).connect(gains.get('wind')!)
    const sweep = a.createOscillator()
    const sweepAmt = a.createGain()
    sweep.frequency.value = 0.07
    sweepAmt.gain.value = 300
    sweep.connect(sweepAmt).connect(band.frequency)
    const swell = a.createOscillator()
    const swellAmt = a.createGain()
    swell.frequency.value = 0.045
    swellAmt.gain.value = 0.45
    swell.connect(swellAmt).connect(windLevel.gain)
    sweep.start()
    swell.start()
    stops.push(() => sweep.stop(), () => swell.stop())
  }

  const play = async () => {
    if (!audio) {
      audio = new AudioContext()
      build()
    }
    await audio.resume()
    master!.gain.setTargetAtTime(1, audio.currentTime, 0.4)
    playing = true
    const min = Number(s().timer)
    if (fadeTimer) clearTimeout(fadeTimer)
    if (min) fadeTimer = setTimeout(() => pause(8), min * 60_000)
    draw()
  }
  const pause = (fade = 0.3) => {
    if (!audio || !master) return
    master.gain.setTargetAtTime(0, audio.currentTime, fade / 3)
    playing = false
    if (fadeTimer) clearTimeout(fadeTimer)
    fadeTimer = null
    setTimeout(() => !playing && void audio?.suspend(), fade * 1000 + 300)
    draw()
  }

  const draw = () => {
    root.replaceChildren(
      h('button.wk-btn.primary.aplay', { type: 'button', onclick: () => (playing ? pause() : void play()) }, h('span', { html: playing ? icons.pause : icons.play }), playing ? 'Pause' : 'Play'),
      h(
        'div.amix',
        ...KINDS.map((k) => {
          const r = h('input', { type: 'range', min: '0', max: '1', step: '0.01', value: String(d.levels[k.id]), 'aria-label': `${k.label} level` }) as HTMLInputElement
          syncRange(r)
          r.addEventListener('input', () => {
            syncRange(r)
            d.levels[k.id] = Number(r.value)
            const g = gains.get(k.id)
            if (g && audio) g.gain.setTargetAtTime(d.levels[k.id] ** 2, audio.currentTime, 0.05)
            if (!ctx.preview) ctx.data.set(d)
          })
          return h('label.arow', h('span', k.label), r)
        })
      )
    )
  }
  draw()
  if (!ctx.preview)
    void ctx.data.get<Data>().then((v) => {
      if (v?.levels) {
        d = { levels: { ...d.levels, ...v.levels } }
        draw()
      }
    })
  return {
    update: draw,
    unmount: () => {
      if (fadeTimer) clearTimeout(fadeTimer)
      for (const s2 of stops) s2()
      void audio?.close()
    }
  }
}
