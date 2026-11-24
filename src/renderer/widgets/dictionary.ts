// Dictionary: look up an English word with the Free Dictionary API (free, no key). Shows the written
// pronunciation, meanings by part of speech, examples and similar words. (No audio: the new tab loads
// nothing from the web directly; everything goes through the widget network service.)
import { h } from '../common/dom'
import { icons } from '../common/icons'
import type { WidgetContext, WidgetHandle } from './api'
import { WidgetFetchError } from './api'
import './styles/info.css'

interface Entry {
  word: string
  phonetic?: string
  phonetics?: { text?: string }[]
  meanings: { partOfSpeech: string; definitions: { definition: string; example?: string }[]; synonyms?: string[] }[]
}

/** A word worth looking up: letters, spaces, hyphens and apostrophes only. */
export function cleanWord(q: string): string {
  const w = q.trim().toLowerCase().replace(/\s+/g, ' ')
  return /^[a-z][a-z' -]{0,40}$/.test(w) ? w : ''
}

export function mount(ctx: WidgetContext): WidgetHandle {
  const input = h('input.wk-input', { placeholder: 'Look up a word', 'aria-label': 'Word to look up', maxlength: '40' }) as HTMLInputElement
  const out = h('div.dout', { 'aria-live': 'polite' })
  const form = h('form.dform', input, h('button.wk-icon', { type: 'submit', title: 'Look up', 'aria-label': 'Look up', html: icons.search }))
  ctx.el.append(h('div.wdict', form, out))

  const show = (e: Entry) => {
    const phon = e.phonetic || e.phonetics?.find((p) => p.text)?.text
    out.replaceChildren(
      h('div.dhead', h('b.dword', e.word), phon ? h('span.wk-sub', phon) : null),
      ...e.meanings.slice(0, 4).map((m) =>
        h(
          'div.dmean',
          h('div.dpos.wk-sub', m.partOfSpeech),
          h('ol', ...m.definitions.slice(0, 3).map((d) => h('li', d.definition, d.example ? h('div.wk-sub.dex', `“${d.example}”`) : null))),
          m.synonyms?.length ? h('div.wk-sub', `Similar: ${m.synonyms.slice(0, 5).join(', ')}`) : null
        )
      )
    )
  }

  const look = async (q: string) => {
    const w = cleanWord(q)
    if (!w) {
      out.replaceChildren(h('div.wk-sub', 'Type one English word.'))
      return
    }
    if (ctx.preview) return
    out.replaceChildren(h('div.wk-sub', 'Looking it up…'))
    try {
      const r = await ctx.fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(w)}`, { ttl: 24 * 3600_000 })
      const list = r.json<Entry[]>()
      if (!Array.isArray(list) || !list[0]?.meanings) throw new Error('none')
      show(list[0])
    } catch (err) {
      out.replaceChildren(h('div.wk-sub', err instanceof WidgetFetchError && err.status !== 404 ? `Couldn’t look it up: ${err.message}` : `No entry for “${w}”.`))
    }
  }
  form.addEventListener('submit', (e) => {
    e.preventDefault()
    void look(input.value)
  })
  if (ctx.preview) {
    input.value = 'serendipity'
    show({ word: 'serendipity', phonetic: '/ˌsɛɹ.ənˈdɪp.ɪ.ti/', meanings: [{ partOfSpeech: 'noun', definitions: [{ definition: 'Finding something good without looking for it.', example: 'By pure serendipity, the shop had the last copy.' }] }] })
  } else out.replaceChildren(h('div.wk-sub', 'Meanings, examples and pronunciation.'))
  return {}
}
