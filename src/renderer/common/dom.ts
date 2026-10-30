// Tiny DOM helpers. h('div.card#x', {onclick}, children)
type Child = Node | string | number | null | undefined | false | Child[]
type Props = Record<string, unknown> & { style?: Partial<CSSStyleDeclaration> | string; dataset?: Record<string, string> }

export function h<K extends keyof HTMLElementTagNameMap>(sel: K | `${K}.${string}` | `${K}#${string}` | string, props?: Props | Child, ...children: Child[]): HTMLElement {
  const m = sel.match(/^([a-z0-9-]+)?((?:[.#][\w-]+)*)$/i)
  const tag = m?.[1] || 'div'
  const el = document.createElement(tag)
  for (const part of (m?.[2] ?? '').match(/[.#][\w-]+/g) ?? []) {
    if (part[0] === '.') el.classList.add(part.slice(1))
    else el.id = part.slice(1)
  }
  if (props && (typeof props !== 'object' || props instanceof Node || Array.isArray(props))) {
    children.unshift(props as Child)
  } else if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue
      if (k === 'style') {
        if (typeof v === 'string') el.setAttribute('style', v)
        else Object.assign(el.style, v)
      } else if (k === 'dataset') Object.assign(el.dataset, v)
      else if (k === 'class') el.className += ' ' + String(v)
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as EventListener)
      else if (k === 'html') el.innerHTML = String(v)
      else if (k in el && typeof v !== 'string') (el as unknown as Record<string, unknown>)[k] = v
      else el.setAttribute(k, v === true ? '' : String(v))
    }
  }
  append(el, children)
  return el
}

function append(el: Node, children: Child[]): void {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue
    if (Array.isArray(c)) append(el, c)
    else el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)))
  }
}

export function svg(markup: string): SVGElement {
  const t = document.createElement('template')
  t.innerHTML = markup.trim()
  return t.content.firstElementChild as SVGElement
}

export const $ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T | null
export const $$ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => [...root.querySelectorAll(sel)] as T[]

export function clear(el: Element): void {
  while (el.firstChild) el.removeChild(el.firstChild)
}

export function debounce<A extends unknown[]>(fn: (...a: A) => void, ms: number): (...a: A) => void {
  let t: ReturnType<typeof setTimeout> | undefined
  return (...a: A) => {
    clearTimeout(t)
    t = setTimeout(() => fn(...a), ms)
  }
}

export function throttleFrame<A extends unknown[]>(fn: (...a: A) => void): (...a: A) => void {
  let queued: A | null = null
  return (...a: A) => {
    if (queued) {
      queued = a
      return
    }
    queued = a
    requestAnimationFrame(() => {
      const args = queued!
      queued = null
      fn(...args)
    })
  }
}

/** Keep a range input's filled track in sync. */
export function syncRange(input: HTMLInputElement): void {
  const min = Number(input.min || 0), max = Number(input.max || 100)
  input.style.setProperty('--fill', `${((Number(input.value) - min) / (max - min)) * 100}%`)
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}

export function relTime(ms: number): string {
  const d = Date.now() - ms
  if (d < 60_000) return 'just now'
  if (d < 3600_000) return `${Math.round(d / 60_000)} min ago`
  if (d < 86400_000) return `${Math.round(d / 3600_000)} h ago`
  return new Date(ms).toLocaleDateString()
}

export function bytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`
  return `${(n / 1024 ** 3).toFixed(2)} GB`
}
