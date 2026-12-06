// Verse of the Day: one entry of the 377-reference list a day (dayOfYear % 377), or one of your saved
// verses. The same all day in every tab; Next steps through the day's alternates (shared by every tab,
// back to the first at midnight). The text comes from the bundled translation, offline.
import { h } from '../common/dom'
import { icons } from '../common/icons'
import { vx } from '../common/vx'
import { fillVerses, scriptureClass } from '../common/scripture'
import { type BibleChapter, type BibleVerse } from '@shared/bible/types'
import type { BibleUserData, SavedVerse } from '@shared/bible/userdata'
import { parseVerseKey } from '@shared/bible/userdata'
import { VOTD_REFS, localDayNumber, savedIndex, votdIndex, votdRef } from '@shared/bible/votd'
import type { SizeClass, WidgetContext, WidgetHandle } from './api'
import {
  nameOf,
  onOnlineChange,
  chapterOf,
  crossfade,
  transLabel,
  onReaders,
  timer,
  openInReader,
  readerAvailable,
  readingOf,
  refText,
  scriptureVars,
  spokenRef,
  type Span
} from './lib-bible'
import { copyText } from './lib-form'
import { SCRIPTURE } from '@shared/tokens'
import '../common/scripture.css'
import './styles/bible.css'

type S = { source: 'list' | 'saved'; translation: string; font: string }
/** Saved per widget, so every tab shows the same alternate. */
type D = { day: number; next: number }

export function mount(ctx: WidgetContext): WidgetHandle {
  const firstPaint = timer('votd:first-paint')
  const s = () => ctx.settings as S
  const quote = h('blockquote')
  const box = h('div.bv-box', quote)
  const chip = h('span.bv-ref')
  let trans: HTMLElement = h('span.bv-trans')
  let shownChapter: BibleChapter | null = null
  const note = h('span.bv-note')
  const live = h('span.sr-only', { 'aria-live': 'polite' })
  const btn = (label: string, icon: string, run: () => void) =>
    h('button.wk-icon', {
      type: 'button',
      title: label,
      'aria-label': label,
      html: icon,
      onclick: run
    }) as HTMLButtonElement
  const copyBtn = btn('Copy', icons.copy, () => void copy())
  const saveBtn = btn('Save to My Verses', icons.bookmark, () => void toggleSave())
  const nextBtn = btn('Next verse', icons.forward, () => void step())
  const openBtn = btn('Open in Passage Reader', icons.book, () => span && openInReader(span))
  const acts = h('div.bv-acts', copyBtn, saveBtn, openBtn, nextBtn)
  const foot = h('figcaption.bv-foot', h('span.bv-cite', chip, trans), note, acts)
  const root = h('figure.bvotd', box, foot, live)
  scriptureVars(root)
  ctx.el.append(root)

  // At 1×1 the full verse (and the actions) open over the widget on hover or focus.
  const pop = h('div.bv-pop', { popover: 'manual', role: 'dialog' })
  root.append(pop)

  let data: D = { day: 0, next: 0 }
  let saved: SavedVerse[] = []
  let span: Span | null = null
  let verses: BibleVerse[] = []
  let shownDay = -1
  let size: SizeClass = ctx.size()
  let fromSaved = false

  const today = () => localDayNumber(new Date())
  const next = () => (data.day === today() ? data.next : 0)

  /** Which verse to show now. */
  const pick = (): Span => {
    const d = new Date()
    const list = s().source === 'saved' && !ctx.private ? saved : []
    fromSaved = list.length > 0
    if (fromSaved) {
      const v = list[savedIndex(d, next(), list.length)]
      const k = parseVerseKey(v.ref)
      if (k) return { book: k.book, chapter: k.chapter, verse: k.verse, end: v.end ?? k.verse }
    }
    return votdRef(VOTD_REFS[votdIndex(d, next())])!
  }

  const savedEntry = () =>
    span &&
    saved.find(
      (v) =>
        v.ref === `${span!.book}.${span!.chapter}.${span!.verse}` &&
        (v.end ?? 0) === (span!.end !== span!.verse ? span!.end : 0)
    )

  const paint = () => {
    if (!span) return
    const b = readingOf(ctx)
    quote.className = scriptureClass(b)
    fillVerses(quote, verses, b)
    const full = refText(span)
    chip.textContent = size === 'tiny' ? refText(span, 'short') : full
    chip.title = full
    // Online: a link to the provider with its notice; fallen back: the bundled one and why.
    const label = shownChapter ? transLabel(ctx, shownChapter) : h('span.bv-trans', nameOf(ctx, b.translation).short)
    trans.replaceWith(label)
    trans = label
    quote.setAttribute(
      'aria-label',
      `${spokenRef(span.book, span.chapter, span.verse, span.end)}, ${nameOf(ctx, b.translation).name}`
    )
    note.textContent = s().source === 'saved' && !fromSaved && !ctx.private ? 'No saved verses yet' : ''
    const isSaved = !!savedEntry()
    saveBtn.hidden = ctx.private || ctx.preview
    openBtn.hidden = ctx.preview || !readerAvailable()
    saveBtn.innerHTML = isSaved ? icons.check : icons.bookmark
    saveBtn.title = isSaved ? 'Saved. Click to remove from My Verses' : 'Save to My Verses'
    saveBtn.setAttribute('aria-label', saveBtn.title)
    saveBtn.setAttribute('aria-pressed', String(isSaved))
    root.dataset.size = size
    if (size === 'tiny') {
      // The box shows the first line; the popover has everything.
      pop.replaceChildren(
        quote.cloneNode(true),
        h(
          'div.bv-foot',
          h('span.bv-cite', h('span.bv-ref', full), shownChapter ? transLabel(ctx, shownChapter) : h('span.bv-trans', trans.textContent)),
          acts
        )
      )
    } else if (acts.parentElement !== foot) foot.append(acts)
    fit()
  }

  // The whole verse always shows, as large as it fits: up to the hero size, down to 10px, then with
  // tighter lines, then with the reference moved to the end of the verse so the text gets the footer's
  // height too. Only then does it scroll. A 1×1 shows the whole verse when it fits at 9px or more,
  // else its first line (the rest opens over the widget).
  const fits = () => box.scrollHeight <= box.clientHeight + 1 && box.scrollWidth <= box.clientWidth + 1
  /** The largest size in [lo, hi] that fits (to a quarter pixel); false if not even lo fits. */
  const search = (lo: number, hi: number): boolean => {
    quote.style.fontSize = `${hi}px`
    if (fits()) return true
    quote.style.fontSize = `${lo}px`
    if (!fits()) return false
    while (hi - lo > 0.25) {
      const mid = (lo + hi) / 2
      quote.style.fontSize = `${mid}px`
      if (fits()) lo = mid
      else hi = mid
    }
    quote.style.fontSize = `${Math.floor(lo * 4) / 4}px`
    return true
  }
  const inlineRef = (on: boolean) => {
    root.classList.toggle('inline-ref', on)
    quote.querySelector('.bv-inref')?.remove()
    if (on) quote.append(h('span.bv-inref', { 'aria-hidden': 'true' }, chip.textContent ?? ''))
  }
  const fit = () => {
    quote.style.fontSize = ''
    quote.style.lineHeight = ''
    root.classList.remove('tiny-full')
    inlineRef(false)
    // The full book name when it fits on the footer line, else the short one ("Jas" for James).
    if (size !== 'tiny' && span) {
      chip.textContent = refText(span)
      if (chip.scrollWidth > chip.clientWidth + 1) chip.textContent = refText(span, 'short')
    }
    if (size === 'tiny') {
      root.classList.add('tiny-full')
      inlineRef(true)
      quote.style.lineHeight = '1.35'
      if (search(9, SCRIPTURE.verse)) return
      root.classList.remove('tiny-full')
      inlineRef(false)
      quote.style.fontSize = ''
      quote.style.lineHeight = ''
      return
    }
    if (search(SCRIPTURE.body, SCRIPTURE.hero) || search(10, SCRIPTURE.body)) return
    quote.style.lineHeight = '1.35'
    if (search(10, SCRIPTURE.body)) return
    inlineRef(true)
    search(10, SCRIPTURE.verse)
  }

  const load = async () => {
    const want = pick()
    const b = readingOf(ctx)
    const c = await chapterOf(ctx, b.translation, want.book, want.chapter)
    span = want
    verses = c.verses.filter((v) => v.n >= want.verse && v.n <= want.end)
    shownChapter = c
    shownDay = today()
    ctx.state.ready()
    paint()
    firstPaint()
  }

  const show = async (fade: boolean) => {
    try {
      if (fade && span) await crossfade(ctx, root, load)
      else await load()
    } catch {
      ctx.state.error('The verse couldn’t be read.', () => void show(false))
    }
  }

  const copy = async () => {
    if (!span) return
    const b = readingOf(ctx)
    const text = verses
      .map((v) => v.text ?? '')
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
    const ok = await copyText(`${text}\n— ${refText(span)} (${nameOf(ctx, shownChapter?.translation ?? b.translation).short})`)
    live.textContent = ok ? 'Copied' : 'Couldn’t copy'
    copyBtn.innerHTML = ok ? icons.check : icons.copy
    setTimeout(() => (copyBtn.innerHTML = icons.copy), 1500)
  }

  const toggleSave = async () => {
    if (!span || ctx.private || ctx.preview) return
    const have = savedEntry()
    try {
      if (have) await ctx.sys('bible.edit', { op: 'remove', kind: 'saved', id: have.id })
      else
        await ctx.sys('bible.edit', {
          op: 'put',
          kind: 'saved',
          item: {
            ref: `${span.book}.${span.chapter}.${span.verse}`,
            ...(span.end !== span.verse ? { end: span.end } : {}),
            translation: readingOf(ctx).translation,
            tags: []
          }
        })
      live.textContent = have ? 'Removed from My Verses' : 'Saved to My Verses'
    } catch (e) {
      live.textContent = (e as Error).message.replace(/^.*?Error: /, '')
    }
  }

  const step = async () => {
    data = { day: today(), next: next() + 1 }
    if (!ctx.preview) ctx.data.set(data)
    await show(true)
  }

  const loadSaved = async () => {
    if (ctx.private || ctx.preview) return
    saved = (await ctx.sys<BibleUserData>('bible.data')).saved
  }

  // ---- 1×1: hover or focus opens the whole verse ----
  let hideTimer: ReturnType<typeof setTimeout> | undefined
  const openPop = () => {
    clearTimeout(hideTimer)
    if (size !== 'tiny' || !span || pop.matches(':popover-open')) return
    const r = root.getBoundingClientRect()
    pop.showPopover()
    const w = pop.offsetWidth
    pop.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left))}px`
    pop.style.top = `${r.bottom + 8 + pop.offsetHeight > innerHeight ? Math.max(8, r.top - pop.offsetHeight - 8) : r.bottom + 8}px`
  }
  const closePop = (later = true) => {
    clearTimeout(hideTimer)
    const go = () => pop.matches(':popover-open') && pop.hidePopover()
    if (later) hideTimer = setTimeout(go, 144)
    else go()
  }
  for (const el of [root, pop]) {
    el.addEventListener('pointerenter', openPop)
    el.addEventListener('pointerleave', () => closePop())
  }
  root.addEventListener('focusin', openPop)
  root.addEventListener('focusout', (e) => !root.contains(e.relatedTarget as Node) && closePop(false))
  root.addEventListener('keydown', (e) => e.key === 'Escape' && closePop(false))
  // The box itself is focusable at 1×1 so the keyboard can open it too.
  const focusable = () =>
    size === 'tiny' ? box.setAttribute('tabindex', '0') : box.removeAttribute('tabindex')

  // ---- start ----
  ctx.state.loading()
  const off: (() => void)[] = []
  // A key saved or removed in Settings › Bible: read the text again.
  off.push(onOnlineChange(ctx, () => void show(false)))
  void (async () => {
    if (!ctx.preview) {
      data = (await ctx.data.get<D>().catch(() => null)) ?? data
      await loadSaved().catch(() => {})
    }
    focusable()
    await show(false)
  })()
  if (!ctx.preview) {
    off.push(
      ctx.data.watch<D>((d) => {
        if (d && (d.day !== data.day || d.next !== data.next)) {
          data = d
          void show(true)
        }
      }),
      vx.on('bibleData', (e) => {
        if (!e.kinds.includes('saved')) return
        void loadSaved().then(() => (s().source === 'saved' ? show(true) : paint()))
      })
    )
  }
  // Open shows only while a Passage Reader is on this board.
  off.push(onReaders(() => (openBtn.hidden = ctx.preview || !readerAvailable())))
  // A new day at local midnight (checked each minute, and right away when the tab is shown again).
  off.push(
    ctx.every(60_000, () => shownDay >= 0 && today() !== shownDay && void show(true), { align: 'minute' })
  )

  return {
    update: () => void show(false),
    theme: paint,
    resize: (next) => {
      size = next
      focusable()
      if (size !== 'tiny') closePop(false)
      paint()
    },
    unmount: () => {
      closePop(false)
      for (const f of off) f()
    }
  }
}
