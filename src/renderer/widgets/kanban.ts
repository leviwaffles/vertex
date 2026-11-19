// Kanban: a compact three-column board. Drag cards within and between columns; click one to edit it.
// The middle column can have a limit (it turns the accent color when you go over).
import { h } from '../common/dom'
import { icons } from '../common/icons'
import type { WidgetContext, WidgetHandle } from './api'
import { ask, itemId } from './lib-form'
import './styles/focus.css'

type S = { col1: string; col2: string; col3: string; limit: number }
interface Card {
  id: string
  text: string
}
type Data = { cols: [Card[], Card[], Card[]] }

const empty = (): Data => ({ cols: [[], [], []] })

/** Move a card to column `to`, before card `before` (or at the end). */
export function moveCard(d: Data, id: string, to: 0 | 1 | 2, before: string | null): Data {
  let card: Card | undefined
  const cols = d.cols.map((c) => c.filter((x) => (x.id === id ? ((card = x), false) : true))) as Data['cols']
  if (!card) return d
  const target = cols[to]
  const i = before ? target.findIndex((x) => x.id === before) : -1
  if (i < 0) target.push(card)
  else target.splice(i, 0, card)
  return { cols }
}

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wkan')
  ctx.el.append(root)
  let d: Data = empty()
  let adding: number | null = null
  let dragId: string | null = null
  const s = () => ctx.settings as S
  const save = () => {
    ctx.data.set(d)
    draw()
  }

  const edit = async (c: Card, col: number) => {
    const names = [s().col1, s().col2, s().col3]
    const r = await ask(
      'Edit card',
      [
        { key: 'text', label: 'Card', type: 'textarea', value: c.text, max: 300 },
        { key: 'col', label: 'Column', type: 'select', value: String(col), options: names.map((n, i) => ({ value: String(i), label: n || `Column ${i + 1}` })) }
      ],
      { extra: { label: 'Delete', danger: true, value: 'delete' } }
    )
    if (!r) return
    if (r.__extra === 'delete') {
      d = { cols: d.cols.map((x) => x.filter((y) => y.id !== c.id)) as Data['cols'] }
      return save()
    }
    const text = r.text.trim().slice(0, 300)
    if (!text) return
    d = { cols: d.cols.map((x) => x.map((y) => (y.id === c.id ? { ...y, text } : y))) as Data['cols'] }
    const to = Number(r.col) as 0 | 1 | 2
    if (to !== col && to >= 0 && to <= 2) d = moveCard(d, c.id, to, null)
    save()
  }

  const column = (i: 0 | 1 | 2) => {
    const name = [s().col1, s().col2, s().col3][i] || `Column ${i + 1}`
    const cards = d.cols[i]
    const over = i === 1 && s().limit > 0 && cards.length > s().limit
    const list = h('div.kcards')
    for (const c of cards) {
      const el = h('button.kcard', { type: 'button', draggable: 'true', dataset: { id: c.id }, onclick: () => void edit(c, i) }, c.text)
      el.addEventListener('dragstart', (e) => {
        dragId = c.id
        el.classList.add('dragging')
        e.dataTransfer?.setData('text/plain', c.text)
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
      })
      el.addEventListener('dragend', () => {
        dragId = null
        el.classList.remove('dragging')
        root.querySelectorAll('.drop-before').forEach((x) => x.classList.remove('drop-before'))
        root.querySelectorAll('.kcol.drop').forEach((x) => x.classList.remove('drop'))
      })
      list.append(el)
    }
    if (adding === i) {
      const input = h('textarea.wk-input.kadd', { rows: '2', maxlength: '300', placeholder: 'New card… (Enter to add)', 'aria-label': `New card in ${name}` }) as HTMLTextAreaElement
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault()
          const text = input.value.trim()
          if (text) {
            d.cols[i] = [...d.cols[i], { id: itemId('k'), text: text.slice(0, 300) }]
            save()
            ;(root.querySelector('.kadd') as HTMLTextAreaElement | null)?.focus()
          } else {
            adding = null
            draw()
          }
        }
        if (e.key === 'Escape') {
          adding = null
          draw()
        }
      })
      input.addEventListener('blur', () => setTimeout(() => adding === i && !input.value.trim() && ((adding = null), draw()), 120))
      list.append(input)
      requestAnimationFrame(() => input.focus())
    }
    const col = h(
      `div.kcol${over ? '.over' : ''}`,
      { dataset: { col: String(i) } },
      h('div.khead', h('span.kname', name), h('span.kn', i === 1 && s().limit ? `${cards.length}/${s().limit}` : String(cards.length)), h('button.wk-icon', { type: 'button', title: `Add a card to ${name}`, 'aria-label': `Add a card to ${name}`, html: icons.plus, onclick: () => ((adding = i), draw()) })),
      list
    )
    col.addEventListener('dragover', (e) => {
      if (!dragId) return
      e.preventDefault()
      col.classList.add('drop')
      const target = (e.target as HTMLElement).closest('.kcard') as HTMLElement | null
      root.querySelectorAll('.drop-before').forEach((x) => x !== target && x.classList.remove('drop-before'))
      if (target && target.dataset.id !== dragId) {
        const r = target.getBoundingClientRect()
        target.classList.toggle('drop-before', e.clientY < r.top + r.height / 2)
      }
    })
    col.addEventListener('dragleave', (e) => {
      if (!col.contains(e.relatedTarget as Node)) col.classList.remove('drop')
    })
    col.addEventListener('drop', (e) => {
      e.preventDefault()
      if (!dragId) return
      const target = (e.target as HTMLElement).closest('.kcard') as HTMLElement | null
      let before: string | null = null
      if (target && target.dataset.id !== dragId) {
        const r = target.getBoundingClientRect()
        if (e.clientY < r.top + r.height / 2) before = target.dataset.id ?? null
        else before = (target.nextElementSibling as HTMLElement | null)?.dataset.id ?? null
      }
      d = moveCard(d, dragId, i, before)
      dragId = null
      save()
    })
    return col
  }

  const draw = () => root.replaceChildren(column(0), column(1), column(2))

  if (ctx.preview) {
    d = { cols: [[{ id: 'a', text: 'Outline talk' }, { id: 'b', text: 'Book venue' }], [{ id: 'c', text: 'Slides' }], [{ id: 'd', text: 'Pick a date' }]] }
    draw()
    return { update: draw }
  }
  if (ctx.private) {
    ctx.state.empty('Hidden in private windows')
    return {}
  }
  ctx.state.loading()
  void ctx.data.get<Data>().then((v) => {
    if (v && Array.isArray(v.cols) && v.cols.length === 3) d = v
    ctx.state.ready()
    draw()
  }, () => ctx.state.error('Couldn’t load this board.'))
  ctx.data.watch<Data>((v) => {
    if (v && Array.isArray(v.cols) && v.cols.length === 3 && adding === null) {
      d = v
      draw()
    }
  })
  return { update: draw }
}
