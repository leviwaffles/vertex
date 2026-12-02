// Passage Reader: a chapter at a time in the widget's translation, with a book and chapter picker, previous
// and next, and Parallel (a second translation beside it, verse by verse). Select verses (click, Shift+click,
// or ↑/↓ with Space and Shift) to highlight them in accent 1, 2 or 3, add a note, copy or save them. The
// margin (text and margin 1 : 0.618) shows your notes for the verses on screen. Ctrl +/− steps the text
// through 13, 21 and 34 px. Remembers its place. Highlights and notes are kept by KJV-numbered verse.
import { h } from '../common/dom'
import { icons } from '../common/icons'
import { vx } from '../common/vx'
import { scriptureClass } from '../common/scripture'
import { BOOKS, bookByOsis } from '@shared/bible/books'
import { START, cleanPos, stepChapter, type ReaderPos } from '@shared/bible/position'
import { formatReference, parseReference } from '@shared/bible/reference'
import {
  TRANSLATION_IDS,
  type BibleChapter,
  type BibleVerse,
  type ReadingId
} from '@shared/bible/types'
import { parseVerseKey, type BibleNote, type BibleUserData, type SavedVerse } from '@shared/bible/userdata'
import { fromKjv, toKjv, verseKey } from '@shared/bible/versemap'
import { SCRIPTURE } from '@shared/tokens'
import { BIBLE_DEFAULTS, onlineReady } from '@shared/bible/settings'
import type { WidgetContext, WidgetHandle } from './api'
import {
  nameOf,
  onOnlineChange,
  attributionLine,
  chapterOf,
  readingOf,
  timer,
  refText,
  registerReader,
  scriptureVars,
  spokenRef,
  type Span
} from './lib-bible'
import { drawChapter, drawParallel, type Drawn } from './lib-reader'
import { copyText } from './lib-form'
import '../common/scripture.css'
import './styles/bible.css'

type D = ReaderPos

const ZOOM = [SCRIPTURE.body, SCRIPTURE.verse, SCRIPTURE.hero] as const

export function mount(ctx: WidgetContext): WidgetHandle {
  const firstPaint = timer('reader:first-paint')
  const btn = (label: string, icon: string, run: () => void, cls = '') =>
    h(`button.wk-icon${cls}`, {
      type: 'button',
      title: label,
      'aria-label': label,
      html: icon,
      onclick: run
    }) as HTMLButtonElement

  // ---- toolbar ----
  const prevBtn = btn('Previous chapter', icons.back, () => void step(-1))
  const nextBtn = btn('Next chapter', icons.forward, () => void step(1))
  const place = h('button.rd-place', {
    type: 'button',
    'aria-haspopup': 'dialog',
    title: 'Choose a book and chapter',
    onclick: () => openPicker()
  }) as HTMLButtonElement
  const tSel = h(
    'select.rd-sel',
    { 'aria-label': 'Translation', title: 'Translation' },
  ) as HTMLSelectElement
  const t2Sel = h(
    'select.rd-sel',
    { 'aria-label': 'Second translation', title: 'Second translation' },
  ) as HTMLSelectElement
  const parBtn = btn('Parallel: two translations side by side', icons.columns, () => void toggleParallel())
  const bar = h('div.rd-bar', prevBtn, place, nextBtn, h('span.grow'), tSel, parBtn, t2Sel)

  // ---- text and margin ----
  const text = h('div.rd-text', { tabindex: '0', role: 'region' })
  const margin = h('aside.rd-margin', { 'aria-label': 'Your notes for the verses on screen' })
  const body = h('div.rd-body', text, margin)

  // ---- what to do with the selected verses ----
  const selLabel = h('span.rd-sellabel')
  const swatches = ([1, 2, 3] as const).map((a) => {
    const b = h(`button.rd-sw.a${a}`, {
      type: 'button',
      title: `Highlight in accent ${a}`,
      'aria-label': `Highlight in accent ${a}`,
      onclick: () => void highlight(a)
    }) as HTMLButtonElement
    return b
  })
  const unhlBtn = btn('Remove highlight', icons.minus, () => void highlight(null))
  const noteBtn = btn('Note', icons.pen, () => openNote())
  const copyBtn = btn('Copy', icons.copy, () => void copySel())
  const saveBtn = btn('Save to My Verses', icons.bookmark, () => void toggleSave())
  const closeBtn = btn('Clear the selection', icons.close, () => select(null))
  const acts = h(
    'div.rd-acts',
    { role: 'toolbar', 'aria-label': 'Selected verses', hidden: true },
    selLabel,
    h('span.grow'),
    ...swatches,
    unhlBtn,
    noteBtn,
    copyBtn,
    saveBtn,
    closeBtn
  )

  const sheet = h('div.rd-sheet', { role: 'dialog', hidden: true })
  const live = h('span.sr-only', { 'aria-live': 'polite' })
  // Online translations: their notice and link; or why the bundled one is shown.
  const attr = h('div.rd-attr')
  const root = h('div.reader', bar, body, attr, acts, sheet, live)
  scriptureVars(root)
  ctx.el.append(root)

  // ---- state ----
  let pos: D = { ...START }
  let chap: BibleChapter | null = null
  /** Parallel: the second translation's verse for each row. */
  let other = new Map<number, BibleVerse>()
  /** Parallel: the second translation's chapter, for its attribution. */
  let otherChap: BibleChapter | null = null
  let drawn: Drawn | null = null
  let user: BibleUserData | null = null
  let sel: { a: number; b: number } | null = null
  let anchor = 0
  let cur = 0
  const visible = new Set<number>()
  let io: IntersectionObserver | null = null
  let seq = 0

  /** The translations to choose from: the bundled ones and the online ones set up in Settings › Bible. */
  const choices = (): ReadingId[] => [...TRANSLATION_IDS, ...onlineReady({ ...BIBLE_DEFAULTS, ...ctx.appSettings().bible })]
  const tA = (): ReadingId => pos.t ?? readingOf(ctx).translation
  const tB = (): ReadingId => (pos.t2 && pos.t2 !== tA() ? pos.t2 : choices().find((t) => t !== tA())!)
  const fillChoices = (sel: HTMLSelectElement, value: ReadingId) => {
    const list = choices()
    if (!list.includes(value)) list.push(value)
    sel.replaceChildren(...list.map((t) => h('option', { value: t }, nameOf(ctx, t).short)))
    sel.value = value
  }
  const look = () => ({ ...readingOf(ctx), translation: tA() })
  const keyOf = (n: number) => verseKey(tA(), pos.book, pos.chapter, n)
  const numbers = () => (drawn ? [...drawn.spans.keys()] : [])
  const editable = () => !ctx.private && !ctx.preview
  const save = () => !ctx.preview && ctx.data.set(pos)

  // ---- loading and drawing ----
  async function load(keepTop = true): Promise<void> {
    const my = ++seq
    const t = tA()
    try {
      const c = await chapterOf(ctx, t, pos.book, pos.chapter)
      const o = new Map<number, BibleVerse>()
      let oc: BibleChapter | null = null
      if (pos.par) {
        // Usually the same chapter; the WEB's Romans doxology sits in another one.
        const want = new Map<number, { chapter: number; verse: number }>()
        for (const v of c.verses) {
          const k = toKjv(t, pos.book, pos.chapter, v.n)
          if (k) want.set(v.n, fromKjv(tB(), pos.book, k.chapter, k.verse))
        }
        const chapters = new Map<number, BibleChapter>()
        for (const ch of new Set([...want.values()].map((x) => x.chapter)))
          chapters.set(ch, await chapterOf(ctx, tB(), pos.book, ch))
        oc = chapters.values().next().value ?? null
        for (const [n, at] of want) {
          const v = chapters.get(at.chapter)?.verses[at.verse - 1]
          if (v) o.set(n, v)
        }
      }
      if (my !== seq) return
      chap = c
      other = o
      otherChap = oc
      ctx.state.ready()
      draw(keepTop ? pos.top : 1)
      firstPaint()
    } catch {
      if (my === seq) ctx.state.error('This chapter couldn’t be read.', () => void load())
    }
  }

  function draw(top: number): void {
    if (!chap) return
    const b = look()
    drawn = pos.par ? drawParallel(chap, (n) => other.get(n) ?? null, b) : drawChapter(chap, b)
    text.className = `rd-text ${scriptureClass(b)}`
    text.style.fontSize = `${ZOOM[pos.zoom ?? 0]}px`
    text.replaceChildren(drawn.el)
    attr.replaceChildren(...[attributionLine(ctx, chap), pos.par && otherChap ? attributionLine(ctx, otherChap) : null].filter((x): x is HTMLElement => !!x))
    root.classList.toggle('par', !!pos.par)
    place.textContent = formatReference({
      book: pos.book,
      spans: [{ chapter: pos.chapter, verse: null, endChapter: pos.chapter, endVerse: null }]
    })
    place.setAttribute('aria-label', `${spokenRef(pos.book, pos.chapter, null)}. Choose another passage`)
    text.setAttribute(
      'aria-label',
      `${spokenRef(pos.book, pos.chapter, null)}, ${nameOf(ctx, tA()).name}${pos.par ? ` and ${nameOf(ctx, tB()).name}` : ''}`
    )
    fillChoices(tSel, tA())
    fillChoices(t2Sel, tB())
    t2Sel.hidden = !pos.par
    parBtn.setAttribute('aria-pressed', String(!!pos.par))
    prevBtn.disabled = !stepChapter(pos.book, pos.chapter, -1)
    nextBtn.disabled = !stepChapter(pos.book, pos.chapter, 1)
    if (sel && !drawn.spans.has(sel.a)) sel = null
    marks()
    observe()
    const el = drawn.spans.get(top)?.[0]
    text.scrollTop = el && top > 1 ? el.offsetTop - 8 : 0
  }

  // The KJV-numbered place of each row (differs only for the WEB's Romans doxology).
  let kjvMap = new Map<number, { chapter: number; verse: number } | null>()
  const kjv = (n: number) => {
    if (!kjvMap.has(n)) kjvMap.set(n, toKjv(tA(), pos.book, pos.chapter, n))
    return kjvMap.get(n)!
  }

  function marks(): void {
    if (!drawn) return
    kjvMap = new Map()
    const hl = user?.highlights ?? {}
    for (const [n, list] of drawn.spans) {
      const key = keyOf(n)
      const accent = key ? hl[key]?.accent : undefined
      const k = kjv(n)
      const noted =
        !!k &&
        (user?.notes ?? []).some((x) => {
          const p = parseVerseKey(x.ref)
          return (
            p.book === pos.book &&
            p.chapter === k.chapter &&
            p.verse <= k.verse &&
            (x.end ?? p.verse) >= k.verse
          )
        })
      list.forEach((el, i) => {
        el.classList.remove('hl1', 'hl2', 'hl3')
        if (accent) el.classList.add(`hl${accent}`)
        el.classList.toggle('sel', !!sel && n >= sel.a && n <= sel.b)
        el.classList.toggle('cur', n === cur && document.activeElement === text)
        el.classList.toggle('noted', noted && i === 0)
      })
    }
    showActs()
    drawMargin()
  }

  function observe(): void {
    io?.disconnect()
    visible.clear()
    if (!drawn) return
    io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const n = Number((e.target as HTMLElement).dataset.n)
          if (e.isIntersecting) visible.add(n)
          else visible.delete(n)
        }
        const top = Math.min(...visible)
        if (Number.isFinite(top) && top !== pos.top) {
          pos.top = top
          save()
        }
        drawMargin()
      },
      { root: text }
    )
    for (const list of drawn.spans.values()) io.observe(list[0])
  }

  // ---- the notes margin ----
  function drawMargin(): void {
    if (!user?.notes.length || pos.par) {
      margin.replaceChildren(h('p.rd-hint', editable() ? 'Select verses to add a note.' : ''))
      return
    }
    const seen = new Set<string>()
    const cards: HTMLElement[] = []
    for (const n of [...visible].sort((a, b) => a - b)) {
      const k = kjv(n)
      if (!k) continue
      for (const note of user.notes) {
        const p = parseVerseKey(note.ref)
        if (
          seen.has(note.id) ||
          p.book !== pos.book ||
          p.chapter !== k.chapter ||
          p.verse > k.verse ||
          (note.end ?? p.verse) < k.verse
        )
          continue
        seen.add(note.id)
        const span: Span = { book: p.book, chapter: p.chapter, verse: p.verse, end: note.end ?? p.verse }
        cards.push(
          h(
            'button.rd-note',
            {
              type: 'button',
              title: 'Edit this note',
              'aria-label': `Note on ${spokenRef(span.book, span.chapter, span.verse, span.end)}: ${note.text}`,
              onclick: () => openNote(note)
            },
            h('span.rd-noteref', refText(span, 'short')),
            h('span.rd-notetext', note.text)
          )
        )
      }
    }
    margin.replaceChildren(...(cards.length ? cards : [h('p.rd-hint', 'No notes on these verses.')]))
  }

  // ---- selection ----
  function select(next: { a: number; b: number } | null): void {
    sel = next
    marks()
    if (sel) live.textContent = `${spokenRef(pos.book, pos.chapter, sel.a, sel.b)} selected`
  }

  function showActs(): void {
    acts.hidden = !sel
    if (!sel) return
    selLabel.textContent = refText(
      { book: pos.book, chapter: pos.chapter, verse: sel.a, end: sel.b },
      'short'
    )
    const keys = selKeys()
    const accents = new Set(keys.map((k) => user?.highlights[k]?.accent))
    swatches.forEach((s, i) => {
      s.hidden = !editable()
      s.setAttribute('aria-pressed', String(accents.size === 1 && accents.has((i + 1) as 1 | 2 | 3)))
    })
    unhlBtn.hidden = !editable() || !keys.some((k) => user?.highlights[k])
    noteBtn.hidden = !editable()
    saveBtn.hidden = !editable()
    const isSaved = !!savedEntry()
    saveBtn.innerHTML = isSaved ? icons.check : icons.bookmark
    saveBtn.title = isSaved ? 'Saved. Click to remove from My Verses' : 'Save to My Verses'
    saveBtn.setAttribute('aria-label', saveBtn.title)
    saveBtn.setAttribute('aria-pressed', String(isSaved))
  }

  const selKeys = (): string[] => {
    if (!sel || !drawn) return []
    return numbers()
      .filter((n) => n >= sel!.a && n <= sel!.b)
      .map(keyOf)
      .filter((k): k is string => !!k)
  }
  /** The selection as one stored range: its first key, and the last verse when it's more than one. */
  const selRange = (): { ref: string; end?: number } | null => {
    const keys = selKeys()
    if (!keys.length) return null
    const a = parseVerseKey(keys[0])
    const z = parseVerseKey(keys[keys.length - 1])
    return z.chapter === a.chapter && z.verse > a.verse ? { ref: keys[0], end: z.verse } : { ref: keys[0] }
  }
  const savedEntry = (): SavedVerse | undefined => {
    const r = selRange()
    return r ? user?.saved.find((s) => s.ref === r.ref && (s.end ?? 0) === (r.end ?? 0)) : undefined
  }

  const edit = async (e: unknown, done: string) => {
    try {
      await ctx.sys('bible.edit', e)
      live.textContent = done
    } catch (err) {
      live.textContent = (err as Error).message.replace(/^.*?Error: /, '')
    }
  }

  async function highlight(accent: 1 | 2 | 3 | null): Promise<void> {
    const refs = selKeys()
    if (!refs.length || !editable()) return
    // The same accent again takes it off.
    const all = accent !== null && refs.every((k) => user?.highlights[k]?.accent === accent)
    await edit(
      { op: 'highlight', refs, accent: all ? null : accent },
      all || accent === null ? 'Highlight removed' : `Highlighted in accent ${accent}`
    )
  }

  async function toggleSave(): Promise<void> {
    const r = selRange()
    if (!r || !editable()) return
    const have = savedEntry()
    if (have) await edit({ op: 'remove', kind: 'saved', id: have.id }, 'Removed from My Verses')
    else
      await edit(
        { op: 'put', kind: 'saved', item: { ...r, translation: tA(), tags: [] } },
        'Saved to My Verses'
      )
  }

  async function copySel(): Promise<void> {
    if (!sel || !chap) return
    const words = chap.verses.filter((v) => v.n >= sel!.a && v.n <= sel!.b && v.text).map((v) => v.text)
    const label = refText({ book: pos.book, chapter: pos.chapter, verse: sel.a, end: sel.b })
    const ok = await copyText(`${words.join(' ')}\n— ${label} (${nameOf(ctx, tA()).short})`)
    live.textContent = ok ? 'Copied' : 'Couldn’t copy'
  }

  // ---- sheets: the passage picker and the note editor ----
  let sheetBack: HTMLElement | null = null
  function openSheet(label: string, ...content: HTMLElement[]): void {
    sheetBack =
      document.activeElement instanceof HTMLElement && root.contains(document.activeElement)
        ? document.activeElement
        : text
    sheet.setAttribute('aria-label', label)
    sheet.replaceChildren(...content)
    sheet.hidden = false
  }
  function closeSheet(): void {
    if (sheet.hidden) return
    sheet.hidden = true
    sheet.replaceChildren()
    sheetBack?.focus()
  }
  sheet.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return
    e.preventDefault()
    e.stopPropagation()
    closeSheet()
  })

  function openPicker(): void {
    const go = h('input.wk-input.rd-go', {
      type: 'text',
      placeholder: 'Go to, such as Rom 8 or Ps 23:4',
      'aria-label': 'Go to a reference',
      spellcheck: false,
      autocomplete: 'off'
    }) as HTMLInputElement
    const grid = h('div.rd-grid')
    const books = () => {
      grid.replaceChildren(
        ...(['OT', 'NT'] as const).map((tst) =>
          h(
            'div.rd-group',
            h('div.rd-gtitle', tst === 'OT' ? 'Old Testament' : 'New Testament'),
            h(
              'div.rd-books',
              ...BOOKS.filter((b) => b.testament === tst).map((b) =>
                h(
                  'button.rd-cell',
                  {
                    type: 'button',
                    title: b.name,
                    'aria-label': b.name,
                    'aria-current': b.osis === pos.book ? 'true' : null,
                    onclick: () => chapters(b.osis)
                  },
                  b.short
                )
              )
            )
          )
        )
      )
    }
    const chapters = (osis: string) => {
      const b = bookByOsis(osis)!
      if (b.chapters === 1) return void goTo(osis, 1).then(closeSheet)
      grid.replaceChildren(
        h(
          'div.rd-gtitle',
          h('button.wk-icon', {
            type: 'button',
            title: 'All books',
            'aria-label': 'All books',
            html: icons.back,
            onclick: books
          }),
          b.name
        ),
        h(
          'div.rd-chapters',
          ...Array.from({ length: b.chapters }, (_, i) =>
            h(
              'button.rd-cell',
              {
                type: 'button',
                'aria-label': `${b.name} ${i + 1}`,
                'aria-current': osis === pos.book && i + 1 === pos.chapter ? 'true' : null,
                onclick: () => void goTo(osis, i + 1).then(closeSheet)
              },
              String(i + 1)
            )
          )
        )
      )
      ;(
        grid.querySelector<HTMLElement>('[aria-current=true]') ?? grid.querySelector<HTMLElement>('.rd-cell')
      )?.focus()
    }
    go.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return
      e.preventDefault()
      const r = parseReference(go.value)
      if (!r) {
        go.setCustomValidity('Not a reference')
        go.reportValidity()
        return
      }
      const s = r.spans[0]
      void goTo(
        r.book,
        s.chapter,
        s.verse !== null
          ? { a: s.verse, b: s.endChapter === s.chapter && s.endVerse !== null ? s.endVerse : s.verse }
          : undefined
      ).then(closeSheet)
    })
    go.addEventListener('input', () => go.setCustomValidity(''))
    books()
    openSheet('Choose a passage', h('div.rd-sheethead', go, btn('Close', icons.close, closeSheet)), grid)
    go.focus()
  }

  function openNote(existing?: BibleNote): void {
    if (!editable()) return
    let note = existing
    let range = selRange()
    if (!note && range)
      note = user?.notes.find((n) => n.ref === range!.ref && (n.end ?? 0) === (range!.end ?? 0))
    if (note) range = { ref: note.ref, ...(note.end ? { end: note.end } : {}) }
    if (!range) return
    const p = parseVerseKey(range.ref)
    const label = refText({ book: p.book, chapter: p.chapter, verse: p.verse, end: range.end ?? p.verse })
    const area = h('textarea.rd-notearea', {
      'aria-label': `Note on ${label}`,
      maxlength: '10000',
      rows: '4'
    }) as HTMLTextAreaElement
    area.value = note?.text ?? ''
    const ok = async () => {
      const t = area.value.trim()
      if (!t) {
        if (note) await edit({ op: 'remove', kind: 'notes', id: note.id }, 'Note deleted')
      } else
        await edit(
          { op: 'put', kind: 'notes', item: { ...(note ? { id: note.id } : {}), ...range, text: t } },
          'Note saved'
        )
      closeSheet()
    }
    area.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault()
        void ok()
      }
    })
    openSheet(
      `Note on ${label}`,
      h('div.rd-sheethead', h('span.bv-ref', label), h('span.grow')),
      area,
      h(
        'div.rd-sheetacts',
        note
          ? h(
              'button.wk-btn',
              {
                type: 'button',
                onclick: () =>
                  void edit({ op: 'remove', kind: 'notes', id: note!.id }, 'Note deleted').then(closeSheet)
              },
              'Delete'
            )
          : null,
        h('span.grow'),
        h('button.wk-btn', { type: 'button', onclick: closeSheet }, 'Cancel'),
        h('button.wk-btn.primary', { type: 'button', onclick: () => void ok() }, 'Save')
      )
    )
    area.focus()
  }

  // ---- moving around ----
  async function goTo(book: string, chapter: number, select?: { a: number; b: number }): Promise<void> {
    pos = { ...pos, book, chapter, top: select?.a ?? 1 }
    sel = select ?? null
    anchor = cur = select?.a ?? 0
    save()
    await load(true)
    if (select) {
      drawn?.spans.get(select.a)?.[0]?.scrollIntoView({ block: 'center' })
      live.textContent = spokenRef(book, chapter, select.a, select.b)
    } else live.textContent = spokenRef(book, chapter, null)
  }

  async function step(dir: -1 | 1): Promise<void> {
    const s = stepChapter(pos.book, pos.chapter, dir)
    if (s) await goTo(s.book, s.chapter)
  }

  async function toggleParallel(): Promise<void> {
    pos = { ...pos, par: !pos.par }
    if (pos.par && !pos.t2) pos.t2 = tB()
    save()
    await load(true)
  }

  tSel.addEventListener('change', () => {
    pos = { ...pos, t: tSel.value as ReadingId }
    save()
    void load(true)
  })
  t2Sel.addEventListener('change', () => {
    pos = { ...pos, t2: t2Sel.value as ReadingId }
    save()
    void load(true)
  })

  // Shift+click extends the selection, not the browser’s own text selection.
  text.addEventListener('mousedown', (e) => e.shiftKey && e.preventDefault())
  // Click a verse to select it; Shift+click to extend; click the only selected verse again to clear.
  text.addEventListener('click', (e) => {
    if (String(window.getSelection() ?? '')) return
    const v = (e.target as HTMLElement).closest<HTMLElement>('.rv')
    if (!v) return
    const n = Number(v.dataset.n)
    cur = n
    if (e.shiftKey && sel) select({ a: Math.min(anchor, n), b: Math.max(anchor, n) })
    else if (sel && sel.a === n && sel.b === n) select(null)
    else {
      anchor = n
      select({ a: n, b: n })
    }
  })

  text.addEventListener('keydown', (e) => {
    const list = numbers()
    if (!list.length) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const i = list.indexOf(cur)
      cur =
        i < 0
          ? Math.min(...visible) || list[0]
          : list[Math.max(0, Math.min(list.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]
      if (e.shiftKey) {
        if (!sel) anchor = list[Math.max(0, i)] ?? cur
        select({ a: Math.min(anchor, cur), b: Math.max(anchor, cur) })
      } else marks()
      drawn?.spans.get(cur)?.[0]?.scrollIntoView({ block: 'nearest' })
      const v = chap?.verses[cur - 1]
      live.textContent = `${spokenRef(pos.book, pos.chapter, cur)}: ${v?.text ?? ''}`
    } else if ((e.key === ' ' || e.key === 'Enter') && cur) {
      e.preventDefault()
      anchor = cur
      select(sel && sel.a === cur && sel.b === cur ? null : { a: cur, b: cur })
    } else if (e.key === 'Escape' && sel) {
      e.preventDefault()
      e.stopPropagation()
      select(null)
    }
  })
  text.addEventListener('focus', () => {
    if (!cur) cur = Number.isFinite(Math.min(...visible)) ? Math.min(...visible) : (numbers()[0] ?? 0)
    marks()
  })
  text.addEventListener('blur', () => marks())

  // Text size along the golden scale: Ctrl + and Ctrl − (Ctrl 0 goes back to 13 px).
  root.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return
    const z = pos.zoom ?? 0
    const next =
      e.key === '=' || e.key === '+'
        ? Math.min(2, z + 1)
        : e.key === '-' || e.key === '_'
          ? Math.max(0, z - 1)
          : e.key === '0'
            ? 0
            : -1
    if (next < 0) return
    e.preventDefault()
    e.stopPropagation()
    if (next === z) return
    pos = { ...pos, zoom: next }
    save()
    draw(pos.top)
    live.textContent = `Text size ${ZOOM[next]} pixels`
  })

  // ---- start ----
  let lastSetting = (ctx.settings as { translation?: string }).translation
  const off: (() => void)[] = []
  // A key saved or removed in Settings › Bible: read the text again.
  off.push(onOnlineChange(ctx, () => void load(true)))
  const loadUser = async () => {
    if (!editable()) return
    user = await ctx.sys<BibleUserData>('bible.data')
  }
  ctx.state.loading()
  void (async () => {
    if (ctx.preview) pos = { book: 'Ps', chapter: 23, top: 1 }
    else {
      pos = cleanPos(await ctx.data.get<D>().catch(() => null))
      await loadUser().catch(() => {})
    }
    await load(true)
  })()
  if (!ctx.preview) {
    off.push(
      vx.on('bibleData', (e) => {
        if (e.kinds.some((k) => k === 'highlights' || k === 'notes' || k === 'saved'))
          void loadUser().then(marks)
      }),
      registerReader({
        visible: () => {
          if (document.hidden || !root.isConnected) return false
          const r = root.getBoundingClientRect()
          return r.bottom > 0 && r.top < innerHeight && r.width > 0
        },
        open: (s) => {
          // KJV-numbered, as stored; shown in this reader's translation.
          if (s.verse < 1) {
            root.scrollIntoView({ block: 'nearest' })
            return void goTo(s.book, s.chapter).then(() => text.focus({ preventScroll: true }))
          }
          const a = fromKjv(tA(), s.book, s.chapter, s.verse)
          const z = fromKjv(tA(), s.book, s.chapter, s.end)
          root.scrollIntoView({ block: 'nearest' })
          void goTo(s.book, a.chapter, { a: a.verse, b: z.chapter === a.chapter ? z.verse : a.verse }).then(
            () => text.focus({ preventScroll: true })
          )
        }
      })
    )
  }

  return {
    update: () => {
      // A new translation in the widget's settings wins over the one picked in the toolbar.
      const t = (ctx.settings as { translation?: string }).translation
      if (t !== lastSetting) {
        lastSetting = t
        if (pos.t) {
          pos = { ...pos, t: undefined }
          save()
        }
      }
      void load(true)
    },
    theme: () => marks(),
    unmount: () => {
      io?.disconnect()
      for (const f of off) f()
    }
  }
}
