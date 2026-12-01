// Forms generated from a widget's settings schema. Every field type has one control; changes are
// reported right away (the board previews them live) and values are validated against the schema
// before they're saved.
import { h, syncRange } from '../../../common/dom'
import { icons } from '../../../common/icons'
import { vx } from '../../../common/vx'
import { coerceField, fieldVisible, type Field } from '@shared/widgets/schema'

type Values = Record<string, unknown>
let uidN = 0
const fid = () => `wf${++uidN}`

/** A labelled row: label (+ help) on the left or above, control on the right or below. */
export function fieldRow(label: string, control: HTMLElement, opts: { help?: string; stack?: boolean; id?: string } = {}): HTMLElement {
  const lab = h('label.fl', { for: opts.id }, label)
  return h(`div.frow${opts.stack ? '.stack' : ''}`, h('div.flabel', lab, opts.help ? h('div.fhelp', opts.help) : null), control)
}

export function segmented<T extends string | number>(value: T, options: { value: T; label: string; title?: string }[], onPick: (v: T) => void, label: string): HTMLElement {
  const el = h('div.seg', { role: 'radiogroup', 'aria-label': label })
  const draw = (cur: T) => {
    el.replaceChildren(
      ...options.map((o) =>
        h(
          `button${o.value === cur ? '.on' : ''}`,
          {
            type: 'button',
            role: 'radio',
            title: o.title,
            'aria-checked': String(o.value === cur),
            onclick: () => {
              draw(o.value)
              onPick(o.value)
            }
          },
          o.label
        )
      )
    )
  }
  draw(value)
  return el
}

export function switchEl(on: boolean, onChange: (v: boolean) => void, label: string, id?: string): HTMLElement {
  const input = h('input', { type: 'checkbox', checked: on, role: 'switch', id, 'aria-label': label }) as HTMLInputElement
  input.addEventListener('change', () => onChange(input.checked))
  return h('span.toggle', input, h('span'))
}

export function sliderEl(value: number, min: number, max: number, step: number, fmt: (v: number) => string, onInput: (v: number) => void, label: string, id?: string): HTMLElement {
  const input = h('input', { type: 'range', min: String(min), max: String(max), step: String(step), id, 'aria-label': label }) as HTMLInputElement
  input.value = String(value)
  const out = h('span.val', fmt(value))
  syncRange(input)
  input.addEventListener('input', () => {
    syncRange(input)
    out.textContent = fmt(Number(input.value))
    onInput(Number(input.value))
  })
  return h('div.fslider', input, out)
}

/** Accent picker: inherit (role system) or accent 1–3. */
export function accentEl(value: unknown, onPick: (v: 'inherit' | 1 | 2 | 3) => void, label: string): HTMLElement {
  const el = h('div.accents', { role: 'radiogroup', 'aria-label': label })
  const opts: ('inherit' | 1 | 2 | 3)[] = ['inherit', 1, 2, 3]
  const draw = (cur: unknown) =>
    el.replaceChildren(
      ...opts.map((o) =>
        h(
          `button.acc${o === cur ? '.on' : ''}`,
          {
            type: 'button',
            role: 'radio',
            'aria-checked': String(o === cur),
            title: o === 'inherit' ? 'Follow the accent roles' : `Accent ${o}`,
            'aria-label': o === 'inherit' ? 'Follow the accent roles' : `Accent ${o}`,
            style: o === 'inherit' ? '' : `--c: var(--accent-${o})`,
            onclick: () => {
              draw(o)
              onPick(o)
            }
          },
          o === 'inherit' ? 'Auto' : ''
        )
      )
    )
  draw(value ?? 'inherit')
  return el
}

/** One control for one schema field. `set` receives the coerced value. */
function control(f: Field, value: unknown, set: (v: unknown) => void, id: string, ctx: FormContext): HTMLElement {
  switch (f.type) {
    case 'date': {
      const i = h('input.input', { id, type: f.time ? 'datetime-local' : 'date', value: String(value ?? '') }) as HTMLInputElement
      i.addEventListener('change', () => set(coerceField(f, i.value.slice(0, 16))))
      return i
    }
    case 'secret':
      return secretEl(f.key, f.label, f.placeholder ?? 'Paste the key', id, ctx.instanceId)
    case 'text':
    case 'url': {
      const i = h('input.input', { id, type: f.type === 'url' ? 'url' : 'text', value: String(value ?? ''), placeholder: f.placeholder ?? '', maxlength: f.type === 'text' ? String(f.max ?? 500) : '4000', spellcheck: 'false' }) as HTMLInputElement
      i.addEventListener('input', () => {
        const ok = f.type !== 'url' || coerceField(f, i.value) === i.value.trim() || i.value.trim() === ''
        i.classList.toggle('bad', !ok)
        i.setAttribute('aria-invalid', String(!ok))
        if (ok) set(coerceField(f, i.value))
      })
      return i
    }
    case 'code': {
      // A plain code box: monospace, no spellcheck, Tab indents (Shift+Tab outdents), Esc leaves it.
      const t = h('textarea.input.code', { id, rows: '12', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', wrap: 'off', maxlength: String(f.max ?? 100_000), 'aria-label': f.label, dataset: { lang: f.lang } }) as HTMLTextAreaElement
      t.value = String(value ?? '')
      t.addEventListener('input', () => set(coerceField(f, t.value)))
      t.addEventListener('keydown', (e) => {
        if (e.key !== 'Tab' || e.ctrlKey || e.altKey) return
        e.preventDefault()
        const a = t.selectionStart
        const b = t.selectionEnd
        const lineStart = t.value.lastIndexOf('\n', a - 1) + 1
        if (e.shiftKey) {
          if (t.value.slice(lineStart, lineStart + 2) === '  ') {
            t.setRangeText('', lineStart, lineStart + 2, 'preserve')
            t.setSelectionRange(Math.max(lineStart, a - 2), Math.max(lineStart, b - 2))
          }
        } else t.setRangeText('  ', a, b, 'end')
        set(coerceField(f, t.value))
      })
      return t
    }
    case 'textarea': {
      const t = h('textarea.input', { id, placeholder: f.placeholder ?? '', rows: '4', maxlength: String(f.max ?? 100_000) }) as HTMLTextAreaElement
      t.value = String(value ?? '')
      t.addEventListener('input', () => set(coerceField(f, t.value)))
      return t
    }
    case 'number': {
      const i = h('input.input.num', { id, type: 'number', min: String(f.min), max: String(f.max), step: String(f.step ?? 1), value: String(value) }) as HTMLInputElement
      i.addEventListener('change', () => {
        const v = coerceField(f, i.value) as number
        i.value = String(v)
        set(v)
      })
      return h('div.inline', i, f.unit ? h('span.unit', f.unit) : null)
    }
    case 'slider':
      return sliderEl(Number(value), f.min, f.max, f.step ?? 1, (v) => `${v}${f.unit ?? ''}`, (v) => set(coerceField(f, v)), f.label, id)
    case 'toggle':
      return switchEl(value === true, (v) => set(v), f.label, id)
    case 'select':
      if (f.options.length <= 3 && f.options.every((o) => o.label.length <= 12)) return segmented(String(value), f.options, (v) => set(v), f.label)
      {
        const s = h('select.input', { id }, ...f.options.map((o) => h('option', { value: o.value }, o.label))) as HTMLSelectElement
        s.value = String(value)
        s.addEventListener('change', () => set(coerceField(f, s.value)))
        return s
      }
    case 'accent':
      return accentEl(value, (v) => set(v), f.label)
    case 'color': {
      const hex = String(value || f.default)
      const native = h('input', { type: 'color', value: hex.toLowerCase(), id, 'aria-label': f.label }) as HTMLInputElement
      const text = h('input.input.hex', { value: hex, maxlength: '7', spellcheck: 'false', 'aria-label': `${f.label} (hex)` }) as HTMLInputElement
      native.addEventListener('input', () => {
        text.value = native.value.toUpperCase()
        set(coerceField(f, native.value))
      })
      text.addEventListener('change', () => {
        const v = coerceField(f, text.value.startsWith('#') ? text.value : `#${text.value}`) as string
        text.value = v
        native.value = v.toLowerCase()
        set(v)
      })
      return h('div.inline', h('label.colorwell', native), text)
    }
    case 'file': {
      const name = h('span.fname', value ? 'Image chosen' : 'No image')
      const clear = h('button.btn.small.ghost', { type: 'button', hidden: !value }, 'Remove')
      const pick = h('button.btn.small', { type: 'button', id }, 'Choose image…')
      pick.addEventListener('click', async () => {
        try {
          const file = await vx.invoke('background.pickImage')
          if (!file) return
          set(coerceField(f, file))
          name.textContent = 'Image chosen'
          clear.hidden = false
        } catch (err) {
          name.textContent = err instanceof Error ? err.message : 'Couldn’t use that image'
        }
      })
      clear.addEventListener('click', () => {
        set('')
        name.textContent = 'No image'
        clear.hidden = true
      })
      return h('div.inline', pick, clear, name)
    }
    case 'folder': {
      const name = h('span.fname', value ? 'Photos chosen' : 'No photos')
      const pick = h('button.btn.small', { type: 'button', id }, value ? 'Choose another folder…' : 'Choose folder…')
      if (value) void vx.invoke('wimage.list', String(value)).then((l) => (name.textContent = l.length === 1 ? '1 photo' : `${l.length} photos`), () => undefined)
      pick.addEventListener('click', async () => {
        try {
          name.textContent = 'Copying…'
          const r = await vx.invoke('wimage.pickFolder')
          if (!r) {
            name.textContent = value ? 'Photos chosen' : 'No photos'
            return
          }
          set(coerceField(f, r.set))
          name.textContent = r.count === 1 ? '1 photo' : `${r.count} photos`
          pick.textContent = 'Choose another folder…'
        } catch (err) {
          name.textContent = err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : 'Couldn’t use that folder'
        }
      })
      return h('div.inline', pick, name)
    }
    case 'list':
      return listEditor(f, Array.isArray(value) ? (value as Values[]) : [], set)
  }
}

export interface FormContext {
  /** The widget being edited (needed by key fields). */
  instanceId?: string
}

/**
 * A key field. The key goes straight to main, encrypted there; the page never gets it back, so the
 * field only shows whether one is saved.
 */
function secretEl(name: string, label: string, placeholder: string, id: string, instanceId: string | undefined): HTMLElement {
  const input = h('input.input', { id, type: 'password', placeholder, autocomplete: 'off', spellcheck: 'false', maxlength: '4096', 'aria-label': label }) as HTMLInputElement
  const status = h('span.fname', { role: 'status' }, 'Checking…')
  const save = h('button.btn.small', { type: 'button', disabled: true }, 'Save key') as HTMLButtonElement
  const remove = h('button.btn.small.ghost', { type: 'button', hidden: true }, 'Remove')
  const show = (saved: boolean, note?: string) => {
    status.textContent = note ?? (saved ? 'Saved, encrypted on this device' : 'No key saved')
    remove.hidden = !saved
    input.placeholder = saved ? 'Paste a new key to replace it' : placeholder
  }
  const put = async (value: string | null) => {
    if (!instanceId) return
    try {
      await vx.invoke('wsecret.set', instanceId, name, value)
      input.value = ''
      save.disabled = true
      show(value !== null)
    } catch (err) {
      show(false, err instanceof Error ? err.message.replace(/^.*Error: /, '') : 'Couldn’t save the key')
    }
  }
  input.addEventListener('input', () => (save.disabled = !input.value.trim()))
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && input.value.trim()) void put(input.value.trim())
  })
  save.addEventListener('click', () => void put(input.value.trim()))
  remove.addEventListener('click', () => void put(null))
  if (!instanceId) {
    show(false, 'Add the widget to a board first')
    input.disabled = true
  } else {
    vx.invoke('wsecret.names', instanceId)
      .then((r) => {
        if (!r.encryption) {
          show(false, 'Windows encryption isn’t available, so keys can’t be saved')
          input.disabled = true
        } else show(r.names.includes(name))
      })
      .catch(() => show(false))
  }
  return h('div.fsecret', input, h('div.inline', save, remove, status))
}

/** Rows of sub-forms with add, remove and move up/down. */
function listEditor(f: Extract<Field, { type: 'list' }>, value: Values[], set: (v: unknown) => void): HTMLElement {
  let rows = value.map((r) => ({ ...r, id: typeof r.id === 'string' ? r.id : Math.random().toString(36).slice(2, 10) }))
  const wrap = h('div.flist')
  const commit = () => set(coerceField(f, rows))
  const draw = () => {
    wrap.replaceChildren()
    rows.forEach((row, i) => {
      const body = form(f.item, row, (vals) => {
        rows[i] = { ...vals, id: row.id }
        commit()
      })
      const tools = h(
        'div.ftools',
        h('span.fidx', `${f.itemLabel ?? 'Item'} ${i + 1}`),
        h('button.icon-btn', { type: 'button', title: 'Move up', 'aria-label': 'Move up', disabled: i === 0, html: icons.chevronUp, onclick: () => ((rows = swap(rows, i, i - 1)), commit(), draw()) }),
        h('button.icon-btn', { type: 'button', title: 'Move down', 'aria-label': 'Move down', disabled: i === rows.length - 1, html: icons.chevronDown, onclick: () => ((rows = swap(rows, i, i + 1)), commit(), draw()) }),
        h('button.icon-btn', { type: 'button', title: 'Remove', 'aria-label': `Remove ${f.itemLabel ?? 'item'} ${i + 1}`, html: icons.trash, onclick: () => ((rows = rows.filter((_, j) => j !== i)), commit(), draw()) })
      )
      wrap.append(h('div.fitem', tools, body))
    })
    const full = rows.length >= (f.maxItems ?? 200)
    wrap.append(
      h(
        'button.btn.small',
        {
          type: 'button',
          disabled: full,
          onclick: () => {
            const fresh: Values = { id: Math.random().toString(36).slice(2, 10) }
            for (const it of f.item) fresh[it.key] = structuredClone(it.default)
            rows = [...rows, fresh as Values & { id: string }]
            commit()
            draw()
          }
        },
        `Add ${(f.itemLabel ?? 'item').toLowerCase()}`
      )
    )
  }
  draw()
  return wrap
}

const swap = <T,>(a: T[], i: number, j: number): T[] => {
  const b = [...a]
  ;[b[i], b[j]] = [b[j], b[i]]
  return b
}

/**
 * A whole form for a schema. `onChange(values, key)` fires on every change with all values; fields
 * with `showIf` appear and disappear as the values they depend on change.
 */
export function form(schema: Field[], values: Values, onChange: (values: Values, key: string) => void, ctx: FormContext = {}): HTMLElement {
  const el = h('div.fform')
  let cur = { ...values }
  const rows = new Map<string, HTMLElement>()
  for (const f of schema) {
    const id = fid()
    const ctl = control(f, cur[f.key], (v) => {
      cur = { ...cur, [f.key]: v }
      onChange(cur, f.key)
      refresh()
    }, id, ctx)
    const stack = f.type === 'secret' || f.type === 'textarea' || f.type === 'list' || f.type === 'text' || f.type === 'url' || f.type === 'slider'
    const row = fieldRow(f.label, ctl, { help: f.help, stack, id })
    rows.set(f.key, row)
    el.append(row)
  }
  const refresh = () => {
    for (const f of schema) rows.get(f.key)!.hidden = !fieldVisible(f, cur)
  }
  refresh()
  return el
}
