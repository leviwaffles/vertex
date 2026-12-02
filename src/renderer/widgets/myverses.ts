// My Verses: your saved verses and highlights in one list, newest first, filtered by kind, book, color or tag.
// Each shows its text (read when it scrolls into view); click to open it in a Passage Reader on the board.
// Saved verses can have tags; either kind can be removed here.
import { h } from '../common/dom'
import { icons } from '../common/icons'
import { vx } from '../common/vx'
import { bookByOsis } from '@shared/bible/books'
import type { ReadingId } from '@shared/bible/types'
import { parseVerseKey, type Accent, type BibleUserData, type SavedVerse } from '@shared/bible/userdata'
import { highlightRuns, type HighlightRun } from '@shared/bible/memorize'
import { fromKjv } from '@shared/bible/versemap'
import type { SizeClass, WidgetContext, WidgetHandle } from './api'
import {
  nameOf,
  onOnlineChange,
  chapterOf,
  transLabel,
  onReaders,
  timer,
  openInReader,
  readerAvailable,
  readingOf,
  refText,
  spokenRef,
  type Span
} from './lib-bible'
import { ask, confirmAsk } from './lib-form'
import './styles/bible.css'

interface Row {
  kind: 'saved' | 'highlight'
  span: Span
  translation: ReadingId
  accent?: Accent
  tags: string[]
  at: number
  saved?: SavedVerse
  run?: HighlightRun
}

/** Filters, kept per widget. */
type D = { kind: '' | 'saved' | 'highlight'; book: string; accent: '' | '1' | '2' | '3'; tag: string }
const NONE: D = { kind: '', book: '', accent: '', tag: '' }

export function mount(ctx: WidgetContext): WidgetHandle {
  const firstPaint = timer('myverses:first-paint')
  const root = h('div.myv')
  const live = h('span.sr-only', { 'aria-live': 'polite' })
  ctx.el.append(root, live)
  let user: BibleUserData | null = null
  let f: D = { ...NONE }
  let size: SizeClass = ctx.size()
  let io: IntersectionObserver | null = null
  const editable = () => !ctx.private && !ctx.preview
  const say = (e: unknown) => (live.textContent = (e as Error).message.replace(/^.*?Error: /, ''))

  const rows = (): Row[] => {
    if (!user) return []
    const saved: Row[] = user.saved.map((s) => {
      const k = parseVerseKey(s.ref)
      return {
        kind: 'saved',
        span: { book: k.book, chapter: k.chapter, verse: k.verse, end: s.end ?? k.verse },
        translation: s.translation,
        accent: s.accent,
        tags: s.tags,
        at: s.at,
        saved: s
      }
    })
    const t = readingOf(ctx).translation
    const hl: Row[] = highlightRuns(user.highlights).map((r) => ({
      kind: 'highlight',
      span: { book: r.book, chapter: r.chapter, verse: r.verse, end: r.end },
      translation: t,
      accent: r.accent,
      tags: [],
      at: r.at,
      run: r
    }))
    return [...saved, ...hl].sort((a, b) => b.at - a.at)
  }

  const shown = (all: Row[]) =>
    all.filter(
      (r) =>
        (!f.kind || r.kind === f.kind) &&
        (!f.book || r.span.book === f.book) &&
        (!f.accent || String(r.accent ?? '') === f.accent) &&
        (!f.tag || r.tags.includes(f.tag))
    )

  // ---- the text of each row, when it scrolls into view ----
  const fill = async (el: HTMLElement, r: Row) => {
    try {
      const a = fromKjv(r.translation, r.span.book, r.span.chapter, r.span.verse)
      const z = fromKjv(r.translation, r.span.book, r.span.chapter, r.span.end)
      const c = await chapterOf(ctx, r.translation, r.span.book, a.chapter)
      el.textContent = c.verses
        .filter((v) => v.n >= a.verse && v.n <= (z.chapter === a.chapter ? z.verse : a.verse) && v.text)
        .map((v) => v.text)
        .join(' ')
      // Online text names its translation with a link to the provider (or says it fell back).
      if (c.attribution || c.fallback) {
        const label = el.closest('.myv-open')?.querySelector('.myv-head .bv-trans')
        if (label && r.kind === 'saved') label.replaceWith(transLabel(ctx, c))
        else label?.after(' ', transLabel(ctx, c))
      }
    } catch {
      el.textContent = ''
    }
  }

  // ---- changing ----
  const tags = async (s: SavedVerse) => {
    const r = await ask(
      'Tags',
      [
        {
          key: 'tags',
          label: 'Tags, separated by commas',
          type: 'text',
          value: s.tags.join(', '),
          max: 400,
          placeholder: 'hope, morning'
        }
      ],
      { ok: 'Save' }
    )
    if (!r) return
    const list = r.tags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
    await ctx
      .sys('bible.edit', { op: 'put', kind: 'saved', item: { ...s, tags: list } })
      .then(() => (live.textContent = 'Tags saved'), say)
  }
  const remove = async (r: Row) => {
    const label = refText(r.span)
    if (
      !(await confirmAsk(
        r.kind === 'saved' ? `Remove ${label} from My Verses?` : `Remove the highlight on ${label}?`,
        'Remove'
      ))
    )
      return
    if (r.saved)
      await ctx
        .sys('bible.edit', { op: 'remove', kind: 'saved', id: r.saved.id })
        .then(() => (live.textContent = 'Removed'), say)
    else {
      const refs = Array.from(
        { length: r.span.end - r.span.verse + 1 },
        (_, i) => `${r.span.book}.${r.span.chapter}.${r.span.verse + i}`
      )
      await ctx
        .sys('bible.edit', { op: 'highlight', refs, accent: null })
        .then(() => (live.textContent = 'Highlight removed'), say)
    }
  }

  // ---- drawing ----
  const select = (label: string, key: keyof D, options: { value: string; label: string }[]) => {
    const el = h(
      'select.rd-sel.myv-f',
      { 'aria-label': label, title: label },
      ...options.map((o) => h('option', { value: o.value }, o.label))
    ) as HTMLSelectElement
    el.value = f[key]
    el.addEventListener('change', () => {
      f = { ...f, [key]: el.value }
      if (!ctx.preview) ctx.data.set(f)
      draw()
    })
    return el
  }

  const row = (r: Row) => {
    const label = refText(r.span, 'short')
    const text = h('span.myv-text', r.accent ? { class: `hl${r.accent}` } : {})
    text.dataset.pending = '1'
    ;(text as HTMLElement & { _row?: Row })._row = r
    const canOpen = readerAvailable() && !ctx.preview
    const head = h(
      'span.myv-head',
      h('span.bv-ref', label),
      h('span.bv-trans', r.kind === 'saved' ? nameOf(ctx, r.translation).short : 'Highlight'),
      ...r.tags.map((t) => h('span.myv-tag', t))
    )
    const main = canOpen
      ? h(
          'button.myv-open',
          {
            type: 'button',
            title: `Open ${refText(r.span)} in the Passage Reader`,
            'aria-label': `Open ${spokenRef(r.span.book, r.span.chapter, r.span.verse, r.span.end)}`,
            onclick: () => openInReader(r.span)
          },
          head,
          text
        )
      : h('div.myv-open', head, text)
    const acts = editable()
      ? h(
          'span.pl-acts',
          r.saved
            ? h('button.wk-icon', {
                type: 'button',
                title: 'Tags',
                'aria-label': `Tags for ${label}`,
                html: icons.pen,
                onclick: () => void tags(r.saved!)
              })
            : null,
          h('button.wk-icon', {
            type: 'button',
            title: 'Remove',
            'aria-label': `Remove ${label}`,
            html: icons.trash,
            onclick: () => void remove(r)
          })
        )
      : null
    return h('div.myv-row', main, acts)
  }

  function draw(): void {
    queueMicrotask(firstPaint)
    if (ctx.private) return void ctx.state.empty('Your verses aren’t shown in private windows')
    ctx.state.ready()
    io?.disconnect()
    const all = rows()
    root.dataset.size = size
    if (!all.length) {
      root.replaceChildren(
        h(
          'div.pl-empty',
          h(
            'p.wk-sub',
            size === 'tiny'
              ? 'No verses yet'
              : 'Verses you save and highlight show up here. Save one from Verse of the Day, or select verses in a Passage Reader.'
          )
        )
      )
      return
    }
    if (size === 'tiny') {
      const r = all[0]
      root.replaceChildren(
        h(
          'div.pl-tiny',
          h('span.wk-sub', `${all.length} ${all.length === 1 ? 'verse' : 'verses'}`),
          h('span.bv-ref', refText(r.span, 'short'))
        )
      )
      return
    }
    const books = [...new Set(all.map((r) => r.span.book))].sort(
      (a, b) => bookByOsis(a)!.order - bookByOsis(b)!.order
    )
    const tagList = [...new Set(all.flatMap((r) => r.tags))].sort((a, b) => a.localeCompare(b))
    const filters = h(
      'div.myv-filters',
      select('Show', 'kind', [
        { value: '', label: 'All' },
        { value: 'saved', label: 'Saved' },
        { value: 'highlight', label: 'Highlights' }
      ]),
      size === 'small'
        ? null
        : select('Book', 'book', [
            { value: '', label: 'All books' },
            ...books.map((b) => ({ value: b, label: bookByOsis(b)!.name }))
          ]),
      size === 'small'
        ? null
        : select('Color', 'accent', [
            { value: '', label: 'Any color' },
            { value: '1', label: 'Accent 1' },
            { value: '2', label: 'Accent 2' },
            { value: '3', label: 'Accent 3' }
          ]),
      tagList.length && size !== 'small'
        ? select('Tag', 'tag', [
            { value: '', label: 'All tags' },
            ...tagList.map((t) => ({ value: t, label: t }))
          ])
        : null
    )
    const list = shown(all)
    const listEl = h(
      'div.myv-list',
      ...(list.length ? list.map(row) : [h('p.wk-sub.pl-none', 'Nothing matches these filters.')])
    )
    root.replaceChildren(filters, listEl)
    io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const el = e.target as HTMLElement & { _row?: Row }
          if (!e.isIntersecting || !el.dataset.pending || !el._row) continue
          delete el.dataset.pending
          io?.unobserve(el)
          void fill(el, el._row)
        }
      },
      { root: listEl, rootMargin: '89px' }
    )
    for (const el of listEl.querySelectorAll('.myv-text')) io.observe(el)
  }

  const reload = async () => {
    if (ctx.preview) {
      const t = Date.now()
      user = {
        version: 1,
        highlights: { 'Ps.23.1': { accent: 2, at: t - 5000 } },
        notes: [],
        saved: [
          {
            id: 's',
            at: t,
            updated: t,
            ref: 'Rom.8.28',
            translation: readingOf(ctx).translation,
            tags: ['hope']
          }
        ],
        prayers: [],
        plans: [],
        memory: []
      }
      return
    }
    if (!editable()) return
    user = await ctx.sys<BibleUserData>('bible.data')
  }

  const off: (() => void)[] = []
  // A key saved or removed in Settings › Bible: read the text again.
  off.push(onOnlineChange(ctx, () => draw()))
  ctx.state.loading()
  void (async () => {
    if (!ctx.preview) f = { ...NONE, ...((await ctx.data.get<D>().catch(() => null)) ?? {}) }
    await reload().catch(() => {})
    draw()
  })()
  if (!ctx.preview)
    off.push(
      vx.on(
        'bibleData',
        (e) => (e.kinds.includes('saved') || e.kinds.includes('highlights')) && void reload().then(draw)
      ),
      onReaders(draw)
    )

  return {
    update: draw,
    resize: (s) => {
      size = s
      draw()
    },
    unmount: () => {
      io?.disconnect()
      for (const x of off) x()
    }
  }
}
