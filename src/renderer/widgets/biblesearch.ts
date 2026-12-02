// Scripture Search: one box. A reference ("jn 3 16", "Ps 23", "1 Cor 13:4-7") shows that passage; anything
// else searches the whole translation (13 results, then 21 more at a time). ↑/↓ and Enter pick a result,
// Escape goes back. "b john 3:16" in the address bar lands here too (pages/newtab/biblequery.ts).
// Small sizes show results in a panel over the board.
import { h } from '../common/dom'
import { icons } from '../common/icons'
import { fillVerses, scriptureClass } from '../common/scripture'
import { formatReference, parseReference, type BibleRef } from '@shared/bible/reference'
import {
  type BibleHit,
  type BibleSearchResult,
  type BibleVerse,
  type ReadingId, type BibleChapter } from '@shared/bible/types'
import { bundledFor } from '@shared/bible/types'
import type { WidgetContext, WidgetHandle } from './api'
import { CH_BIBLE_QUERY, type BibleQueryPayload } from './channels'
import {
  nameOf,
  onOnlineChange,
  chapterOf,
  transLabel,
  openInReader,
  readerAvailable,
  readingOf,
  timer as measure,
  scriptureVars,
  spokenRef,
  type Span
} from './lib-bible'
import { toKjv } from '@shared/bible/versemap'
import '../common/scripture.css'
import './styles/bible.css'

/** Below this height (px) only the box fits; results open in a panel over the board. */
const INLINE_MIN = 144
/** Room (px) for the example chips under the box. */
const HINTS_MIN = 89
const EXAMPLES = ['Ps 23', '1 Cor 13:4-7', 'living water']
/** Most chapters one reference shows (Gen 1:1–2:3 is two). */
const MAX_CHAPTERS = 3
/** A query from the address bar counts this long (ms), so a widget that mounts a moment later still takes it. */
const QUERY_FRESH = 5000
let takenQuery = 0
let uid = 0

/** A verse's text with its matches marked, starting near the first match when it's far in. */
export function snippet(text: string, marks: [number, number][], lead = 89): Node[] {
  const first = marks[0]?.[0] ?? 0
  const from = first > lead ? text.lastIndexOf(' ', first - 21) + 1 : 0
  const out: Node[] = []
  if (from > 0) out.push(document.createTextNode('… '))
  let at = from
  for (const [a, b] of marks) {
    if (a < at) continue
    out.push(document.createTextNode(text.slice(at, a)), h('mark', text.slice(a, b)))
    at = b
  }
  out.push(document.createTextNode(text.slice(at)))
  return out
}

export function mount(ctx: WidgetContext): WidgetHandle {
  const firstPaint = measure('biblesearch:first-paint')
  requestAnimationFrame(() => firstPaint())
  const id = `bs${++uid}`
  const input = h('input.wk-input.bs-input', {
    type: 'search',
    placeholder: 'Reference or words',
    'aria-label': 'Reference or words to search the Bible for',
    role: 'combobox',
    'aria-expanded': 'false',
    'aria-controls': `${id}-panel`,
    'aria-autocomplete': 'list',
    spellcheck: false,
    autocomplete: 'off'
  }) as HTMLInputElement
  const panel = h('div.bs-panel', { id: `${id}-panel` })
  const live = h('span.sr-only', { 'aria-live': 'polite' })
  // Examples to start from, where there's room for them and the panel isn't using it.
  const hints = h(
    'div.bs-hints',
    ...EXAMPLES.map((q) =>
      h(
        'button.bs-hint',
        {
          type: 'button',
          onclick: () => {
            input.value = q
            input.focus()
            run(true)
          }
        },
        q
      )
    )
  )
  const root = h('div.bsearch', input, hints, panel, live)
  scriptureVars(root)
  ctx.el.append(root)

  let floating = false
  let seq = 0
  let query = ''
  let hits: BibleHit[] = []
  let total = 0
  let active = -1
  let stopWait = () => {}
  /** The passage came from a result: Escape goes back to the results. */
  let fromHit = false
  let timer: ReturnType<typeof setTimeout> | undefined

  // ---- the panel: inline, or over the board at small sizes ----
  const place = () => {
    if (!floating) return
    const r = root.getBoundingClientRect()
    const w = Math.max(r.width, Math.min(377, innerWidth - 16))
    panel.style.width = `${w}px`
    panel.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left))}px`
    // Below the widget, or above it when there's more room there; never past the window's edge.
    const below = innerHeight - r.bottom - 16
    const down = below >= 233 || below >= r.top - 16
    panel.style.top = down ? `${r.bottom + 8}px` : ''
    panel.style.bottom = down ? '' : `${innerHeight - r.top + 8}px`
    panel.style.maxHeight = `${Math.max(89, Math.min(377, down ? below : r.top - 16))}px`
  }
  const setFloating = (on: boolean) => {
    if (on === floating) return
    if (!on && panel.matches(':popover-open')) panel.hidePopover()
    floating = on
    root.dataset.pop = on ? '1' : ''
    panel.classList.toggle('bs-floating', on)
    if (on) panel.setAttribute('popover', 'manual')
    else panel.removeAttribute('popover')
    showPanel()
  }
  const showPanel = () => {
    const has = panel.childElementCount > 0
    hints.hidden = ctx.el.clientHeight < HINTS_MIN || (!floating && has)
    input.setAttribute('aria-expanded', String(has))
    if (!floating) return
    const open = panel.matches(':popover-open')
    if (has && !open && root.contains(document.activeElement)) {
      panel.showPopover()
      place()
    } else if ((!has || !root.contains(document.activeElement)) && open) panel.hidePopover()
    else if (open) place()
  }
  const onScroll = () => floating && panel.matches(':popover-open') && place()
  window.addEventListener('scroll', onScroll, true)
  window.addEventListener('resize', onScroll)

  const status = (text: string) => h('div.bs-status', text)
  const clear = () => {
    seq++
    stopWait()
    hits = []
    total = 0
    active = -1
    fromHit = false
    panel.removeAttribute('role')
    panel.replaceChildren()
    input.removeAttribute('aria-activedescendant')
    showPanel()
  }

  // ---- a passage ----
  /** "Open in Passage Reader", when there's one on the board (verse null: the whole chapter). */
  const openButton = (
    t: ReadingId,
    book: string,
    chapter: number,
    verse: number | null,
    end: number | null
  ) => {
    if (ctx.preview || !readerAvailable()) return null
    // The reader takes KJV numbering (the same as this translation's except the WEB's Romans doxology).
    const a = verse ? toKjv(t, book, chapter, verse) : null
    const z = end ? toKjv(t, book, chapter, end) : a
    const span: Span = a
      ? { book, chapter: a.chapter, verse: a.verse, end: z && z.chapter === a.chapter ? z.verse : a.verse }
      : { book, chapter, verse: 0, end: 0 }
    return h('button.wk-icon', {
      type: 'button',
      title: 'Open in Passage Reader',
      'aria-label': 'Open in Passage Reader',
      html: icons.book,
      onclick: () => openInReader(span)
    })
  }

  const passage = async (ref: BibleRef, target?: number) => {
    const my = ++seq
    const jump = measure('search:jump')
    stopWait()
    const b = readingOf(ctx)
    const span = ref.spans[0]
    const last = Math.min(span.endChapter, span.chapter + MAX_CHAPTERS - 1)
    const parts: { chapter: number; verses: BibleVerse[] }[] = []
    let first: BibleChapter | null = null
    try {
      for (let c = span.chapter; c <= last; c++) {
        const ch = await chapterOf(ctx, b.translation, ref.book, c)
        first ??= ch
        const lo = c === span.chapter ? (span.verse ?? 1) : 1
        const hi = c === span.endChapter && span.endVerse !== null ? span.endVerse : Infinity
        parts.push({
          chapter: c,
          verses: target ? ch.verses : ch.verses.filter((v) => v.n >= lo && v.n <= hi)
        })
      }
    } catch {
      if (my === seq) panel.replaceChildren(status('That passage couldn’t be read.'))
      return showPanel()
    }
    if (my !== seq) return
    const label = target
      ? formatReference({
          book: ref.book,
          spans: [{ chapter: span.chapter, verse: target, endChapter: span.chapter, endVerse: target }]
        })
      : formatReference(ref)
    const back = fromHit
      ? h('button.wk-icon', {
          type: 'button',
          title: 'Back to results',
          'aria-label': 'Back to results',
          html: icons.back,
          onclick: () => backToResults()
        })
      : null
    const body: HTMLElement[] = []
    for (const p of parts) {
      if (parts.length > 1)
        body.push(
          h(
            'div.bs-status',
            formatReference({
              book: ref.book,
              spans: [{ chapter: p.chapter, verse: null, endChapter: p.chapter, endVerse: null }]
            })
          )
        )
      const q = h('div', { class: scriptureClass(b) })
      for (const v of p.verses) {
        if (v.text === null) continue
        const el = h('span.bs-v', { dataset: { n: String(v.n) } })
        fillVerses(el, [v], b)
        if (target && v.n === target) el.classList.add('bs-target')
        q.append(el)
      }
      body.push(q)
    }
    if (!body.some((el) => el.textContent)) body.push(status('No verses there in this translation.'))
    panel.setAttribute('role', 'region')
    panel.setAttribute(
      'aria-label',
      `${spokenRef(ref.book, span.chapter, target ?? span.verse, target ?? span.endVerse)}, ${nameOf(ctx, b.translation).name}`
    )
    panel.replaceChildren(
      h(
        'div.bs-passage',
        h(
          'div.bs-head',
          back,
          h('span.bv-ref.grow', label),
          first ? transLabel(ctx, first) : h('span.bv-trans', nameOf(ctx, b.translation).short),
          openButton(
            b.translation,
            ref.book,
            span.chapter,
            target ?? span.verse,
            target ?? (span.endChapter === span.chapter ? span.endVerse : null)
          )
        ),
        ...body
      )
    )
    hits = fromHit ? hits : []
    active = -1
    input.removeAttribute('aria-activedescendant')
    showPanel()
    panel.scrollTop = 0
    jump()
    panel.querySelector('.bs-target')?.scrollIntoView({ block: 'center' })
    live.textContent = label
  }

  // ---- results ----
  const drawHits = () => {
    panel.setAttribute('role', 'listbox')
    panel.setAttribute('aria-label', 'Results')
    const rows = hits.map((x, i) =>
      h(
        'div.bs-hit',
        {
          id: `${id}-h${i}`,
          role: 'option',
          'aria-selected': String(i === active),
          'aria-label': `${spokenRef(x.book, x.chapter, x.verse)}: ${x.text}`,
          onclick: () => void openHit(i),
          onpointerdown: (e: Event) => e.preventDefault()
        },
        h(
          'span.bs-ref',
          formatReference({
            book: x.book,
            spans: [{ chapter: x.chapter, verse: x.verse, endChapter: x.chapter, endVerse: x.verse }]
          })
        ),
        h('span', { class: `bs-snip ${scriptureClass(readingOf(ctx))}` }, ...snippet(x.text, x.marks))
      )
    )
    const more =
      hits.length < total
        ? h(
            'button.wk-btn.bs-more',
            { type: 'button', onclick: () => void search(query, hits.length) },
            `Show ${Math.min(21, total - hits.length)} more`
          )
        : null
    const head = status(
      total ? `${total} ${total === 1 ? 'verse' : 'verses'}` : 'Nothing found. Try fewer words.'
    )
    panel.replaceChildren(head, ...rows, ...(more ? [more] : []))
    if (active >= 0) input.setAttribute('aria-activedescendant', `${id}-h${active}`)
    else input.removeAttribute('aria-activedescendant')
    showPanel()
  }

  const search = async (text: string, offset = 0) => {
    const my = ++seq
    const took = measure(offset ? 'search:more' : 'search:full-text')
    stopWait()
    query = text
    fromHit = false
    if (offset === 0) {
      hits = []
      active = -1
    }
    const t = readingOf(ctx).translation
    let r: BibleSearchResult
    try {
      r = await ctx.sys<BibleSearchResult>('bible.search', bundledFor(t), text, offset)
    } catch {
      if (my === seq) panel.replaceChildren(status('The search didn’t work. Try again.'))
      return showPanel()
    }
    if (my !== seq) return
    if (!r.ready) {
      // First use: the index is still being built in the background.
      panel.setAttribute('role', 'status')
      panel.replaceChildren(status(`Preparing the search… ${Math.round(r.progress * 100)}%`))
      showPanel()
      let busy = false
      stopWait = ctx.every(1000, () => {
        if (busy) return
        busy = true
        void search(text, offset).finally(() => (busy = false))
      })
      return
    }
    hits = offset ? [...hits, ...r.hits] : r.hits
    total = r.total
    drawHits()
    took()
    live.textContent = offset ? `${r.hits.length} more` : total ? `${total} verses found` : 'Nothing found'
    if (offset) document.getElementById(`${id}-h${offset}`)?.scrollIntoView({ block: 'nearest' })
  }

  const openHit = async (i: number) => {
    const x = hits[i]
    if (!x) return
    active = i
    fromHit = true
    await passage(
      { book: x.book, spans: [{ chapter: x.chapter, verse: null, endChapter: x.chapter, endVerse: null }] },
      x.verse
    )
  }
  const backToResults = () => {
    fromHit = false
    drawHits()
    document.getElementById(`${id}-h${active}`)?.scrollIntoView({ block: 'nearest' })
    input.focus()
  }

  const run = (now = false) => {
    clearTimeout(timer)
    const text = input.value.trim()
    if (!text) return clear()
    const ref = parseReference(text)
    if (ref) return void passage(ref)
    if (text.length < 2) return
    if (now) void search(text)
    else timer = setTimeout(() => void search(text), 144)
  }

  input.addEventListener('input', () => run())
  input.addEventListener('focus', showPanel)
  root.addEventListener('focusout', (e) => {
    if (!root.contains(e.relatedTarget as Node)) setTimeout(showPanel, 0)
  })
  input.addEventListener('keydown', (e) => {
    const results = panel.getAttribute('role') === 'listbox' && hits.length > 0
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && results) {
      e.preventDefault()
      active = Math.max(0, Math.min(hits.length - 1, active + (e.key === 'ArrowDown' ? 1 : -1)))
      drawHits()
      document.getElementById(`${id}-h${active}`)?.scrollIntoView({ block: 'nearest' })
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (results && active >= 0) void openHit(active)
      else run(true)
    } else if (e.key === 'Escape') {
      if (fromHit) backToResults()
      else if (input.value) {
        input.value = ''
        clear()
      } else return
      e.preventDefault()
      e.stopPropagation()
    }
  })

  const resize = () => {
    setFloating(ctx.el.clientHeight < INLINE_MIN)
    showPanel()
  }

  // ---- start ----
  const off: (() => void)[] = []
  // A key saved or removed in Settings › Bible: read the text again.
  off.push(onOnlineChange(ctx, () => run(true)))
  if (ctx.preview) {
    input.value = 'John 3:16'
    run(true)
  } else {
    void ctx.sys('bible.warm', bundledFor(readingOf(ctx).translation)).catch(() => {})
    off.push(
      ctx.bus.on<BibleQueryPayload>(CH_BIBLE_QUERY, (p) => {
        if (!p || p.at <= takenQuery || Date.now() - p.at > QUERY_FRESH) return
        takenQuery = p.at
        input.value = p.q
        root.scrollIntoView({ block: 'nearest' })
        input.focus()
        run(true)
      })
    )
  }
  requestAnimationFrame(resize)

  return {
    update: () => {
      void ctx.sys('bible.warm', bundledFor(readingOf(ctx).translation)).catch(() => {})
      run(true)
    },
    resize,
    unmount: () => {
      clearTimeout(timer)
      stopWait()
      if (panel.matches(':popover-open')) panel.hidePopover()
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onScroll)
      for (const f of off) f()
    }
  }
}
