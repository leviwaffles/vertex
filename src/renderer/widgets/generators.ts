// Generators: passwords (or passphrases), UUIDs, QR codes, dice, a coin and random numbers. All made
// on this computer with the browser's cryptographic random source; nothing is saved or sent anywhere.
import { h } from '../common/dom'
import { icons } from '../common/icons'
import type { WidgetContext, WidgetHandle } from './api'
import { copyText } from './lib-form'
import { WORDS } from './lib-words'
import './styles/tools.css'

type S = { length: number; symbols: boolean; words: boolean }
type Tab = 'password' | 'uuid' | 'qr' | 'dice' | 'coin' | 'number'

/** An unbiased random integer in [0, n). */
export function randInt(n: number, rnd: (a: Uint32Array<ArrayBuffer>) => unknown = (a) => crypto.getRandomValues(a)): number {
  if (n <= 1) return 0
  const limit = Math.floor(0x100000000 / n) * n
  const buf = new Uint32Array(1)
  for (;;) {
    rnd(buf)
    if (buf[0] < limit) return buf[0] % n
  }
}

const LOWER = 'abcdefghijkmnopqrstuvwxyz'
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const DIGITS = '23456789'
const SYMBOLS = '!#$%&*+-=?@^_~'

/** A password with at least one of each enabled kind of character (look-alikes like l/1/O/0 left out). */
export function password(length: number, symbols: boolean, ri = randInt): string {
  const sets = [LOWER, UPPER, DIGITS, ...(symbols ? [SYMBOLS] : [])]
  const all = sets.join('')
  const chars = sets.map((set) => set[ri(set.length)])
  while (chars.length < length) chars.push(all[ri(all.length)])
  for (let i = chars.length - 1; i > 0; i--) {
    const j = ri(i + 1)
    ;[chars[i], chars[j]] = [chars[j], chars[i]]
  }
  return chars.join('')
}

/** Words-and-number passphrase; returns it with its strength in bits. */
export function passphrase(count: number, ri = randInt): { text: string; bits: number } {
  const pool = [...new Set(WORDS.map((w) => w.word.normalize('NFD').replace(/[^a-z]/gi, '').toLowerCase()).filter((w) => w.length >= 4 && w.length <= 9))]
  const words = Array.from({ length: count }, () => pool[ri(pool.length)])
  const n = ri(100)
  return { text: `${words.join('-')}-${n}`, bits: Math.round(count * Math.log2(pool.length) + Math.log2(100)) }
}

export function passwordBits(length: number, symbols: boolean): number {
  return Math.round(length * Math.log2(LOWER.length + UPPER.length + DIGITS.length + (symbols ? SYMBOLS.length : 0)))
}

type QR = typeof import('qrcode')
let qrLib: Promise<QR> | null = null

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wgen')
  ctx.el.append(root)
  let tab: Tab = 'password'
  let value = ''
  let note = ''
  let qrText = 'https://example.com'
  let dice = { n: 2, sides: 6 }
  let range = { min: 1, max: 100 }
  let copied = false
  const s = () => ctx.settings as S

  const make = () => {
    copied = false
    if (tab === 'password') {
      if (s().words) {
        const p = passphrase(Math.max(4, Math.round(s().length / 4)))
        value = p.text
        note = `About ${p.bits} bits`
      } else {
        value = password(s().length, s().symbols)
        note = `About ${passwordBits(s().length, s().symbols)} bits`
      }
    } else if (tab === 'uuid') {
      value = crypto.randomUUID()
      note = 'Version 4 (random)'
    } else if (tab === 'dice') {
      const rolls = Array.from({ length: dice.n }, () => randInt(dice.sides) + 1)
      value = rolls.join('  ')
      note = rolls.length > 1 ? `Total ${rolls.reduce((a, b) => a + b, 0)}` : `d${dice.sides}`
    } else if (tab === 'coin') {
      value = randInt(2) ? 'Heads' : 'Tails'
      note = ''
    } else if (tab === 'number') {
      const lo = Math.min(range.min, range.max)
      const hi = Math.max(range.min, range.max)
      value = String(lo + randInt(hi - lo + 1))
      note = `Between ${lo} and ${hi}`
    }
    draw()
  }

  const qrBox = h('div.qrbox')
  const drawQr = async () => {
    qrLib ??= import('qrcode')
    const q = await qrLib
    if (!qrText.trim()) return qrBox.replaceChildren(h('span.wk-sub', 'Type something to encode'))
    try {
      // Always dark on white with a quiet zone, so phones can read it in dark mode too.
      const svg = await q.toString(qrText.slice(0, 1200), { type: 'svg', margin: 2, errorCorrectionLevel: 'M', color: { dark: '#111111', light: '#ffffff' } })
      qrBox.innerHTML = svg
    } catch {
      qrBox.replaceChildren(h('span.wk-sub', 'Too long for a QR code'))
    }
  }

  const draw = () => {
    const tabs: [Tab, string][] = [['password', 'Password'], ['uuid', 'UUID'], ['qr', 'QR'], ['dice', 'Dice'], ['coin', 'Coin'], ['number', 'Number']]
    const seg = h('div.wk-seg.gtabs', { role: 'tablist' }, ...tabs.map(([id, label]) => h(`button${id === tab ? '.on' : ''}`, { type: 'button', role: 'tab', 'aria-selected': String(id === tab), onclick: () => ((tab = id), id === 'qr' ? draw() : make()) }, label)))
    let body: HTMLElement
    if (tab === 'qr') {
      const input = h('textarea.wk-input.qrin', { rows: '2', maxlength: '1200', 'aria-label': 'Text or address for the QR code' }) as HTMLTextAreaElement
      input.value = qrText
      input.addEventListener('input', () => {
        qrText = input.value
        void drawQr()
      })
      body = h('div.gqr', input, qrBox)
      void drawQr()
    } else {
      const extra =
        tab === 'dice'
          ? h('div.gopts', numIn('Dice', dice.n, 1, 10, (v) => (dice = { ...dice, n: v })), sel('Sides', dice.sides, [4, 6, 8, 10, 12, 20, 100], (v) => (dice = { ...dice, sides: v })))
          : tab === 'number'
            ? h('div.gopts', numIn('From', range.min, -1e9, 1e9, (v) => (range = { ...range, min: v })), numIn('To', range.max, -1e9, 1e9, (v) => (range = { ...range, max: v })))
            : null
      body = h(
        'div.gout',
        extra,
        h(`div.gval${tab === 'password' || tab === 'uuid' ? '.mono' : ''}${tab === 'dice' || tab === 'coin' || tab === 'number' ? '.big' : ''}`, { 'aria-live': 'polite' }, value),
        h(
          'div.grow2',
          h('span.wk-sub', note),
          h('span.grow'),
          tab === 'password' || tab === 'uuid' ? h('button.wk-btn', { type: 'button', onclick: async () => ((copied = await copyText(value)), draw()) }, copied ? 'Copied' : 'Copy') : null,
          h('button.wk-btn.primary', { type: 'button', onclick: make }, h('span', { html: icons.shuffle }), tab === 'dice' ? 'Roll' : tab === 'coin' ? 'Flip' : 'New')
        )
      )
    }
    root.replaceChildren(seg, body)
  }
  const numIn = (label: string, v: number, min: number, max: number, set: (v: number) => void) => {
    const el = h('input.wk-input', { type: 'number', value: String(v), min: String(min), max: String(max), 'aria-label': label }) as HTMLInputElement
    el.addEventListener('change', () => set(Math.min(max, Math.max(min, Math.round(Number(el.value) || 0)))))
    return h('label.gl', h('span.wk-sub', label), el)
  }
  const sel = (label: string, v: number, opts: number[], set: (v: number) => void) => {
    const el = h('select.wk-input', { 'aria-label': label }, ...opts.map((o) => h('option', { value: String(o) }, `d${o}`))) as HTMLSelectElement
    el.value = String(v)
    el.addEventListener('change', () => set(Number(el.value)))
    return h('label.gl', h('span.wk-sub', label), el)
  }
  make()
  return { update: make }
}
