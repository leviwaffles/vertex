// Image and photo frame: one picture, or a slideshow of a folder of photos (Vertex keeps a copy of
// them; see main/widgets/reading.ts), with fit and focus options and an optional tint in your accents.
import { h } from '../common/dom'
import { vx } from '../common/vx'
import type { WidgetContext, WidgetHandle } from './api'
import { dayKey } from './lib-time'
import './styles/blocks.css'

type S = {
  source: 'image' | 'folder'
  file: string
  folder: string
  every: '10' | '30' | '60' | '300' | 'tab' | 'day'
  shuffle: boolean
  fit: 'cover' | 'contain' | 'fill'
  focus: 'center' | 'top' | 'bottom' | 'left' | 'right'
  tint: 'none' | 'accent' | 'duotone' | 'mono'
  tintAccent: 'inherit' | 1 | 2 | 3
  caption: string
}

/** A seeded shuffle, so every open new tab steps through the same order. */
export function shuffled<T>(list: T[], seed: number): T[] {
  const out = [...list]
  let x = seed >>> 0 || 1
  for (let i = out.length - 1; i > 0; i--) {
    x = (x * 1664525 + 1013904223) >>> 0
    const j = x % (i + 1)
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/** Which photo to show: by the clock (every N seconds), by the day, or at random per new tab. */
export function photoIndex(n: number, every: S['every'], now: number, tabSeed: number): number {
  if (!n) return 0
  if (every === 'tab') return tabSeed % n
  if (every === 'day') {
    const d = new Date(now)
    return Math.floor(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 86400_000) % n
  }
  return Math.floor(now / (Number(every) * 1000)) % n
}

const SAMPLE = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 120"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8ab6d6"/><stop offset="1" stop-color="#f2c6a0"/></linearGradient></defs><rect width="160" height="120" fill="url(#g)"/><path d="M0 92 L40 60 L70 80 L110 44 L160 86 V120 H0Z" fill="#3b5a6f" opacity=".75"/><circle cx="122" cy="30" r="11" fill="#fff6e0"/></svg>')}`

export function mount(ctx: WidgetContext): WidgetHandle {
  const a = h('img.ilayer', { alt: '', decoding: 'async', draggable: 'false' }) as HTMLImageElement
  const b = h('img.ilayer', { alt: '', decoding: 'async', draggable: 'false' }) as HTMLImageElement
  const cap = h('div.icap')
  const frame = h('div.wimage', a, b, cap)
  ctx.el.append(frame)
  let photos: string[] = []
  let order: string[] = []
  let shown = ''
  let front = a
  let loadedSet = ''
  const tabSeed = Math.floor(Math.random() * 1e6)
  const s = () => ctx.settings as S

  const look = () => {
    const v = s()
    const accent = v.tintAccent === 'inherit' ? 'var(--w-accent)' : `var(--accent-${v.tintAccent})`
    frame.className = `wimage fit-${v.fit} at-${v.focus} tint-${v.tint}`
    frame.style.setProperty('--tint', accent)
    cap.textContent = v.caption
    cap.hidden = !v.caption
    for (const img of [a, b]) img.alt = v.caption || ''
  }

  /** Show a picture, cross-fading from the one before. */
  const show = (src: string) => {
    if (src === shown) return
    shown = src
    const back = front === a ? b : a
    back.onload = () => {
      back.classList.add('on')
      front.classList.remove('on')
      front = back
      ctx.state.ready()
    }
    back.onerror = () => {
      if (s().source === 'image') ctx.state.error('That picture is missing. Choose it again in this widget’s settings.')
    }
    back.src = src
  }

  const pick = (now: number) => {
    if (!order.length) return
    show(`vertex://bg/${loadedSet}/${encodeURIComponent(order[photoIndex(order.length, s().every, now, tabSeed)])}`)
  }

  let stop = () => {}
  const draw = async () => {
    look()
    stop()
    stop = () => {}
    const v = s()
    if (ctx.preview) return show(SAMPLE)
    if (v.source === 'image') {
      if (!v.file) {
        shown = ''
        a.classList.remove('on')
        b.classList.remove('on')
        return ctx.state.empty('Choose a picture in this widget’s settings')
      }
      return show(`vertex://bg/${encodeURIComponent(v.file)}`)
    }
    if (!v.folder) {
      shown = ''
      a.classList.remove('on')
      b.classList.remove('on')
      return ctx.state.empty('Choose a folder of photos in this widget’s settings')
    }
    if (loadedSet !== v.folder) {
      photos = await vx.invoke('wimage.list', v.folder).catch(() => [])
      loadedSet = v.folder
    }
    if (!photos.length) return ctx.state.empty('That folder’s photos are gone. Choose it again in this widget’s settings.')
    order = v.shuffle ? shuffled(photos, hash(v.folder + dayKey())) : photos
    pick(Date.now())
    if (v.every !== 'tab' && v.every !== 'day') stop = ctx.every(Number(v.every) * 1000, (now) => pick(now.getTime()))
    else if (v.every === 'day') stop = ctx.every(60_000, (now) => pick(now.getTime()), { align: 'minute' })
  }
  void draw()
  return { update: () => void draw() }
}

function hash(s: string): number {
  let n = 2166136261
  for (const c of s) n = Math.imul(n ^ c.charCodeAt(0), 16777619)
  return n >>> 0
}
