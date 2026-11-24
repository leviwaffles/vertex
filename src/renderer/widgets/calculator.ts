// Calculator: type an expression (or click the keys), Enter for the answer. Keeps the last 30
// calculations; click one to reuse it. Scientific keys add powers, roots, logs and trigonometry.
import { h } from '../common/dom'
import type { WidgetContext, WidgetHandle } from './api'
import { evaluate, formatResult, type Angle } from './lib-calc'
import './styles/tools.css'

type S = { scientific: boolean; angle: Angle }
type Data = { history: { q: string; a: string }[] }

const BASIC = ['C', '(', ')', '÷', '7', '8', '9', '×', '4', '5', '6', '−', '1', '2', '3', '+', '0', '.', '⌫', '=']
const SCI = ['sin', 'cos', 'tan', '^', '√', 'ln', 'log', '!', 'π', 'e', '%', 'ans']

export function mount(ctx: WidgetContext): WidgetHandle {
  const input = h('input.cin', { 'aria-label': 'Calculation', spellcheck: 'false', autocomplete: 'off', placeholder: '0' }) as HTMLInputElement
  const preview = h('div.cprev.wk-sub', { 'aria-live': 'polite' })
  const hist = h('div.chist')
  const keys = h('div.ckeys')
  const root = h('div.wcalc', hist, h('div.cdisp', input, preview), keys)
  ctx.el.append(root)
  let d: Data = { history: [] }
  let ans = 0
  const s = () => ctx.settings as S

  const live = () => {
    try {
      const v = evaluate(input.value.replace(/ans/gi, `(${ans})`), s().angle)
      preview.textContent = input.value.trim() && formatResult(v) !== input.value.trim() ? `= ${formatResult(v)}` : ''
    } catch {
      preview.textContent = ''
    }
  }
  const equals = () => {
    const q = input.value.trim()
    if (!q) return
    try {
      const v = evaluate(q.replace(/ans/gi, `(${ans})`), s().angle)
      const a = formatResult(v)
      ans = v
      d = { history: [...d.history, { q, a }].slice(-30) }
      if (!ctx.private) ctx.data.set(d)
      input.value = a
      preview.textContent = ''
      drawHist()
    } catch (e) {
      preview.textContent = e instanceof Error ? e.message : 'Error'
      preview.classList.add('err')
      setTimeout(() => preview.classList.remove('err'), 1200)
    }
  }
  const insert = (t: string) => {
    const a = input.selectionStart ?? input.value.length
    const b = input.selectionEnd ?? a
    input.value = input.value.slice(0, a) + t + input.value.slice(b)
    input.setSelectionRange(a + t.length, a + t.length)
    live()
  }
  const press = (k: string) => {
    if (k === '=') return equals()
    if (k === 'C') {
      input.value = ''
      preview.textContent = ''
      return
    }
    if (k === '⌫') {
      input.value = input.value.slice(0, -1)
      return live()
    }
    const map: Record<string, string> = { sin: 'sin(', cos: 'cos(', tan: 'tan(', ln: 'ln(', log: 'log(', '√': 'sqrt(', 'π': 'π', ans: 'ans' }
    insert(map[k] ?? k)
  }

  const drawHist = () => {
    hist.replaceChildren(...d.history.slice(-8).map((x) => h('button.ch', { type: 'button', title: 'Use this result', onclick: () => ((input.value = x.a), live(), input.focus()) }, h('span.wk-sub', `${x.q} =`), h('span', x.a))))
    hist.scrollTop = hist.scrollHeight
  }
  const drawKeys = () => {
    const sci = s().scientific
    root.classList.toggle('sci', sci)
    keys.replaceChildren(
      ...(sci ? SCI : []).map((k) => h('button.ck.fn', { type: 'button', onclick: () => (press(k), input.focus()) }, k)),
      ...BASIC.map((k) => h(`button.ck${k === '=' ? '.eq' : /[÷×−+]/.test(k) ? '.op' : ''}`, { type: 'button', 'aria-label': k === '⌫' ? 'Backspace' : k === 'C' ? 'Clear' : k, onclick: () => (press(k), input.focus()) }, k))
    )
  }

  input.addEventListener('input', live)
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === '=') {
      e.preventDefault()
      equals()
    } else if (e.key === 'Escape') {
      input.value = ''
      preview.textContent = ''
    }
  })
  drawKeys()
  if (!ctx.preview && !ctx.private)
    void ctx.data.get<Data>().then((v) => {
      if (Array.isArray(v?.history)) {
        d = v!
        drawHist()
      }
    })
  else if (ctx.preview) {
    d = { history: [{ q: '12×7', a: '84' }, { q: '2^10', a: '1024' }] }
    drawHist()
  }
  return { update: () => (drawKeys(), live()) }
}
