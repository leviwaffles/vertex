// A small dialog with a few fields, for widgets that edit their own items (to-dos, deadlines, snippets…).
// Electron has no window.prompt; this is Vertex's own, drawn with the board's dialog styles.
import { h } from '../common/dom'

export type AskField =
  | { key: string; label: string; type: 'text' | 'textarea'; value: string; max?: number; placeholder?: string; required?: boolean }
  | { key: string; label: string; type: 'date' | 'datetime-local'; value: string }
  | { key: string; label: string; type: 'select'; value: string; options: { value: string; label: string }[] }

/** Show a dialog; resolves the field values, or null on cancel. `extra` adds a button (e.g. Delete). */
export function ask(title: string, fields: AskField[], opts: { ok?: string; extra?: { label: string; danger?: boolean; value: string } } = {}): Promise<Record<string, string> | null> {
  return new Promise((resolve) => {
    const dlg = h('dialog.card.w-dialog') as HTMLDialogElement
    let answer: Record<string, string> | null = null
    const inputs = new Map<string, HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>()
    const rows = fields.map((f) => {
      let el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
      if (f.type === 'textarea') el = h('textarea.input.ta', { 'aria-label': f.label, maxlength: String(f.max ?? 4000), placeholder: f.placeholder ?? '', rows: '4' }) as HTMLTextAreaElement
      else if (f.type === 'select') el = h('select.input', { 'aria-label': f.label }, ...f.options.map((o) => h('option', { value: o.value }, o.label))) as HTMLSelectElement
      else if (f.type === 'text') el = h('input.input', { 'aria-label': f.label, maxlength: String(f.max ?? 300), placeholder: f.placeholder ?? '' }) as HTMLInputElement
      else el = h('input.input', { type: f.type, 'aria-label': f.label }) as HTMLInputElement
      el.value = f.value
      if ('required' in f && f.required) el.required = true
      inputs.set(f.key, el)
      return h('label.af', h('span.wk-sub', f.label), el)
    })
    const extra = opts.extra
      ? h(`button.btn${opts.extra.danger ? '.danger' : ''}`, { type: 'button', onclick: () => ((answer = { __extra: opts.extra!.value }), dlg.close()) }, opts.extra.label)
      : null
    const form = h(
      'form.add-form',
      h('h3', title),
      ...rows,
      h('div.row', extra ? h('span.grow', extra) : null, h('button.btn', { type: 'button', onclick: () => dlg.close() }, 'Cancel'), h('button.btn.primary', { type: 'submit' }, opts.ok ?? 'Save'))
    )
    form.addEventListener('submit', (e) => {
      e.preventDefault()
      answer = Object.fromEntries([...inputs].map(([k, el]) => [k, el.value]))
      dlg.close()
    })
    // Ctrl+Enter saves from a multi-line field.
    form.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault()
        ;(form as HTMLFormElement).requestSubmit()
      }
    })
    dlg.append(form)
    dlg.addEventListener('close', () => {
      dlg.remove()
      resolve(answer)
    })
    document.body.append(dlg)
    dlg.showModal()
    const first = inputs.values().next().value
    if (first instanceof HTMLInputElement || first instanceof HTMLTextAreaElement) first.select()
  })
}

/** Ask "are you sure?" for something that can't be undone. */
export async function confirmAsk(title: string, ok = 'Delete'): Promise<boolean> {
  const r = await ask(title, [], { ok })
  return r !== null
}

/** A short-lived id for items inside a widget's data. */
export const itemId = (p = 'i'): string => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

/** Copy text; true when it worked. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // Fallback for when the page isn't focused.
    const ta = h('textarea', { style: 'position:fixed;left:-9999px;top:0' }) as HTMLTextAreaElement
    ta.value = text
    document.body.append(ta)
    ta.select()
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
  }
}
