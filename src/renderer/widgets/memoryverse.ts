// Memory Verse: verses you're learning by heart, one card at a time. The card flips between the reference and
// the text; the text hides more words as you progress (every 3rd, every 2nd, then all; click a blank to see
// it). "Got it" moves the verse one step on the Fibonacci intervals (1, 2, 3, 5 … 89 days), "Missed" two
// steps back. At 1×1 and 2×1 the card opens over the board.
import { h } from '../common/dom'
import { icons } from '../common/icons'
import { vx } from '../common/vx'
import { scriptureClass } from '../common/scripture'
import { parseReference } from '@shared/bible/reference'
import { TRANSLATION_IDS, type ReadingId, type BibleChapter } from '@shared/bible/types'
import { BIBLE_DEFAULTS, onlineReady } from '@shared/bible/settings'
import { localDay, parseVerseKey, type BibleUserData, type MemoryVerse } from '@shared/bible/userdata'
import { blank, byDue, daysUntil, fillIn, review } from '@shared/bible/memorize'
import { fromKjv, toKjv } from '@shared/bible/versemap'
import { DURATION, SPRING } from '@shared/tokens'
import type { SizeClass, WidgetContext, WidgetHandle } from './api'
import {
  nameOf,
  onOnlineChange,
  chapterOf,
  transLabel,
  readingOf,
  timer,
  reducedMotion,
  refText,
  scriptureVars,
  spokenRef,
  type Span
} from './lib-bible'
import { ask, confirmAsk } from './lib-form'
import '../common/scripture.css'
import './styles/bible.css'

/** The most verses one memory verse may have. */
const MAX_VERSES = 5

const spanOf = (m: MemoryVerse): Span => {
  const k = parseVerseKey(m.ref)
  return { book: k.book, chapter: k.chapter, verse: k.verse, end: m.end ?? k.verse }
}

export function mount(ctx: WidgetContext): WidgetHandle {
  const firstPaint = timer('memoryverse:first-paint')
  const root = h('div.mverse')
  const live = h('span.sr-only', { 'aria-live': 'polite' })
  const pop = h('div.mv-pop', { popover: 'manual', role: 'dialog', 'aria-label': 'Memory verse' })
  scriptureVars(root)
  scriptureVars(pop)
  ctx.el.append(root, pop, live)
  let list: MemoryVerse[] = []
  let size: SizeClass = ctx.size()
  let flipped = false
  let shown: MemoryVerse | null = null
  let text = ''
  let shownChapter: BibleChapter | null = null
  let revealAll = false
  const editable = () => !ctx.private && !ctx.preview
  const today = () => localDay(Date.now())
  let day = today()

  // ---- the verse's text, in the translation it was added in ----
  const load = async (m: MemoryVerse): Promise<string> => {
    const s = spanOf(m)
    const a = fromKjv(m.translation, s.book, s.chapter, s.verse)
    const z = fromKjv(m.translation, s.book, s.chapter, s.end)
    const c = await chapterOf(ctx, m.translation, s.book, a.chapter)
    shownChapter = c
    return c.verses
      .filter((v) => v.n >= a.verse && v.n <= (z.chapter === a.chapter ? z.verse : a.verse) && v.text)
      .map((v) => v.text)
      .join(' ')
  }

  // ---- adding and removing ----
  const add = async () => {
    if (!editable()) return
    const t = readingOf(ctx).translation
    const r = await ask(
      'Learn a verse by heart',
      [
        {
          key: 'ref',
          label: 'Reference (up to 5 verses of one chapter)',
          type: 'text',
          value: '',
          placeholder: 'Ps 119:11',
          required: true,
          max: 60
        },
        {
          key: 't',
          label: 'Translation',
          type: 'select',
          value: t,
          options: [...TRANSLATION_IDS, ...onlineReady({ ...BIBLE_DEFAULTS, ...ctx.appSettings().bible })].map((id) => ({ value: id, label: nameOf(ctx, id).name }))
        }
      ],
      { ok: 'Add' }
    )
    if (!r) return
    const ref = parseReference(r.ref)
    const s = ref?.spans[0]
    if (
      !ref ||
      !s ||
      s.verse === null ||
      ref.spans.length > 1 ||
      s.endChapter !== s.chapter ||
      (s.endVerse ?? s.verse) - s.verse >= MAX_VERSES
    ) {
      live.textContent = 'That isn’t one verse, or up to 5 verses of one chapter.'
      return
    }
    const tr = r.t as ReadingId
    const a = toKjv(tr, ref.book, s.chapter, s.verse)
    const z = toKjv(tr, ref.book, s.chapter, s.endVerse ?? s.verse)
    if (!a) return
    try {
      await ctx.sys('bible.edit', {
        op: 'put',
        kind: 'memory',
        item: {
          ref: `${ref.book}.${a.chapter}.${a.verse}`,
          ...(z && z.chapter === a.chapter && z.verse > a.verse ? { end: z.verse } : {}),
          translation: tr,
          step: 0,
          due: today(),
          fill: 0,
          reviews: 0
        }
      })
      live.textContent = `${spokenRef(ref.book, s.chapter, s.verse, s.endVerse)} added`
    } catch (e) {
      live.textContent = (e as Error).message.replace(/^.*?Error: /, '')
    }
  }

  const remove = async (m: MemoryVerse) => {
    if (!editable() || !(await confirmAsk(`Stop learning ${refText(spanOf(m))}?`, 'Remove'))) return
    await ctx.sys('bible.edit', { op: 'remove', kind: 'memory', id: m.id }).catch(() => {})
  }

  const answer = async (got: boolean) => {
    if (!shown || !editable()) return
    const next = review(shown, got, today())
    flipped = false
    revealAll = false
    list = list.map((x) => (x.id === next.id ? next : x))
    live.textContent = got
      ? `Got it. Next review in ${daysUntil(next.due, today())} days.`
      : `Again in ${daysUntil(next.due, today())} days.`
    await ctx
      .sys('bible.edit', { op: 'put', kind: 'memory', item: next })
      .catch((e: Error) => (live.textContent = e.message.replace(/^.*?Error: /, '')))
    void draw()
  }

  // ---- the card ----
  const flip = (card: HTMLElement) => {
    flipped = !flipped
    card.classList.toggle('flipped', flipped)
    card.setAttribute('aria-pressed', String(flipped))
    card.querySelector('.mv-front')!.toggleAttribute('inert', flipped)
    card.querySelector('.mv-back')!.toggleAttribute('inert', !flipped)
    live.textContent = flipped ? 'Showing the text' : 'Showing the reference'
  }

  const backText = (m: MemoryVerse) => {
    const b = { ...readingOf(ctx), translation: m.translation }
    const q = h('p.mv-text', { class: scriptureClass(b) })
    for (const w of fillIn(text, revealAll ? 0 : m.fill)) {
      if (!w.hidden) q.append(document.createTextNode(w.text))
      else {
        const word = h(
          'button.mv-blank',
          { type: 'button', title: 'Show this word', 'aria-label': 'Hidden word. Show it' },
          blank(w.text)
        )
        word.addEventListener('click', (e) => {
          e.stopPropagation()
          word.replaceWith(document.createTextNode(w.text))
        })
        q.append(word)
      }
    }
    return q
  }

  const card = (m: MemoryVerse, due: number, inPop: boolean): HTMLElement => {
    const s = spanOf(m)
    const isDue = m.due <= today()
    const later = daysUntil(m.due, today())
    const frontNote = isDue
      ? due > 1
        ? `${due} to review`
        : 'To review'
      : later === 1
        ? 'Next review tomorrow'
        : `Next review in ${later} days`
    const front = h(
      'div.mv-front',
      h('span.bv-ref.mv-ref', refText(s, size === 'tiny' && !inPop ? 'short' : 'full')),
      h('span.wk-sub', frontNote)
    )
    const back = h(
      'div.mv-back',
      { inert: true },
      h(
        'div.mv-backhead',
        h('span.bv-ref', refText(s, 'short')),
        shownChapter ? transLabel(ctx, shownChapter) : h('span.bv-trans', nameOf(ctx, m.translation).short)
      ),
      backText(m),
      h(
        'div.mv-acts',
        m.fill && !revealAll
          ? h(
              'button.wk-btn',
              {
                type: 'button',
                onclick: (e: Event) => ((e.stopPropagation(), (revealAll = true)), void draw(true))
              },
              'Show all'
            )
          : null,
        h('span.grow'),
        isDue && editable()
          ? h(
              'button.wk-btn',
              { type: 'button', onclick: (e: Event) => (e.stopPropagation(), void answer(false)) },
              'Missed'
            )
          : null,
        isDue && editable()
          ? h(
              'button.wk-btn.primary',
              { type: 'button', onclick: (e: Event) => (e.stopPropagation(), void answer(true)) },
              'Got it'
            )
          : null
      )
    )
    const el = h(
      'div.mv-card',
      {
        role: 'button',
        tabindex: '0',
        'aria-pressed': 'false',
        'aria-label': `${spokenRef(s.book, s.chapter, s.verse, s.end)}. ${frontNote}. Press to turn the card.`
      },
      h('div.mv-inner', front, back)
    )
    // Spring-like turn (233 stiffness / 21 damping in the tokens): an overshooting ease; a plain fade with reduced motion.
    const reduce = reducedMotion(ctx)
    el.style.setProperty('--mv-dur', `${reduce ? DURATION.fast : DURATION.long}ms`)
    el.style.setProperty(
      '--mv-ease',
      reduce
        ? 'linear'
        : `cubic-bezier(.34, ${(1 + (SPRING.damping / SPRING.stiffness) * 5).toFixed(2)}, .64, 1)`
    )
    el.classList.toggle('reduce', reduce)
    if (flipped) {
      el.classList.add('flipped')
      el.setAttribute('aria-pressed', 'true')
      front.setAttribute('inert', '')
      back.removeAttribute('inert')
    }
    el.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('button')) return
      flip(el)
    })
    el.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target === el) {
        e.preventDefault()
        flip(el)
      }
    })
    return el
  }

  // ---- 1×1 and 2×1: the card opens over the board ----
  const openPop = () => {
    if (!shown || pop.matches(':popover-open')) return
    flipped = false
    pop.replaceChildren(card(shown, byDue(list, today()).due.length, true), h('div.mv-popfoot', ...tools()))
    pop.showPopover()
    const r = root.getBoundingClientRect()
    pop.style.left = `${Math.max(8, Math.min(innerWidth - pop.offsetWidth - 8, r.left))}px`
    pop.style.top = `${r.bottom + 8 + pop.offsetHeight > innerHeight ? Math.max(8, r.top - pop.offsetHeight - 8) : r.bottom + 8}px`
    ;(pop.querySelector('.mv-card') as HTMLElement).focus()
  }
  const closePop = () => pop.matches(':popover-open') && pop.hidePopover()
  pop.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      closePop()
      root.querySelector<HTMLElement>('.mv-small')?.focus()
    }
  })
  pop.addEventListener(
    'focusout',
    (e) => !pop.contains(e.relatedTarget as Node) && !root.contains(e.relatedTarget as Node) && closePop()
  )

  const tools = () =>
    editable()
      ? [
          h('button.wk-icon', {
            type: 'button',
            title: 'Add a verse to learn',
            'aria-label': 'Add a verse to learn',
            html: icons.plus,
            onclick: () => void add()
          }),
          shown
            ? h('button.wk-icon', {
                type: 'button',
                title: 'Stop learning this verse',
                'aria-label': 'Stop learning this verse',
                html: icons.trash,
                onclick: () => void remove(shown!)
              })
            : null
        ]
      : []

  async function draw(keepFlip = false): Promise<void> {
    queueMicrotask(firstPaint)
    if (ctx.private) return void ctx.state.empty('Memory verses aren’t shown in private windows')
    if (!keepFlip) flipped = false
    const { due, later } = byDue(list, today())
    const next = due[0] ?? later[0] ?? null
    if (!next) {
      shown = null
      ctx.state.ready()
      closePop()
      root.replaceChildren(
        h(
          'div.mv-empty',
          size === 'tiny'
            ? null
            : h(
                'p.wk-sub',
                'Pick a verse to learn by heart. It comes back on Fibonacci days: 1, 2, 3, 5, 8 …'
              ),
          editable()
            ? h(
                'button.wk-btn.primary',
                { type: 'button', onclick: () => void add() },
                size === 'tiny' ? 'Add a verse' : 'Add a verse to learn'
              )
            : null
        )
      )
      return
    }
    if (shown?.id !== next.id) revealAll = false
    shown = next
    try {
      text = await load(next)
    } catch {
      return void ctx.state.error('This verse couldn’t be read.', () => void draw())
    }
    ctx.state.ready()
    root.dataset.size = size
    if (size === 'tiny') {
      const s = spanOf(next)
      const isDue = next.due <= today()
      root.replaceChildren(
        h(
          'button.mv-small',
          {
            type: 'button',
            'aria-haspopup': 'dialog',
            'aria-label': `Memory verse ${spokenRef(s.book, s.chapter, s.verse, s.end)}${isDue ? ', to review' : ''}. Open the card`,
            onclick: () => (pop.matches(':popover-open') ? closePop() : openPop())
          },
          h('span.bv-ref', refText(s, 'short')),
          isDue ? h('span.mv-dot', { 'aria-hidden': 'true' }) : null
        )
      )
      if (pop.matches(':popover-open'))
        pop.replaceChildren(card(next, due.length, true), h('div.mv-popfoot', ...tools()))
      return
    }
    closePop()
    root.replaceChildren(card(next, due.length, false), h('div.mv-tools', ...tools()))
  }

  const reload = async () => {
    if (ctx.preview) {
      list = [
        {
          id: 'preview',
          at: 0,
          updated: 0,
          ref: 'Ps.119.11',
          translation: readingOf(ctx).translation,
          step: 3,
          due: today(),
          fill: 1,
          reviews: 3
        }
      ]
      return
    }
    if (!editable()) return
    list = (await ctx.sys<BibleUserData>('bible.data')).memory
  }

  const off: (() => void)[] = []
  // A key saved or removed in Settings › Bible: read the text again.
  off.push(onOnlineChange(ctx, () => void draw(true)))
  ctx.state.loading()
  void reload().then(
    () => draw(),
    () => draw()
  )
  if (!ctx.preview) {
    off.push(
      vx.on('bibleData', (e) => e.kinds.includes('memory') && void reload().then(() => draw(true))),
      // A new day can bring verses due.
      ctx.every(
        60_000,
        () => {
          if (today() !== day) {
            day = today()
            void draw()
          }
        },
        { align: 'minute' }
      )
    )
  }

  return {
    update: () => void draw(true),
    theme: () => void draw(true),
    resize: (s) => {
      size = s
      void draw(true)
    },
    unmount: () => {
      closePop()
      for (const f of off) f()
    }
  }
}
