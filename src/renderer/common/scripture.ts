// Draws scripture text in the look chosen in Settings › Bible. Text only: nothing goes in as HTML.
// Styles: scripture.css. Used by Settings and (from Stage 3) the Bible widgets.
import { h } from './dom'
import type { BibleVerse } from '@shared/bible/types'
import type { BibleSettings } from '@shared/bible/settings'

export const scriptureClass = (b: Pick<BibleSettings, 'font' | 'verseNumbers'>): string => `scripture ${b.font} nums-${b.verseNumbers}`

/** Put verses into an element, replacing what's there. */
export function fillVerses(el: HTMLElement, verses: BibleVerse[], b: BibleSettings): void {
  const out: Node[] = []
  for (const v of verses) {
    if (v.text === null) continue
    if (b.verseNumbers !== 'hidden') out.push(h('sup.vnum', { 'aria-hidden': 'true' }, String(v.n)))
    let at = 0
    for (const [from, to] of b.redLetter ? (v.red ?? []) : []) {
      if (from > at) out.push(document.createTextNode(v.text.slice(at, from)))
      out.push(h('span.red', v.text.slice(from, to)))
      at = to
    }
    out.push(document.createTextNode(v.text.slice(at) + ' '))
  }
  el.replaceChildren(...out)
}
