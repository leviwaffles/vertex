// Prayer List: your requests, each with an optional person and verse and the date it was added. Mark one
// answered and it moves to "Answered" with the date; nothing is ever removed unless you delete it. An optional
// "Pray for today" shows three requests a day, all of them in turn. Kept on this computer only.
import { h } from '../common/dom'
import { icons } from '../common/icons'
import { vx } from '../common/vx'
import { parseReference } from '@shared/bible/reference'
import { localDay, parseVerseKey, type BibleUserData, type Prayer } from '@shared/bible/userdata'
import { prayFor } from '@shared/bible/memorize'
import { toKjv } from '@shared/bible/versemap'
import type { SizeClass, WidgetContext, WidgetHandle } from './api'
import {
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

type S = { rotation: boolean }

const dateText = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: new Date(ms).getFullYear() === new Date().getFullYear() ? undefined : 'numeric'
  })

const spanOf = (p: Prayer): Span | null => {
  if (!p.ref) return null
  const k = parseVerseKey(p.ref)
  return { book: k.book, chapter: k.chapter, verse: k.verse, end: p.end ?? k.verse }
}

export function mount(ctx: WidgetContext): WidgetHandle {
  const firstPaint = timer('prayerlist:first-paint')
  const root = h('div.plist')
  const live = h('span.sr-only', { 'aria-live': 'polite' })
  ctx.el.append(root, live)
  let list: Prayer[] = []
  let size: SizeClass = ctx.size()
  let openAnswered = false
  const s = () => ctx.settings as S
  const editable = () => !ctx.private && !ctx.preview
  const say = (e: unknown) => (live.textContent = (e as Error).message.replace(/^.*?Error: /, ''))

  // ---- add and edit ----
  const edit = async (p?: Prayer) => {
    if (!editable()) return
    const span = p && spanOf(p)
    const r = await ask(
      p ? 'Edit this prayer' : 'Add a prayer',
      [
        { key: 'text', label: 'Request', type: 'textarea', value: p?.text ?? '', max: 2000, required: true },
        { key: 'person', label: 'For (optional)', type: 'text', value: p?.person ?? '', max: 80 },
        {
          key: 'ref',
          label: 'Verse (optional)',
          type: 'text',
          value: span ? refText(span, 'short') : '',
          placeholder: 'Phil 4:6',
          max: 60
        }
      ],
      { ok: p ? 'Save' : 'Add' }
    )
    if (!r || !r.text.trim()) return
    let verse: { ref?: string; end?: number } = {}
    if (r.ref.trim()) {
      const ref = parseReference(r.ref)
      const sp = ref?.spans[0]
      const a =
        ref && sp && sp.verse !== null
          ? toKjv(readingOf(ctx).translation, ref.book, sp.chapter, sp.verse)
          : null
      if (!ref || !sp || !a) {
        live.textContent = 'That verse isn’t a reference Vertex knows; the prayer was kept without it.'
      } else {
        const z =
          sp.endChapter === sp.chapter && sp.endVerse !== null
            ? toKjv(readingOf(ctx).translation, ref.book, sp.chapter, sp.endVerse)
            : null
        verse = {
          ref: `${ref.book}.${a.chapter}.${a.verse}`,
          ...(z && z.chapter === a.chapter && z.verse > a.verse ? { end: z.verse } : {})
        }
      }
    }
    const item = {
      ...(p ? { id: p.id, ...(p.answered ? { answered: p.answered } : {}) } : {}),
      text: r.text.trim(),
      ...(r.person.trim() ? { person: r.person.trim() } : {}),
      ...verse
    }
    await ctx
      .sys('bible.edit', { op: 'put', kind: 'prayers', item })
      .then(() => (live.textContent = p ? 'Prayer saved' : 'Prayer added'), say)
  }

  const setAnswered = async (p: Prayer, on: boolean) => {
    const { answered: _drop, ...rest } = p
    void _drop
    await ctx
      .sys('bible.edit', { op: 'put', kind: 'prayers', item: on ? { ...rest, answered: Date.now() } : rest })
      .then(() => (live.textContent = on ? 'Marked answered' : 'Moved back to your list'), say)
  }

  const remove = async (p: Prayer) => {
    if (await confirmAsk('Delete this prayer? It can’t be brought back.', 'Delete'))
      await ctx
        .sys('bible.edit', { op: 'remove', kind: 'prayers', id: p.id })
        .then(() => (live.textContent = 'Prayer deleted'), say)
  }

  // ---- one request ----
  const row = (p: Prayer, compact = false) => {
    const span = spanOf(p)
    const verse = span
      ? readerAvailable() && !ctx.preview
        ? h(
            'button.pl-verse',
            {
              type: 'button',
              title: `Open ${refText(span)} in the Passage Reader`,
              'aria-label': `Open ${spokenRef(span.book, span.chapter, span.verse, span.end)}`,
              onclick: () => openInReader(span)
            },
            refText(span, 'short')
          )
        : h('span.pl-verse', refText(span, 'short'))
      : null
    const meta = h(
      'span.pl-meta',
      p.person ? h('span.pl-person', p.person) : null,
      verse,
      h('span', p.answered ? `Answered ${dateText(p.answered)}` : `Added ${dateText(p.at)}`)
    )
    const acts =
      compact || !editable()
        ? null
        : h(
            'span.pl-acts',
            p.answered
              ? h('button.wk-icon', {
                  type: 'button',
                  title: 'Not answered yet',
                  'aria-label': `Move “${p.text.slice(0, 40)}” back to your list`,
                  html: icons.undo,
                  onclick: () => void setAnswered(p, false)
                })
              : h('button.wk-icon', {
                  type: 'button',
                  title: 'Mark answered',
                  'aria-label': `Mark “${p.text.slice(0, 40)}” answered`,
                  html: icons.check,
                  onclick: () => void setAnswered(p, true)
                }),
            h('button.wk-icon', {
              type: 'button',
              title: 'Edit',
              'aria-label': `Edit “${p.text.slice(0, 40)}”`,
              html: icons.pen,
              onclick: () => void edit(p)
            }),
            h('button.wk-icon', {
              type: 'button',
              title: 'Delete',
              'aria-label': `Delete “${p.text.slice(0, 40)}”`,
              html: icons.trash,
              onclick: () => void remove(p)
            })
          )
    return h(
      `div.pl-item${p.answered ? '.answered' : ''}`,
      h('div.pl-body', h('span.pl-text', p.text), compact ? null : meta),
      acts
    )
  }

  function draw(): void {
    queueMicrotask(firstPaint)
    if (ctx.private) return void ctx.state.empty('Your prayer list isn’t shown in private windows')
    ctx.state.ready()
    const open = list.filter((p) => !p.answered).sort((a, b) => b.at - a.at)
    const answered = list.filter((p) => p.answered).sort((a, b) => b.answered! - a.answered!)
    const today = s().rotation && open.length > 3 ? prayFor(list, localDay(Date.now())) : []
    const add = editable()
      ? h('button.wk-icon', {
          type: 'button',
          title: 'Add a prayer',
          'aria-label': 'Add a prayer',
          html: icons.plus,
          onclick: () => void edit()
        })
      : null
    root.dataset.size = size
    if (size === 'tiny') {
      // 1×1: how many, and the first to pray for.
      const first = today[0] ?? open[0]
      root.replaceChildren(
        h(
          'div.pl-tiny',
          h('span.wk-sub', `${open.length} ${open.length === 1 ? 'prayer' : 'prayers'}`),
          first ? h('span.pl-text', first.text) : null
        )
      )
      return
    }
    if (!list.length) {
      root.replaceChildren(
        h(
          'div.pl-empty',
          h('p.wk-sub', 'Your requests, the people they’re for and a verse, kept on this computer only.'),
          editable()
            ? h('button.wk-btn.primary', { type: 'button', onclick: () => void edit() }, 'Add a prayer')
            : null
        )
      )
      return
    }
    const narrow = ctx.el.clientWidth < 200
    const body: HTMLElement[] = []
    if (today.length) {
      body.push(h('div.pl-section', 'Pray for today'), ...today.map((p) => row(p, narrow)))
      body.push(h('div.pl-section', 'All requests'))
    }
    body.push(...open.filter((p) => !today.includes(p)).map((p) => row(p, narrow)))
    if (!open.length) body.push(h('p.wk-sub.pl-none', 'No open requests.'))
    if (answered.length) {
      const toggle = h(
        'button.pl-answered',
        {
          type: 'button',
          'aria-expanded': String(openAnswered),
          onclick: () => ((openAnswered = !openAnswered), draw())
        },
        `Answered (${answered.length})`,
        h('span.pl-chev', { html: openAnswered ? icons.chevronUp : icons.chevronDown, 'aria-hidden': 'true' })
      )
      body.push(toggle)
      if (openAnswered) body.push(...answered.map((p) => row(p, narrow)))
    }
    root.replaceChildren(
      h(
        'div.wk-head',
        h('span.grow.wk-sub', `${open.length} ${open.length === 1 ? 'request' : 'requests'}`),
        add
      ),
      h('div.pl-list', ...body)
    )
  }

  const reload = async () => {
    if (ctx.preview) {
      const t = Date.now()
      list = [
        { id: 'a', at: t - 86_400_000 * 3, updated: 0, text: 'Wisdom for the week ahead', ref: 'Jas.1.5' },
        { id: 'b', at: t - 86_400_000, updated: 0, text: 'Healing for a friend', person: 'Sam' },
        {
          id: 'c',
          at: t - 86_400_000 * 9,
          updated: 0,
          text: 'A safe journey home',
          answered: t - 86_400_000 * 2
        }
      ]
      return
    }
    if (!editable()) return
    list = (await ctx.sys<BibleUserData>('bible.data')).prayers
  }

  const off: (() => void)[] = []
  ctx.state.loading()
  void reload().then(draw, draw)
  let day = localDay(Date.now())
  if (!ctx.preview) {
    off.push(
      vx.on('bibleData', (e) => e.kinds.includes('prayers') && void reload().then(draw)),
      onReaders(draw),
      ctx.every(
        60_000,
        () => {
          if (localDay(Date.now()) !== day) {
            day = localDay(Date.now())
            draw()
          }
        },
        { align: 'minute' }
      )
    )
  }

  return {
    update: draw,
    resize: (sz) => {
      size = sz
      draw()
    },
    unmount: () => {
      for (const f of off) f()
    }
  }
}
