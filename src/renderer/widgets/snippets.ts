// Snippets: saved bits of text (an address, a sign-off, a command). Click one to copy it.
import { h } from '../common/dom'
import { icons } from '../common/icons'
import type { WidgetContext, WidgetHandle } from './api'
import { ask, copyText, itemId } from './lib-form'
import './styles/focus.css'

type S = { look: 'list' | 'chips' }
interface Snip {
  id: string
  label: string
  text: string
}
type Data = { items: Snip[] }

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wsnip')
  ctx.el.append(root)
  let d: Data = { items: [] }
  let copied = ''
  let timer: ReturnType<typeof setTimeout> | undefined
  const s = () => ctx.settings as S
  const save = () => {
    ctx.data.set(d)
    draw()
  }

  const edit = async (x: Snip | null) => {
    const r = await ask(
      x ? 'Edit snippet' : 'New snippet',
      [
        { key: 'label', label: 'Name (optional)', type: 'text', value: x?.label ?? '', max: 40, placeholder: 'Home address' },
        { key: 'text', label: 'Text', type: 'textarea', value: x?.text ?? '', max: 4000 }
      ],
      { ok: x ? 'Save' : 'Add', extra: x ? { label: 'Delete', danger: true, value: 'delete' } : undefined }
    )
    if (!r) return
    if (r.__extra === 'delete' && x) {
      d = { items: d.items.filter((i) => i.id !== x.id) }
      return save()
    }
    const text = r.text.slice(0, 4000)
    if (!text.trim()) return
    const label = r.label.trim().slice(0, 40)
    d = x ? { items: d.items.map((i) => (i.id === x.id ? { ...i, label, text } : i)) } : { items: [...d.items, { id: itemId('s'), label, text }].slice(0, 100) }
    save()
  }

  const copy = async (x: Snip) => {
    if (!(await copyText(x.text))) return
    copied = x.id
    draw()
    clearTimeout(timer)
    timer = setTimeout(() => {
      copied = ''
      draw()
    }, 1400)
  }

  const draw = () => {
    root.className = `wsnip ${s().look}`
    const add = h('button.wk-icon', { type: 'button', title: 'New snippet', 'aria-label': 'New snippet', html: icons.plus, onclick: () => void edit(null) })
    if (!d.items.length) {
      root.replaceChildren(h('div.hempty', h('div.wk-sub', 'Save text you paste often.'), h('button.wk-btn', { type: 'button', onclick: () => void edit(null) }, h('span', { html: icons.plus }), 'New snippet')))
      return
    }
    const items = d.items.map((x) => {
      const name = x.label || x.text.split('\n')[0].slice(0, 60)
      const done = copied === x.id
      return h(
        `div.snip${done ? '.copied' : ''}`,
        h('button.sbody', { type: 'button', title: `Copy:\n${x.text.slice(0, 300)}`, 'aria-label': `Copy ${name}`, onclick: () => void copy(x) }, h('span.sl', done ? 'Copied' : name), s().look === 'list' && x.label ? h('span.wk-sub.st', x.text.split('\n')[0]) : null),
        h('button.wk-icon.sedit', { type: 'button', title: 'Edit', 'aria-label': `Edit ${name}`, html: icons.more, onclick: () => void edit(x) })
      )
    })
    root.replaceChildren(h('div.wk-head', h('span.grow.wk-sub', 'Click to copy'), add), h(`div.${s().look === 'chips' ? 'schips' : 'wk-list'}`, ...items))
  }

  if (ctx.preview) {
    d = { items: [{ id: 'a', label: 'Address', text: '12 Harbour Road, Leith' }, { id: 'b', label: 'Sign-off', text: 'Thanks, talk soon!' }, { id: 'c', label: '', text: 'npm run dev' }] }
    draw()
    return { update: draw }
  }
  if (ctx.private) {
    ctx.state.empty('Hidden in private windows')
    return {}
  }
  ctx.state.loading()
  void ctx.data.get<Data>().then((v) => {
    if (v && Array.isArray(v.items)) d = v
    ctx.state.ready()
    draw()
  }, () => ctx.state.error('Couldn’t load your snippets.'))
  ctx.data.watch<Data>((v) => {
    if (v && Array.isArray(v.items)) {
      d = v
      draw()
    }
  })
  return { update: draw, unmount: () => clearTimeout(timer) }
}
