// Text and heading: your own words, with fill-ins for your name, a time-of-day greeting, the date,
// the weekday and the time. Long text can shrink to fit its box.
import { h } from '../common/dom'
import type { WidgetContext, WidgetHandle } from './api'
import { CH_GLOBALS } from './channels'
import { hm } from './lib-time'
import './styles/blocks.css'

type S = { text: string; kind: 'display' | 'heading' | 'body' | 'caption'; weight: 'auto' | 'light' | 'regular' | 'bold'; color: 'text' | 'muted' | 'accent'; fit: boolean }

export function partOfDay(hour: number): string {
  return hour < 5 ? 'Good night' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
}

/** Replace {name}, {greeting}, {date}, {weekday} and {time}. Unknown {words} stay as typed. */
export function fillIn(text: string, v: { name: string; now: Date; hour24: boolean }): string {
  const t = hm(v.now.getHours(), v.now.getMinutes(), v.hour24)
  const map: Record<string, string> = {
    name: v.name,
    greeting: partOfDay(v.now.getHours()),
    date: v.now.toLocaleDateString(undefined, { month: 'long', day: 'numeric' }),
    weekday: v.now.toLocaleDateString(undefined, { weekday: 'long' }),
    time: t.ampm ? `${t.text} ${t.ampm}` : t.text
  }
  return text
    .replace(/\{(\w+)\}/g, (m, k: string) => (k.toLowerCase() in map ? map[k.toLowerCase()] : m))
    // "Good morning, " with no name: drop the dangling comma.
    .replace(/,\s*([!.?]?)\s*$/gm, '$1')
    .trim()
}

export function mount(ctx: WidgetContext): WidgetHandle {
  const el = h('div.wtext')
  ctx.el.append(el)
  let scale = 1
  const s = () => ctx.settings as S

  const fit = () => {
    el.style.setProperty('--fit', '1')
    scale = 1
    if (!s().fit) return
    const box = ctx.el
    for (let i = 0; i < 10 && (el.scrollHeight > box.clientHeight + 1 || el.scrollWidth > box.clientWidth + 1) && scale > 0.3; i++) {
      scale *= 0.85
      el.style.setProperty('--fit', scale.toFixed(3))
    }
  }

  const draw = (now = new Date()) => {
    const v = s()
    el.className = `wtext k-${v.kind} w-${v.weight} c-${v.color}`
    const next = fillIn(v.text, { name: ctx.globals().name, now, hour24: ctx.globals().hour24 })
    if (el.textContent !== next) el.textContent = next
    fit()
  }
  // Minute-aligned so {time} and {greeting} stay right; nothing to do when the text has no fill-ins.
  ctx.every(60_000, (now) => /\{(time|greeting|date|weekday)\}/i.test(s().text) && draw(now), { align: 'minute' })
  ctx.bus.on(CH_GLOBALS, () => draw())
  draw()
  return { update: () => draw(), resize: () => fit() }
}
