// Settings UI building blocks. Every control writes straight to settings, so changes apply live.
import { vx } from '../../common/vx'
import { h, syncRange, throttleFrame } from '../../common/dom'
import { getPath } from '@shared/settings'
import { isHex, normalizeHex } from '@shared/color'
import { ACCENT_SWATCHES } from '@shared/defaults'
import type { Settings } from '@shared/types'

export const ctx: { settings: Settings } = { settings: null as unknown as Settings }

export const get = <T = unknown>(path: string): T => getPath(ctx.settings, path) as T
export const set = (path: string, value: unknown) => vx.invoke('settings.set', path, value)
const setThrottled = new Map<string, (v: unknown) => void>()
/** Rate-limited writer for sliders and color drags (one write per frame). */
export const setLive = (path: string, value: unknown) => {
  if (!setThrottled.has(path)) setThrottled.set(path, throttleFrame((v: unknown) => void set(path, v)))
  setThrottled.get(path)!(value)
}

export function row(label: string, control: HTMLElement | null, opts: { key?: string; help?: string; stack?: boolean } = {}): HTMLElement {
  return h(
    `div.row${opts.stack ? '.stack' : ''}`,
    { dataset: opts.key ? { key: opts.key } : undefined },
    h('div.label', h('div', label), opts.help ? h('div.help', opts.help) : null),
    control
  )
}

export function group(title: string, key: string, ...children: (HTMLElement | null)[]): HTMLElement {
  return h('section.group', { dataset: { key } }, h('h3', title), h('div.card.rows', ...children))
}

export function toggle(path: string, opts: { onChange?: (v: boolean) => void; invert?: boolean } = {}): HTMLElement {
  const cur = !!get(path)
  const input = h('input', { type: 'checkbox', checked: opts.invert ? !cur : cur, role: 'switch' }) as HTMLInputElement
  input.addEventListener('change', () => {
    const v = opts.invert ? !input.checked : input.checked
    void set(path, v)
    opts.onChange?.(v)
  })
  return h('label.toggle', input, h('span'))
}

export function segmented<T extends string | number>(path: string, options: { value: T; label: string }[], onChange?: (v: T) => void): HTMLElement {
  const cur = get<T>(path)
  const el = h('div.seg', { role: 'radiogroup' })
  for (const o of options) {
    el.append(
      h(`button${o.value === cur ? '.on' : ''}`, {
        role: 'radio',
        'aria-checked': String(o.value === cur),
        onclick: () => {
          void set(path, o.value)
          onChange?.(o.value)
        }
      }, o.label)
    )
  }
  return el
}

export function select<T extends string>(path: string, options: { value: T; label: string }[], onChange?: (v: T) => void): HTMLElement {
  const s = h('select.input', ...options.map((o) => h('option', { value: o.value }, o.label))) as HTMLSelectElement
  s.value = String(get(path))
  s.addEventListener('change', () => {
    void set(path, s.value)
    onChange?.(s.value as T)
  })
  return s
}

export function slider(
  path: string,
  min: number,
  max: number,
  step: number,
  fmt: (v: number) => string = String,
  opts: { transform?: (v: number) => number; onRelease?: boolean } = {}
): HTMLElement {
  const input = h('input', { type: 'range', min: String(min), max: String(max), step: String(step) }) as HTMLInputElement
  input.value = String(get<number>(path))
  const out = h('span.val', fmt(Number(input.value)))
  syncRange(input)
  const commit = () => {
    const v = Number(input.value)
    setLive(path, opts.transform ? opts.transform(v) : v)
  }
  input.addEventListener('input', () => {
    syncRange(input)
    out.textContent = fmt(Number(input.value))
    // onRelease: for settings that move the slider itself (UI scale), apply only when let go.
    if (!opts.onRelease) commit()
  })
  if (opts.onRelease) input.addEventListener('change', commit)
  return h('div.slider', input, out)
}

export function textInput(path: string, opts: { placeholder?: string; width?: string; live?: boolean; validate?: (v: string) => boolean } = {}): HTMLInputElement {
  const i = h('input.input', { value: String(get(path) ?? ''), placeholder: opts.placeholder ?? '', style: opts.width ? `width:${opts.width}` : '' }) as HTMLInputElement
  const commit = () => {
    if (opts.validate && !opts.validate(i.value)) {
      i.style.borderColor = '#B3261E'
      return
    }
    i.style.borderColor = ''
    void set(path, i.value)
  }
  i.addEventListener(opts.live ? 'input' : 'change', commit)
  return i
}

/** Color picker: swatch list + native picker + hex field. */
export function colorPicker(value: string, onPick: (hex: string) => void, opts: { swatches?: boolean } = {}): HTMLElement {
  const wrap = h('div.colorpick')
  const native = h('input', { type: 'color', value: value.toLowerCase(), title: 'Custom color' }) as HTMLInputElement
  const hex = h('input.input.hex', { value, maxlength: '7', spellcheck: 'false', 'aria-label': 'Hex color' }) as HTMLInputElement
  const pick = (c: string, live = false) => {
    const n = normalizeHex(c)
    hex.value = n
    native.value = n.toLowerCase()
    wrap.querySelectorAll('.sw').forEach((s) => s.classList.toggle('on', (s as HTMLElement).dataset.c === n))
    if (live) throttled(n)
    else onPick(n)
  }
  const throttled = throttleFrame(onPick)
  if (opts.swatches !== false) {
    const sw = h('div.swatches')
    for (const c of ACCENT_SWATCHES) sw.append(h(`button.sw${c === normalizeHex(value) ? '.on' : ''}`, { title: c, 'aria-label': c, dataset: { c }, style: `background:${c}`, onclick: () => pick(c) }))
    wrap.append(sw)
  }
  native.addEventListener('input', () => pick(native.value, true))
  hex.addEventListener('change', () => {
    if (isHex(hex.value.startsWith('#') ? hex.value : '#' + hex.value)) pick(hex.value.startsWith('#') ? hex.value : '#' + hex.value)
    else hex.value = value
  })
  wrap.append(h('label.native', native), hex)
  return wrap
}

export function button(label: string, onclick: () => unknown, cls = ''): HTMLElement {
  return h(`button.btn${cls ? '.' + cls.split(' ').join('.') : ''}`, { onclick }, label)
}

export function toast(msg: string): void {
  const t = h('div.toast', msg)
  document.body.append(t)
  setTimeout(() => t.classList.add('out'), 2200)
  setTimeout(() => t.remove(), 2600)
}

export async function prompt(title: string, value = ''): Promise<string | null> {
  return new Promise((resolve) => {
    const input = h('input.input', { value, style: 'width:100%' }) as HTMLInputElement
    const dlg = h('dialog.card.dlg') as HTMLDialogElement
    const form = h(
      'form',
      h('h3', title),
      input,
      h('div.dlg-actions', h('button.btn', { type: 'button', onclick: () => (dlg.close(), resolve(null)) }, 'Cancel'), h('button.btn.primary', { type: 'submit' }, 'OK'))
    )
    form.addEventListener('submit', (e) => {
      e.preventDefault()
      dlg.close()
      resolve(input.value.trim() || null)
    })
    dlg.append(form)
    dlg.addEventListener('close', () => setTimeout(() => dlg.remove(), 0))
    document.body.append(dlg)
    dlg.showModal()
    input.select()
  })
}

export async function confirmDlg(title: string, message: string, ok = 'OK', danger = false): Promise<boolean> {
  return new Promise((resolve) => {
    const dlg = h('dialog.card.dlg') as HTMLDialogElement
    dlg.append(
      h('h3', title),
      h('p.muted', message),
      h('div.dlg-actions', h('button.btn', { onclick: () => (dlg.close(), resolve(false)) }, 'Cancel'), h(`button.btn.${danger ? 'danger' : 'primary'}`, { onclick: () => (dlg.close(), resolve(true)) }, ok))
    )
    dlg.addEventListener('close', () => setTimeout(() => dlg.remove(), 0))
    document.body.append(dlg)
    dlg.showModal()
  })
}
