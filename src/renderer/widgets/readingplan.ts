// Reading Plan: today's reading of one of your plans, a check-off per passage, a progress ring in the
// widget's accent and the days in a row you've read. Missed days either wait in a list (catch up) or move
// the whole schedule on (shift); either way the words stay calm. Click a passage to open it in a Passage
// Reader on the board. Plans live in your Bible data; this widget remembers which one it shows.
import { h } from '../common/dom'
import { vx } from '../common/vx'
import { BOOKS, bookByOsis } from '@shared/bible/books'
import {
  BUILTIN_PLANS,
  PLAN_LENGTHS,
  chapterCount,
  passageText,
  planState,
  schedule,
  type Passage,
  type PlanState
} from '@shared/bible/plans'
import { localDay, type BibleUserData, type PlanProgress } from '@shared/bible/userdata'
import type { SizeClass, WidgetContext, WidgetHandle } from './api'
import { onReaders, timer, openInReader, readerAvailable, spokenRef } from './lib-bible'
import { confirmAsk } from './lib-form'
import './styles/bible.css'

/** Saved per widget: the plan it shows. */
type D = { planId: string }

const RING = 34
const R = 15

/** The progress ring: a full circle in the border color, the part read in the widget's accent. */
function ring(read: number, total: number): HTMLElement {
  const f = total ? read / total : 0
  const c = 2 * Math.PI * R
  const pct = Math.round(f * 100)
  const el = h('div.rp-ring', {
    role: 'img',
    'aria-label': `${read} of ${total} passages read, ${pct} percent`
  })
  el.innerHTML = `<svg viewBox="0 0 ${RING} ${RING}" aria-hidden="true"><circle cx="17" cy="17" r="${R}" class="rp-track"/><circle cx="17" cy="17" r="${R}" class="rp-fill" stroke-dasharray="${(f * c).toFixed(2)} ${c.toFixed(2)}" transform="rotate(-90 17 17)"/></svg>`
  el.append(h('span.rp-pct', `${pct}%`))
  return el
}

/** "Start a reading plan": a built-in plan or your own books and length, and what to do about missed days. */
function setupDialog(
  existing: number
): Promise<Omit<PlanProgress, 'id' | 'at' | 'updated' | 'done' | 'start'> | null> {
  return new Promise((resolve) => {
    const dlg = h('dialog.card.w-dialog.rp-dialog', {
      'aria-label': 'Start a reading plan'
    }) as HTMLDialogElement
    let answer: Omit<PlanProgress, 'id' | 'at' | 'updated' | 'done' | 'start'> | null = null
    const choice = (name: string, value: string, label: string, about: string, checked = false) =>
      h(
        'label.rp-choice',
        h('input', { type: 'radio', name, value, checked }),
        h('span', h('b', label), h('span.wk-sub', about))
      )
    const plans = h(
      'fieldset.rp-plans',
      h('legend.wk-sub', 'Plan'),
      ...BUILTIN_PLANS.map((p, i) => choice('plan', p.id, p.name, p.about, i === 0)),
      choice('plan', 'custom', 'Your own', 'Pick books and a length.')
    )
    // Your own: books by testament, and a length.
    const boxes = BOOKS.map((b) =>
      h('label.rp-book', h('input', { type: 'checkbox', value: b.osis }), b.short)
    )
    const all = (t: 'OT' | 'NT') =>
      h(
        'button.btn.rp-all',
        {
          type: 'button',
          onclick: () => {
            const list = boxes
              .filter((_, i) => BOOKS[i].testament === t)
              .map((l) => l.querySelector('input')!)
            const on = !list.every((x) => x.checked)
            for (const x of list) x.checked = on
            sync()
          }
        },
        t === 'OT' ? 'Old Testament' : 'New Testament'
      )
    const days = h('input.input.rp-days', {
      type: 'number',
      min: '1',
      max: '1500',
      value: '34',
      'aria-label': 'Days'
    }) as HTMLInputElement
    const lengths = h(
      'div.rp-lengths',
      ...PLAN_LENGTHS.map((n) =>
        h('button.btn', { type: 'button', onclick: () => ((days.value = String(n)), sync()) }, `${n} days`)
      )
    )
    const hint = h('p.wk-sub.rp-hint', { 'aria-live': 'polite' })
    const custom = h(
      'fieldset.rp-custom',
      h('legend.wk-sub', 'Books'),
      h('div.rp-alls', all('OT'), all('NT')),
      h('div.rp-books', ...boxes),
      h('label.af', h('span.wk-sub', 'Days'), h('div.rp-dayrow', days, lengths)),
      hint
    )
    const missed = h(
      'fieldset.rp-missed',
      h('legend.wk-sub', 'If you miss a day'),
      choice('missed', 'catchUp', 'Catch up', 'Missed readings wait in the list with today’s.', true),
      choice('missed', 'shift', 'Shift', 'The plan moves on a day; you just carry on where you are.')
    )
    const start = h('button.btn.primary', { type: 'submit' }, 'Start') as HTMLButtonElement
    const form = h(
      'form.add-form',
      h('h3', existing ? 'Start another reading plan' : 'Start a reading plan'),
      plans,
      custom,
      missed,
      h(
        'div.row',
        h('span.grow'),
        h('button.btn', { type: 'button', onclick: () => dlg.close() }, 'Cancel'),
        start
      )
    )
    const val = (name: string) =>
      (form.querySelector(`input[name=${name}]:checked`) as HTMLInputElement).value
    const books = () =>
      boxes
        .map((l) => l.querySelector('input')!)
        .filter((x) => x.checked)
        .map((x) => x.value)
    function sync() {
      const own = val('plan') === 'custom'
      custom.hidden = !own
      const max = chapterCount(books())
      const n = Number(days.value)
      hint.textContent = own
        ? max
          ? `${max} chapters: up to ${max} days, about ${(max / Math.max(1, Math.min(n || 1, max))).toFixed(1)} a day.`
          : 'Choose at least one book.'
        : ''
      start.disabled = own && (!max || !(n >= 1 && n <= max))
    }
    form.addEventListener('change', sync)
    days.addEventListener('input', sync)
    form.addEventListener('submit', (e) => {
      e.preventDefault()
      const plan = val('plan')
      const builtin = BUILTIN_PLANS.find((p) => p.id === plan)
      const missedVal = val('missed') === 'shift' ? 'shift' : 'catchUp'
      if (builtin) answer = { plan, name: builtin.name, days: builtin.days, missed: missedVal }
      else {
        const b = books()
        const n = Math.min(chapterCount(b), Math.max(1, Math.round(Number(days.value))))
        const name =
          b.length === 1 ? `${bookByOsis(b[0])!.name} in ${n} days` : `${b.length} books in ${n} days`
        answer = { plan: 'custom', name, days: n, missed: missedVal, books: b }
      }
      dlg.close()
    })
    dlg.append(form)
    dlg.addEventListener('close', () => {
      dlg.remove()
      resolve(answer)
    })
    document.body.append(dlg)
    sync()
    dlg.showModal()
    ;(plans.querySelector('input') as HTMLInputElement).focus()
  })
}

export function mount(ctx: WidgetContext): WidgetHandle {
  const firstPaint = timer('readingplan:first-paint')
  const root = h('div.rplan')
  const live = h('span.sr-only', { 'aria-live': 'polite' })
  ctx.el.append(root, live)
  let data: D = { planId: '' }
  let plans: PlanProgress[] = []
  let size: SizeClass = ctx.size()
  let shownDay = localDay(Date.now())
  const kept = new Set<number>()
  let keptFor = ''
  const editable = () => !ctx.private && !ctx.preview

  const current = () => plans.find((p) => p.id === data.planId)

  const save = (p: PlanProgress, done: string) =>
    ctx.sys('bible.edit', { op: 'put', kind: 'plans', item: p }).then(
      () => (live.textContent = done),
      (e: Error) => (live.textContent = e.message.replace(/^.*?Error: /, ''))
    )

  const toggle = (p: PlanProgress, day: number, index: number, passage: Passage, on: boolean) => {
    const done = { ...p.done }
    if (on) done[`${day}:${index}`] = localDay(Date.now())
    else delete done[`${day}:${index}`]
    const next = { ...p, done }
    plans = plans.map((x) => (x.id === p.id ? next : x))
    draw()
    void save(next, `${passageText(passage, 'full')} ${on ? 'read' : 'not read'}`)
  }

  const start = async () => {
    if (!editable()) return
    const r = await setupDialog(plans.length)
    if (!r) return
    try {
      const id = await ctx.sys<string | null>('bible.edit', {
        op: 'put',
        kind: 'plans',
        item: { ...r, start: localDay(Date.now()), done: {} }
      })
      await load()
      data = { planId: id ?? plans[plans.length - 1]?.id ?? '' }
      ctx.data.set(data)
      draw()
    } catch (e) {
      live.textContent = (e as Error).message.replace(/^.*?Error: /, '')
    }
  }

  /** A passage: opens in a Passage Reader when there's one on the board. */
  const label = (x: Passage) => {
    const text = passageText(x)
    const spoken = spokenRef(x.book, x.from, null) + (x.to > x.from ? ` to ${x.to}` : '')
    return readerAvailable() && !ctx.preview
      ? h(
          'button.rp-open',
          {
            type: 'button',
            title: `Open ${passageText(x, 'full')} in the Passage Reader`,
            'aria-label': `Open ${spoken}`,
            onclick: () => openInReader({ book: x.book, chapter: x.from, verse: 0, end: 0 })
          },
          text
        )
      : h('span.rp-text', text)
  }

  const item = (p: PlanProgress, day: number, index: number, x: Passage, done: boolean) => {
    const box = h('input', {
      type: 'checkbox',
      checked: done,
      disabled: !editable(),
      'aria-label': `Mark ${passageText(x, 'full')} read`
    }) as HTMLInputElement
    box.addEventListener('change', () => toggle(p, day, index, x, box.checked))
    return h(`div.rp-item${done ? '.done' : ''}`, box, label(x))
  }

  const menu = (p: PlanProgress) => {
    const sel = h(
      'select.rp-menu',
      { 'aria-label': 'Plan options', title: 'Plan options' },
      h('option', { value: '' }, '⋯'),
      h(
        'option',
        { value: 'missed' },
        p.missed === 'shift' ? 'Missed days: Catch up instead' : 'Missed days: Shift instead'
      ),
      ...(plans.length > 1 ? [h('option', { value: 'switch' }, 'Show another plan…')] : []),
      h('option', { value: 'new' }, 'Start another plan…'),
      h('option', { value: 'restart' }, 'Start this plan again today'),
      h('option', { value: 'delete' }, 'Delete this plan…')
    ) as HTMLSelectElement
    sel.addEventListener('change', async () => {
      const v = sel.value
      sel.value = ''
      if (v === 'missed')
        void save(
          { ...p, missed: p.missed === 'shift' ? 'catchUp' : 'shift' },
          p.missed === 'shift' ? 'Missed days: catch up' : 'Missed days: shift'
        )
      else if (v === 'new') void start()
      else if (v === 'switch') {
        const i = plans.findIndex((x) => x.id === p.id)
        data = { planId: plans[(i + 1) % plans.length].id }
        ctx.data.set(data)
        draw()
      } else if (v === 'restart') {
        if (
          await confirmAsk(`Start “${p.name}” again from today? Your check-offs are cleared.`, 'Start again')
        )
          void save({ ...p, start: localDay(Date.now()), done: {} }, 'Started again')
      } else if (v === 'delete') {
        if (await confirmAsk(`Delete “${p.name}” and its check-offs?`, 'Delete')) {
          await ctx.sys('bible.edit', { op: 'remove', kind: 'plans', id: p.id }).catch(() => {})
          live.textContent = 'Plan deleted'
        }
      }
    })
    return sel
  }

  const empty = () => {
    if (ctx.private) return void ctx.state.empty('Reading plans aren’t shown in private windows')
    ctx.state.ready()
    root.replaceChildren(
      h(
        'div.rp-empty',
        size === 'tiny'
          ? null
          : h(
              'p.wk-sub',
              'Read the Gospels in 21 days, the New Testament in 89, the whole Bible in 377, or your own choice.'
            ),
        h(
          'button.wk-btn.primary',
          {
            type: 'button',
            title: 'Start a reading plan',
            'aria-label': 'Start a reading plan',
            onclick: () => void start()
          },
          size === 'tiny' ? 'Start a plan' : 'Start a reading plan'
        )
      )
    )
  }

  function draw(): void {
    queueMicrotask(firstPaint)
    const p = current()
    if (!p) {
      if (plans.length && editable()) {
        data = { planId: plans[0].id }
        if (!ctx.preview) ctx.data.set(data)
        return draw()
      }
      return empty()
    }
    ctx.state.ready()
    const sched = schedule(p)
    const st: PlanState = planState(p, sched, Date.now())
    const streak = h(
      'span.rp-streak',
      { title: 'Days in a row with some reading' },
      st.streak ? `${st.streak} ${st.streak === 1 ? 'day' : 'days'} in a row` : ''
    )
    const dayLabel = st.finished
      ? 'Finished'
      : `Day ${Math.min(p.days, (st.due[0]?.day ?? st.ahead?.day ?? st.today) + 1)} of ${p.days}`
    const head = h(
      'div.rp-head',
      ring(st.read, st.total),
      h(
        'div.rp-title',
        h('span.rp-name', { title: p.name }, p.name),
        h('span.wk-sub', dayLabel, st.streak ? ' · ' : '', streak)
      ),
      editable() ? menu(p) : null
    )
    // Days shown stay (ticked) until midnight, so a check-off can be taken back and nothing jumps away.
    const keyNow = `${p.id}|${p.missed}|${p.start}`
    if (keptFor !== keyNow) {
      kept.clear()
      keptFor = keyNow
    }
    for (const d of st.due) kept.add(d.day)
    if (st.ahead) kept.add(st.ahead.day)
    const days = [...kept].filter((d) => d < sched.length).sort((a, b) => b - a)
    const list: HTMLElement[] = []
    if (st.finished) list.push(h('p.rp-note', `You’ve read all of “${p.name}”.`))
    else if (st.due.length > 1)
      list.push(
        h(
          'p.rp-note',
          `Today, and ${st.due.length - 1} earlier ${st.due.length === 2 ? 'day' : 'days'}, whenever you like.`
        )
      )
    else if (!st.due.length) list.push(h('p.rp-note', 'Today’s reading is done.'))
    for (const d of days) {
      if (days.length > 1)
        list.push(
          h(
            'div.rp-day',
            d > st.today && p.missed === 'catchUp'
              ? `Ahead: day ${d + 1}`
              : d === st.today && p.missed === 'catchUp'
                ? 'Today'
                : `Day ${d + 1}`
          )
        )
      sched[d].forEach((x, i) => list.push(item(p, d, i, x, !!p.done[`${d}:${i}`])))
    }
    root.dataset.size = size
    root.dataset.shape = ctx.el.clientHeight > ctx.el.clientWidth ? 'tall' : 'wide'
    if (size === 'tiny') {
      // 2×1 and 1×2: the ring and the next passage to read.
      const next = [...days]
        .reverse()
        .flatMap((d) => sched[d].map((x, i) => ({ d, i, x })))
        .find((o) => !p.done[`${o.d}:${o.i}`])
      root.replaceChildren(
        ring(st.read, st.total),
        h(
          'div.rp-list',
          next
            ? item(p, next.d, next.i, next.x, false)
            : h('span.wk-sub', st.finished ? 'Finished' : 'Done for today')
        )
      )
      return
    }
    root.replaceChildren(head, h('div.rp-list', ...list))
  }

  const load = async () => {
    if (!editable()) return
    plans = (await ctx.sys<BibleUserData>('bible.data')).plans
  }

  const off: (() => void)[] = []
  if (ctx.preview) {
    // Sample: the Gospels, a few days in.
    const start = localDay(Date.now() - 4 * 86_400_000)
    plans = [
      {
        id: 'preview',
        at: 0,
        updated: 0,
        plan: 'gospels-21',
        name: 'Gospels in 21 days',
        days: 21,
        start,
        missed: 'catchUp',
        done: { '0:0': start, '1:0': start, '2:0': start, '3:0': start }
      }
    ]
    data = { planId: 'preview' }
    draw()
  } else if (ctx.private) empty()
  else {
    ctx.state.loading()
    void (async () => {
      data = (await ctx.data.get<D>().catch(() => null)) ?? data
      await load().catch(() => {})
      draw()
    })()
    off.push(
      vx.on('bibleData', (e) => e.kinds.includes('plans') && void load().then(draw)),
      ctx.data.watch<D>((d) => {
        if (d?.planId && d.planId !== data.planId) {
          data = d
          draw()
        }
      }),
      // Passages become buttons while a Passage Reader is on the board.
      onReaders(() => draw()),
      // A new day at midnight.
      ctx.every(
        60_000,
        () => {
          const d = localDay(Date.now())
          if (d !== shownDay) {
            shownDay = d
            kept.clear()
            draw()
          }
        },
        { align: 'minute' }
      )
    )
  }

  return {
    update: draw,
    resize: (s) => {
      size = s
      draw()
    },
    unmount: () => {
      for (const f of off) f()
    }
  }
}
