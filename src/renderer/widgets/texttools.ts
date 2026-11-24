// Text tools: word, character, sentence and line counts plus reading time, and case changes (upper,
// lower, title, sentence, camel, snake, kebab), tidy spaces, sort lines. The text is only kept between
// visits if you switch that on.
import { h } from '../common/dom'
import type { WidgetContext, WidgetHandle } from './api'
import { copyText } from './lib-form'
import './styles/tools.css'

type S = { keep: boolean }

export function counts(t: string): { words: number; chars: number; noSpaces: number; sentences: number; lines: number; minutes: number } {
  const words = (t.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length
  return {
    words,
    chars: [...t].length,
    noSpaces: [...t.replace(/\s/g, '')].length,
    sentences: t.trim() ? (t.match(/[^.!?…]+([.!?…]+|$)/g) ?? []).filter((x) => /\p{L}/u.test(x)).length : 0,
    lines: t ? t.split('\n').length : 0,
    minutes: Math.max(words ? 1 : 0, Math.round(words / 230))
  }
}

const wordsOf = (t: string) => t.replace(/([a-z])([A-Z])/g, '$1 $2').split(/[^\p{L}\p{N}]+/u).filter(Boolean)

export const CASES: { id: string; label: string; fn: (t: string) => string }[] = [
  { id: 'upper', label: 'UPPER', fn: (t) => t.toUpperCase() },
  { id: 'lower', label: 'lower', fn: (t) => t.toLowerCase() },
  { id: 'title', label: 'Title Case', fn: (t) => t.toLowerCase().replace(/(^|[\s(“"'-])(\p{L})/gu, (m, a: string, b: string) => a + b.toUpperCase()) },
  { id: 'sentence', label: 'Sentence case', fn: (t) => t.toLowerCase().replace(/(^\s*|[.!?]\s+)(\p{L})/gu, (m, a: string, b: string) => a + b.toUpperCase()) },
  { id: 'camel', label: 'camelCase', fn: (t) => t.split('\n').map((l) => wordsOf(l).map((w, i) => (i ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase())).join('')).join('\n') },
  { id: 'snake', label: 'snake_case', fn: (t) => t.split('\n').map((l) => wordsOf(l).map((w) => w.toLowerCase()).join('_')).join('\n') },
  { id: 'kebab', label: 'kebab-case', fn: (t) => t.split('\n').map((l) => wordsOf(l).map((w) => w.toLowerCase()).join('-')).join('\n') },
  { id: 'tidy', label: 'Tidy spaces', fn: (t) => t.split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n') },
  { id: 'sort', label: 'Sort lines', fn: (t) => t.split('\n').sort((a, b) => a.localeCompare(b)).join('\n') }
]

export function mount(ctx: WidgetContext): WidgetHandle {
  const ta = h('textarea.ttin', { 'aria-label': 'Text', placeholder: 'Paste or type text…', spellcheck: 'true' }) as HTMLTextAreaElement
  const stats = h('div.ttstats.wk-sub', { 'aria-live': 'polite' })
  const acts = h('div.ttacts')
  ctx.el.append(h('div.wtext2', ta, stats, acts))
  let copied = false
  const s = () => ctx.settings as S
  const show = () => {
    const c = counts(ta.value)
    stats.textContent = `${c.words} words · ${c.chars} characters (${c.noSpaces} without spaces) · ${c.sentences} sentences · ${c.lines} lines · ~${c.minutes} min read`
  }
  const save = () => s().keep && !ctx.private && ctx.data.set({ text: ta.value })
  const apply = (fn: (t: string) => string) => {
    const a = ta.selectionStart
    const b = ta.selectionEnd
    // Only the selection, if there is one.
    if (a !== b) ta.setRangeText(fn(ta.value.slice(a, b)), a, b, 'select')
    else ta.value = fn(ta.value)
    show()
    save()
  }
  const drawActs = () =>
    acts.replaceChildren(
      ...CASES.map((c) => h('button.wk-btn', { type: 'button', onclick: () => apply(c.fn) }, c.label)),
      h('button.wk-btn', { type: 'button', onclick: async () => ((copied = await copyText(ta.value)), drawActs(), setTimeout(() => ((copied = false), drawActs()), 1200)) }, copied ? 'Copied' : 'Copy'),
      h('button.wk-btn', { type: 'button', onclick: () => ((ta.value = ''), show(), save()) }, 'Clear')
    )
  ta.addEventListener('input', () => {
    show()
    save()
  })
  drawActs()
  if (ctx.preview) ta.value = 'The quick brown fox jumps over the lazy dog. It was a good day.'
  else if (s().keep && !ctx.private) void ctx.data.get<{ text: string }>().then((v) => typeof v?.text === 'string' && ((ta.value = v.text), show()))
  show()
  return {
    update: () => {
      if (!s().keep) ctx.data.set({ text: '' })
    }
  }
}
