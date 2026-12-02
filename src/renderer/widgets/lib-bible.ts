// Shared by the Bible widgets: which translation and look to use, reading chapters, references for the
// eye and for screen readers, and the slow crossfade. Styles: styles/bible.css and common/scripture.css.
import { h } from '../common/dom'
import { vx } from '../common/vx'
import { bookByOsis } from '@shared/bible/books'
import { formatReference } from '@shared/bible/reference'
import { isReading, type BibleChapter, type ReadingId } from '@shared/bible/types'
import { BIBLE_DEFAULTS, readingName, type BibleSettings } from '@shared/bible/settings'
import { DURATION, SCRIPTURE, WASH } from '@shared/tokens'
import type { WidgetContext } from './api'
import { CH_SETTINGS } from './channels'
import type { Settings } from '@shared/types'

/** Settings › Bible, with this widget's own translation and font on top. */
export function readingOf(ctx: WidgetContext): BibleSettings {
  const app = { ...BIBLE_DEFAULTS, ...ctx.appSettings().bible }
  const s = ctx.settings as { translation?: string; font?: string }
  const translation = isReading(s.translation) ? s.translation : app.translation
  const font = s.font === 'mono' || s.font === 'serif' ? s.font : app.font
  return { ...app, translation, font }
}

/** A translation's name and abbreviation (online ones by the names in Settings › Bible). */
export const nameOf = (ctx: WidgetContext, t: ReadingId): { name: string; short: string } => readingName(t, { ...BIBLE_DEFAULTS, ...ctx.appSettings().bible })

/** The scripture sizes and spacing from the tokens file, as CSS variables on a widget's root. */
export function scriptureVars(el: HTMLElement): void {
  const vars: Record<string, string> = {
    '--s-body': `${SCRIPTURE.body}px`,
    '--s-verse': `${SCRIPTURE.verse}px`,
    '--s-hero': `${SCRIPTURE.hero}px`,
    '--s-leading': String(SCRIPTURE.leading),
    '--s-measure': `${SCRIPTURE.measure}ch`,
    '--s-wash': `${WASH}%`
  }
  for (const [k, v] of Object.entries(vars)) el.style.setProperty(k, v)
}

export interface Span {
  book: string
  chapter: number
  verse: number
  end: number
}

/** "John 3:16" (or the short form "Jn 3:16" for chips that are tight on room). */
export function refText(r: Span, style: 'full' | 'short' = 'full'): string {
  return formatReference(
    { book: r.book, spans: [{ chapter: r.chapter, verse: r.verse, endChapter: r.chapter, endVerse: r.end }] },
    style
  )
}

/** For screen readers: "John chapter 3, verse 16", "Psalm 23, verses 1 to 3". */
export function spokenRef(
  book: string,
  chapter: number,
  verse: number | null,
  end: number | null = verse
): string {
  const b = bookByOsis(book)
  const name = b?.osis === 'Ps' ? 'Psalm' : (b?.name ?? book)
  const head = b?.osis === 'Ps' ? `${name} ${chapter}` : `${name} chapter ${chapter}`
  if (verse === null) return head
  return end !== null && end !== verse ? `${head}, verses ${verse} to ${end}` : `${head}, verse ${verse}`
}

// A few recent chapters, so Next and paging back don't read the same book again.
const cache = new Map<string, Promise<BibleChapter>>()

/** One chapter of a bundled translation. Gallery previews read it directly (sys isn't there in previews). */
export function chapterOf(
  ctx: WidgetContext,
  t: ReadingId,
  book: string,
  chapter: number
): Promise<BibleChapter> {
  const key = `${t}.${book}.${chapter}`
  let p = cache.get(key)
  if (!p) {
    p = ctx.preview
      ? vx.invoke('bible.chapter', t, book, chapter)
      : ctx.sys<BibleChapter>('bible.chapter', t, book, chapter)
    // A stand-in for an online translation isn't kept: next time may work.
    p.then((c) => c.fallback && cache.delete(key), () => cache.delete(key))
    cache.set(key, p)
    while (cache.size > 5) cache.delete(cache.keys().next().value!)
  }
  return p
}

/** Reduced motion (Vertex's setting or Windows'): the theme sets --dur to 0ms. */
export const reducedMotion = (ctx: WidgetContext): boolean => ctx.theme().vars['--dur'] === '0ms'

/** Fade out, change, fade in: 377ms in all, or 89ms with reduced motion. */
export async function crossfade(
  ctx: WidgetContext,
  el: HTMLElement,
  change: () => void | Promise<void>
): Promise<void> {
  const half = (reducedMotion(ctx) ? DURATION.fast : DURATION.long) / 2
  if (!el.isConnected || document.hidden) return void (await change())
  await el
    .animate([{ opacity: 1 }, { opacity: 0 }], { duration: half, easing: 'ease-in', fill: 'forwards' })
    .finished.catch(() => {})
  await change()
  const a = el.animate([{ opacity: 0 }, { opacity: 1 }], {
    duration: half,
    easing: 'ease-out',
    fill: 'forwards'
  })
  await a.finished.catch(() => {})
  a.cancel()
}

/** The largest step of the golden type scale (34 → 21 → 13) at which `el` fits its box; 13 when none does. */
export function fitScale(
  el: HTMLElement,
  box: HTMLElement,
  steps: readonly number[] = [SCRIPTURE.hero, SCRIPTURE.verse, SCRIPTURE.body]
): number {
  for (const px of steps) {
    el.style.fontSize = `${px}px`
    if (box.scrollHeight <= box.clientHeight + 1 && box.scrollWidth <= box.clientWidth + 1) return px
  }
  return steps[steps.length - 1]
}

// ---------------- opening a passage in a Passage Reader ----------------
// Readers on this page register here, so Verse of the Day and Scripture Search can offer "Open" only
// when there is one to open in.
export interface ReaderTarget {
  /** Shown on the screen right now (scrolled into view, page visible). */
  visible(): boolean
  /** Go to the verses (KJV-numbered, as in the verse list and your saved verses). */
  open(span: Span): void
}
const readers = new Set<ReaderTarget>()
const readerFns = new Set<() => void>()

export function registerReader(r: ReaderTarget): () => void {
  readers.add(r)
  for (const f of readerFns) f()
  return () => {
    readers.delete(r)
    for (const f of readerFns) f()
  }
}

export const readerAvailable = (): boolean => readers.size > 0

/** Called when a reader comes or goes. */
export function onReaders(fn: () => void): () => void {
  readerFns.add(fn)
  return () => readerFns.delete(fn)
}

/** Open in the reader that's on screen (else the first one). False when there's none. */
export function openInReader(span: Span): boolean {
  const list = [...readers]
  const r = list.find((x) => x.visible()) ?? list[0]
  r?.open(span)
  return !!r
}

// ---------------- online translations: attribution and fallback ----------------
const why = (r: 'key' | 'offline' | 'error') => (r === 'offline' ? 'not connected' : r === 'key' ? 'no key in Settings › Bible' : 'it couldn’t be read')

/**
 * The translation's abbreviation for a passage. Online: a link to the provider (its terms ask for one with the
 * text), with the copyright notice as its tooltip. Fallen back: the bundled translation shown, and why.
 */
export function transLabel(ctx: WidgetContext, c: BibleChapter): HTMLElement {
  if (c.fallback) {
    const wanted = nameOf(ctx, c.fallback.wanted).short
    const shown = nameOf(ctx, c.translation).short
    return h('span.bv-trans.bv-fallback', { title: `${wanted} isn’t available (${why(c.fallback.reason)}), so this is the ${shown}.` }, `${shown}*`)
  }
  const a = c.attribution
  if (!a) return h('span.bv-trans', nameOf(ctx, c.translation).short)
  const link = a.links[0]
  return h('button.bv-trans.bv-link', { type: 'button', title: `${a.notice}\n\nOpens ${link.label}`, 'aria-label': `${a.short}. Opens ${link.label} in a new tab`, onclick: (e: Event) => (e.stopPropagation(), ctx.open(link.url, true)) }, a.short)
}

/** A line under online text: the abbreviation, the notice on request, the provider's link; or the fallback note. */
export function attributionLine(ctx: WidgetContext, c: BibleChapter): HTMLElement | null {
  if (c.fallback) {
    const wanted = nameOf(ctx, c.fallback.wanted).short
    return h('p.bv-attr', `${wanted} isn’t available (${why(c.fallback.reason)}). Showing the ${nameOf(ctx, c.translation).short}.`)
  }
  const a = c.attribution
  if (!a) return null
  const notice = h('span.bv-notice', { hidden: true }, a.notice)
  const toggle = h('button.bv-copy', { type: 'button', 'aria-expanded': 'false', title: 'Copyright notice', 'aria-label': `${a.short} copyright notice` }, '©')
  toggle.addEventListener('click', () => {
    notice.hidden = !notice.hidden
    toggle.setAttribute('aria-expanded', String(!notice.hidden))
  })
  return h('p.bv-attr', h('span', a.short), ' ', toggle, ...a.links.map((l) => [' · ', h('button.bv-link', { type: 'button', title: `Opens ${l.label}`, onclick: () => ctx.open(l.url, true) }, l.label)]), ' ', notice)
}

/** Run `fn` when the online translations set up in Settings › Bible change (a key saved or removed). */
export function onOnlineChange(ctx: WidgetContext, fn: () => void): () => void {
  let last = JSON.stringify(ctx.appSettings().bible?.online ?? null)
  return ctx.bus.on<Settings>(CH_SETTINGS, (s) => {
    const now = JSON.stringify(s?.bible?.online ?? null)
    if (now === last) return
    last = now
    for (const k of [...cache.keys()]) if (/^(esv|api)\./.test(k)) cache.delete(k)
    fn()
  })
}

// ---------------- timings (BIBLE-WIDGETS.md §7) ----------------
/**
 * Starts a timer; calling the result once records a performance measure "bible:<name>" from then (a widget's
 * first paint, a reference jump, a search). Read with performance.getEntriesByType('measure').
 */
export function timer(name: string): () => void {
  const t0 = performance.now()
  let done = false
  return () => {
    if (done) return
    done = true
    try {
      performance.measure(`bible:${name}`, { start: t0 })
    } catch {
      /* not essential */
    }
  }
}
