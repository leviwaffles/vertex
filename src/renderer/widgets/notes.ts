// Notes: several notes as tabs, saved as you type. With Markdown on, a note shows formatted until you
// click into it (task boxes can be ticked without editing); links open like any other link. Older
// single-note data ({ text }) becomes the first note.
import { h } from '../common/dom'
import { icons } from '../common/icons'
import type { WidgetContext, WidgetHandle } from './api'
import { confirmAsk, itemId } from './lib-form'
import './styles/focus.css'

type S = { placeholder: string; markdown: boolean; tabs: boolean; mono: boolean }
interface Note {
  id: string
  text: string
}
interface Data {
  notes: Note[]
  active: string
}

/** Old data ({ text }) and new data both load; anything else starts empty. */
export function loadNotes(raw: unknown): Data {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  if (Array.isArray(o.notes)) {
    const notes = o.notes.filter((n): n is Note => !!n && typeof n === 'object' && typeof (n as Note).id === 'string' && typeof (n as Note).text === 'string').slice(0, 30)
    if (notes.length) return { notes, active: typeof o.active === 'string' && notes.some((n) => n.id === o.active) ? o.active : notes[0].id }
  }
  const id = itemId('n')
  return { notes: [{ id, text: typeof o.text === 'string' ? o.text : '' }], active: id }
}

/** A tab's name: the note's first line without Markdown marks. */
export function noteTitle(text: string, i: number): string {
  const line = text.split('\n').find((l) => l.trim()) ?? ''
  const t = line.replace(/^\s*(#{1,6}\s+|[-*+]\s+(\[[ xX]\]\s+)?|>\s*|\d+[.)]\s+)/, '').replace(/[*_`~]/g, '').trim()
  return t ? t.slice(0, 24) : `Note ${i + 1}`
}

/** Flip the n-th task box ("- [ ]" / "- [x]") in a note's text. */
export function toggleTaskBox(text: string, n: number): string {
  let i = -1
  return text.replace(/^(\s*(?:[-*+]|\d+[.)])\s+)\[( |x|X)\]/gm, (m, lead: string, mark: string) => {
    i++
    return i === n ? `${lead}[${mark === ' ' ? 'x' : ' '}]` : m
  })
}

type Md = typeof import('./lib-md')
let mdLib: Promise<Md> | null = null

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wnotes')
  const ta = h('textarea.notes', { spellcheck: 'true', 'aria-label': 'Note' }) as HTMLTextAreaElement
  const view = h('div.mdview', { tabindex: '0', role: 'document', 'aria-label': 'Note (click to edit)' })
  const tabsEl = h('div.ntabs', { role: 'tablist' })
  root.append(tabsEl, ta, view)
  ctx.el.append(root)
  let d: Data = loadNotes(null)
  let editing = false
  let md: Md | null = null
  const s = () => ctx.settings as S
  const note = () => d.notes.find((n) => n.id === d.active) ?? d.notes[0]

  const showView = () => {
    const wantView = s().markdown && !editing && note().text.trim() !== '' && !!md
    ta.hidden = wantView
    view.hidden = !wantView
    if (wantView) {
      view.innerHTML = md!.renderMarkdown(note().text)
      // Only task boxes get through the sanitizer; make them real, clickable checkboxes (marked draws
      // them disabled, and the sanitizer drops their type).
      view.querySelectorAll('input').forEach((box, i) => {
        box.type = 'checkbox'
        box.disabled = false
        box.setAttribute('aria-label', `Task ${i + 1}`)
      })
    }
    root.classList.toggle('mono', s().mono)
  }

  const drawTabs = () => {
    const on = s().tabs
    tabsEl.hidden = !on
    if (!on) return
    tabsEl.replaceChildren(
      ...d.notes.map((n, i) =>
        h(
          `button.ntab${n.id === d.active ? '.on' : ''}`,
          { type: 'button', role: 'tab', 'aria-selected': String(n.id === d.active), onclick: () => select(n.id) },
          noteTitle(n.text, i)
        )
      ),
      h('button.wk-icon', { type: 'button', title: 'New note', 'aria-label': 'New note', html: icons.plus, onclick: () => add() }),
      d.notes.length > 1 ? h('button.wk-icon.del', { type: 'button', title: 'Delete this note', 'aria-label': 'Delete this note', html: icons.trash, onclick: () => void del() }) : ''
    )
  }

  const draw = () => {
    ta.placeholder = s().placeholder || 'Quick notes…'
    if (ta.value !== note().text) ta.value = note().text
    drawTabs()
    showView()
  }

  const save = () => ctx.data.set(d)
  const select = (id: string) => {
    d = { ...d, active: id }
    editing = false
    save()
    draw()
  }
  const add = () => {
    if (d.notes.length >= 30) return
    const id = itemId('n')
    d = { notes: [...d.notes, { id, text: '' }], active: id }
    editing = true
    save()
    draw()
    ta.focus()
  }
  const del = async () => {
    const n = note()
    if (n.text.trim() && !(await confirmAsk(`Delete “${noteTitle(n.text, d.notes.indexOf(n))}”?`))) return
    const notes = d.notes.filter((x) => x.id !== n.id)
    d = { notes, active: notes[Math.max(0, d.notes.indexOf(n) - 1)].id }
    save()
    draw()
  }

  ta.addEventListener('input', () => {
    d = { ...d, notes: d.notes.map((n) => (n.id === d.active ? { ...n, text: ta.value } : n)) }
    save()
    drawTabs()
  })
  ta.addEventListener('focus', () => (editing = true))
  ta.addEventListener('blur', () => {
    editing = false
    showView()
  })
  // Click the formatted note to edit it; links and task boxes work without switching.
  view.addEventListener('click', (e) => {
    const t = e.target as HTMLElement
    const a = t.closest('a[href]') as HTMLAnchorElement | null
    if (a) {
      e.preventDefault()
      ctx.open(a.href, e.ctrlKey || e.metaKey || e.button === 1)
      return
    }
    if (t instanceof HTMLInputElement && t.type === 'checkbox') {
      e.preventDefault()
      const n = [...view.querySelectorAll('input[type=checkbox]')].indexOf(t)
      d = { ...d, notes: d.notes.map((x) => (x.id === d.active ? { ...x, text: toggleTaskBox(x.text, n) } : x)) }
      save()
      draw()
      return
    }
    if (getSelection()?.toString()) return
    editing = true
    showView()
    ta.focus()
  })
  view.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      editing = true
      showView()
      ta.focus()
    }
  })

  const loadMd = () => {
    if (!s().markdown || md) return
    mdLib ??= import('./lib-md')
    void mdLib.then((m) => {
      md = m
      showView()
    })
  }

  if (ctx.preview) {
    md = null
    d = { notes: [{ id: 'p', text: '## Ideas\n- [x] Sketch the layout\n- [ ] Ask about **Thursday**' }, { id: 'q', text: 'Groceries' }], active: 'p' }
    loadMd()
    draw()
    return { update: () => (loadMd(), draw()) }
  }
  if (ctx.private) {
    ta.placeholder = 'Notes are hidden in private windows'
    ta.disabled = true
    view.hidden = true
    tabsEl.hidden = true
    return { update: () => undefined }
  }
  ctx.state.loading()
  ta.disabled = true
  void ctx.data.get<unknown>().then(
    (raw) => {
      d = loadNotes(raw)
      ta.disabled = false
      ctx.state.ready()
      loadMd()
      draw()
    },
    () => ctx.state.error('Couldn’t load your notes.', () => location.reload())
  )
  ctx.data.watch<unknown>((raw) => {
    const next = loadNotes(raw)
    if (document.activeElement === ta) {
      // Typing here: keep this note as it stands (unless the change only added to its end), take the rest.
      const mine = note()
      const theirs = next.notes.find((n) => n.id === mine.id)
      const keep = theirs?.text.startsWith(ta.value) ? theirs.text : ta.value
      d = { notes: theirs ? next.notes.map((n) => (n.id === mine.id ? { ...n, text: keep } : n)) : [...next.notes, { ...mine, text: keep }], active: mine.id }
      if (ta.value !== keep) ta.setRangeText(keep.slice(ta.value.length), ta.value.length, ta.value.length, 'preserve')
      return drawTabs()
    }
    d = next
    draw()
  })
  return { update: () => (loadMd(), draw()) }
}
