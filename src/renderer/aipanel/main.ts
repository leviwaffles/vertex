// The AI side panel. It never talks to Gemini itself: it shows what will be sent (attachment chips),
// sends the user's message to main when they press Send, and renders the streamed answer.
// Answers are Markdown from the model, so they're untrusted: raw HTML is escaped, the result is
// sanitized with DOMPurify, links open as normal tabs, and nothing in an answer can run code.
import DOMPurify from 'dompurify'
import { Marked } from 'marked'
import { vx } from '../common/vx'
import { bootTheme, type ThemeState } from '../common/theme'
import { h, escapeHtml } from '../common/dom'
import { icons } from '../common/icons'
import { logoSvg } from '@shared/logo'
import type { AiCapture, AiContext, AiEvent, AiMessage, AiMode } from '@shared/types'
import type { AiSendRequest } from '@shared/ipc'

const app = document.getElementById('app')!
let st!: ThemeState
let accents: [string, string, string] = ['#051436', '#6C8EBF', '#D9826B']

// ---------- state ----------
let ctx: AiContext | null = null
let mode: AiMode = 'text'
let modeTouched = false
/** Attach the page to the next message (on for a new page; off after it has been sent once). */
let attach = true
let attachKey = '' // tab|page the attach flag belongs to
let capture: AiCapture | null = null
let captureKey = ''
let capturing = false
let captureError = ''
const removed = { text: false, image: false }
let banner = ''

const docKey = (c: AiContext) => `${c.tabId}|${c.url.split('#')[0]}`

// ---------- markdown ----------
const md = new Marked({ gfm: true, breaks: false, async: false })
md.use({ renderer: { html: (token) => escapeHtml(token.text) } }) // the model's raw HTML is shown, never parsed
const PURIFY = {
  FORBID_TAGS: ['style', 'img', 'picture', 'video', 'audio', 'source', 'form', 'input', 'button', 'textarea', 'select', 'iframe', 'object', 'embed', 'svg', 'math', 'link', 'meta', 'base'],
  FORBID_ATTR: ['style', 'class', 'id', 'srcset', 'target'],
  ALLOW_DATA_ATTR: false
}

function renderMarkdown(text: string): DocumentFragment {
  const html = DOMPurify.sanitize(md.parse(text) as string, PURIFY)
  const t = document.createElement('template')
  t.innerHTML = html
  for (const pre of t.content.querySelectorAll('pre')) {
    const code = pre.querySelector('code')
    const lang = /language-([\w+#-]+)/.exec(code?.getAttribute('class') ?? '')?.[1]
    const wrap = h('div.code')
    pre.replaceWith(wrap)
    wrap.append(pre)
    if (lang) wrap.append(h('span.lang', lang))
    const btn = h('button.copy', { type: 'button' }, 'Copy') as HTMLButtonElement
    btn.addEventListener('click', () => {
      void vx.invoke('ai.copy', code?.textContent ?? pre.textContent ?? '')
      btn.textContent = 'Copied'
      setTimeout(() => (btn.textContent = 'Copy'), 1400)
    })
    wrap.append(btn)
  }
  return t.content
}

// Links in answers open as normal tabs (http/https only); nothing navigates the panel itself.
document.addEventListener('click', (e) => {
  const a = (e.target as Element).closest?.('a[href]') as HTMLAnchorElement | null
  if (!a) return
  e.preventDefault()
  const href = a.getAttribute('href') ?? ''
  if (/^https?:\/\//i.test(href)) void vx.invoke('ai.openLink', href)
})

// ---------- skeleton ----------
const modelLabel = h('span.model')
const keyPick = h('select.keypick', { title: 'API key in use', 'aria-label': 'API key in use' }) as HTMLSelectElement
keyPick.addEventListener('change', () => void vx.invoke('ai.key.select', keyPick.value))
const siteBtn = h('button.icon-btn', { html: icons.eyeOff, 'aria-label': 'Never send this site to AI' }) as HTMLButtonElement
const newBtn = h('button.icon-btn', { html: icons.newChat, title: 'New chat', 'aria-label': 'New chat' }) as HTMLButtonElement
const settingsBtn = h('button.icon-btn', { html: icons.settings, title: 'AI settings', 'aria-label': 'AI settings' })
const closeBtn = h('button.icon-btn', { html: icons.close, title: 'Close panel (Ctrl+Shift+A)', 'aria-label': 'Close AI panel' })
const head = h('div.head', h('div.title', h('span', { html: icons.sparkle }), h('span', 'AI'), modelLabel), keyPick, newBtn, siteBtn, settingsBtn, closeBtn)

const MODES: { id: AiMode; label: string; title: string }[] = [
  { id: 'text', label: 'Text', title: 'Send the page’s readable text' },
  { id: 'visual', label: 'Visual', title: 'Send a screenshot of the visible part of the page' },
  { id: 'both', label: 'Text + Visual', title: 'Send the page text and a screenshot' }
]
const modes = h('div.modes', { role: 'radiogroup', 'aria-label': 'What to send' })
const modeBtns = MODES.map((m) => {
  const b = h('button', { role: 'radio', title: m.title, type: 'button' }, m.label) as HTMLButtonElement
  b.addEventListener('click', () => setMode(m.id, true))
  modes.append(b)
  return b
})

const msgs = h('div.msgs', { 'aria-live': 'polite' })
const scroll = h('div.scroll', msgs)
const chips = h('div.chips')
const bannerEl = h('div.banner', { role: 'alert' })
const input = h('textarea', { rows: '1', placeholder: 'Ask about this page…', 'aria-label': 'Message' }) as HTMLTextAreaElement
const sendBtn = h('button.send', { type: 'button', title: 'Send (Enter)', 'aria-label': 'Send', html: icons.send }) as HTMLButtonElement
const hint = h('div.hint', h('span', 'Enter to send · Shift+Enter for a new line'), h('span.privacy', 'Nothing is sent until you press send'))
const composer = h('div.composer', bannerEl, chips, h('div.box', input, sendBtn), hint)
app.append(head, modes, scroll, composer)

// ---------- helpers ----------
const canUse = () => !!ctx && ctx.enabled && !ctx.unavailable && ctx.hasKey
const pageUsable = () => !!ctx && !ctx.noCapture && !ctx.blockedBy
const busy = () => !!ctx?.busy
const nearBottom = () => scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 60
const toBottom = () => (scroll.scrollTop = scroll.scrollHeight)
const fmt = (n: number) => n.toLocaleString('en-US')

function setMode(m: AiMode, byUser = false): void {
  if (byUser) modeTouched = true
  if (m === mode && capture) return
  mode = m
  removed.text = removed.image = false
  drawModes()
  void refreshCapture(true)
}

function drawModes(): void {
  modeBtns.forEach((b, i) => {
    const on = MODES[i].id === mode
    b.classList.toggle('on', on)
    b.setAttribute('aria-checked', String(on))
    b.disabled = !canUse()
  })
}

// ---------- capture (local only: fills the chips) ----------
let captureTimer: ReturnType<typeof setTimeout> | undefined
async function refreshCapture(now = false): Promise<void> {
  clearTimeout(captureTimer)
  if (!now) {
    captureTimer = setTimeout(() => void refreshCapture(true), 350)
    return
  }
  if (!ctx || !canUse() || !attach || !pageUsable()) {
    capture = null
    captureKey = ''
    drawChips()
    return
  }
  const key = `${docKey(ctx)}|${mode}`
  if (key === captureKey && capture) return drawChips()
  captureKey = key
  capturing = true
  captureError = ''
  drawChips()
  const r = await vx.invoke('ai.capture', mode).catch((e: Error) => ({ error: e.message }))
  if (captureKey !== key) return // superseded by a newer capture
  capturing = false
  if ('error' in r) {
    capture = null
    captureError = r.error
  } else capture = r
  drawChips()
}

function preview(src: string, caption: string, onRemove?: () => void): void {
  const close = () => box.remove()
  const fig = h(
    'figure',
    h('img', { src, alt: 'Screenshot preview' }),
    h('figcaption', h('span', caption), h('span', onRemove ? h('button.btn.small', { onclick: () => (onRemove(), close()) }, 'Remove from message') : null, ' ', h('button.btn.small', { onclick: close }, 'Close')))
  )
  fig.addEventListener('click', (e) => e.stopPropagation())
  const box = h('div.lightbox', { onclick: close }, fig)
  document.body.append(box)
}

function chip(icon: string, label: string, onRemove?: () => void, cls = ''): HTMLElement {
  const el = h(`div.chip${cls}`, h('span', { html: icon, style: 'display:contents' }), h('span.lbl', label))
  if (onRemove) el.append(h('button.x', { type: 'button', title: 'Don’t send this', 'aria-label': `Remove ${label}`, html: icons.close, onclick: onRemove }))
  return el
}

function drawChips(): void {
  const before = chipsKey
  chips.replaceChildren()
  // Same chips as last time: redraw without the fade-in.
  queueMicrotask(() => {
    chipsKey = chips.textContent ?? ''
    chips.classList.toggle('steady', chipsKey === before)
  })
  if (!ctx || !canUse()) return
  if (ctx.noCapture) {
    chips.append(h('div.chip.warn', ctx.noCapture))
    return
  }
  if (ctx.blockedBy) {
    chips.append(h('div.chip.warn', `This site is on your never-send list (${ctx.blockedBy}), so the page isn’t attached.`))
    return
  }
  if (!attach) {
    const add = h('button.chip.add', { type: 'button', title: 'Attach this page to your next message' }, h('span', { html: icons.plus, style: 'display:contents' }), 'Attach this page')
    add.addEventListener('click', () => {
      attach = true
      removed.text = removed.image = false
      captureKey = ''
      void refreshCapture(true)
    })
    chips.append(add)
    return
  }
  if (capturing) {
    chips.append(h('div.chip.busy', mode === 'visual' ? 'Taking screenshot…' : mode === 'both' ? 'Reading page and taking screenshot…' : 'Reading page…'))
    return
  }
  if (captureError) chips.append(h('div.chip.warn', captureError))
  if (capture) {
    if (mode !== 'visual') {
      if (capture.text && !removed.text) {
        const t = capture.text
        chips.append(chip(icons.text, `Page text · ${fmt(t.words)} words${t.truncated ? ' (cut to fit)' : ''}`, () => ((removed.text = true), drawChips())))
      } else if (capture.textError) chips.append(h('div.chip.warn', capture.textError))
    }
    if (mode !== 'text') {
      if (capture.image && !removed.image) {
        const src = `data:image/jpeg;base64,${capture.image.data}`
        const img = h('img', { src, alt: 'Screenshot', title: 'Preview screenshot' })
        const remove = () => ((removed.image = true), drawChips())
        img.addEventListener('click', () => preview(src, `Screenshot · ${capture!.image!.width}×${capture!.image!.height}`, remove))
        const el = h('div.chip.img', img, h('span.lbl', 'Screenshot'))
        el.append(h('button.x', { type: 'button', title: 'Don’t send this', 'aria-label': 'Remove screenshot', html: icons.close, onclick: remove }))
        chips.append(el)
      } else if (capture.imageError) chips.append(h('div.chip.warn', capture.imageError))
    }
  }
  chips.append(
    h('button.icon-btn.refresh', {
      type: 'button',
      title: 'Capture the page again (after scrolling or changes)',
      'aria-label': 'Capture again',
      html: icons.reload,
      onclick: () => {
        captureKey = ''
        removed.text = removed.image = false
        void refreshCapture(true)
      }
    })
  )
}

// ---------- messages ----------
const ERR_TITLES: Record<string, string> = {
  nokey: 'No API key',
  badkey: 'API key not accepted',
  ratelimit: 'Rate limit reached',
  network: 'Network problem',
  blocked: 'Blocked by safety filters',
  model: 'Model not available',
  toolarge: 'Too much to send',
  slow: 'No answer',
  other: 'Something went wrong'
}

function errorBox(m: AiMessage): HTMLElement {
  const e = m.error!
  const box = h('div.err', { role: 'alert' }, h('span', { html: icons.warn, style: 'display:contents' }), h('div', h('div.t', ERR_TITLES[e.code] ?? ERR_TITLES.other), h('div', e.message)))
  if (['nokey', 'badkey', 'model'].includes(e.code)) box.lastElementChild!.append(h('button.btn.small', { onclick: () => vx.invoke('ai.panel', 'settings') }, 'Open AI settings'))
  return box
}

function sentLine(m: AiMessage): HTMLElement | null {
  const s = m.sent
  if (!s) return null
  const bits: (string | HTMLElement)[] = []
  if (s.thumb) {
    const img = h('img', { src: s.thumb, alt: 'Sent screenshot', title: 'Screenshot that was sent' })
    img.addEventListener('click', () => preview(s.thumb!, 'Screenshot that was sent (small preview)'))
    bits.push(img)
  }
  const parts: string[] = []
  if (s.words !== undefined) parts.push(`page text · ${fmt(s.words)} words${s.truncated ? ' (cut)' : ''}`)
  if (s.thumb || s.mode === 'visual') parts.push('screenshot')
  bits.push(h('span', { title: s.url ?? '' }, `Sent ${parts.join(' + ')}`))
  return h('div.sent', ...bits)
}

const msgEls = new Map<string, { el: HTMLElement; body: HTMLElement; text: string }>()

// While an answer hasn't started: after a few seconds, how long it's been (so a slow model doesn't look stuck).
const waitStart = new Map<string, number>()
let waitTimer: ReturnType<typeof setInterval> | undefined
function tickWaits(): void {
  const els = [...document.querySelectorAll<HTMLElement>('.waited')]
  for (const el of els) {
    const s = Math.round((Date.now() - (waitStart.get(el.dataset.id ?? '') ?? Date.now())) / 1000)
    el.textContent = s >= 4 ? `Thinking… ${s} s` : ''
  }
  if (els.length && !waitTimer) waitTimer = setInterval(tickWaits, 1000)
  if (!els.length && waitTimer) {
    clearInterval(waitTimer)
    waitTimer = undefined
  }
}

function renderMessage(m: AiMessage, last: boolean): HTMLElement {
  if (m.role === 'user') return h('div.msg.user', h('div.bubble', m.text), sentLine(m))
  const body = h(`div.md${m.streaming ? '.streaming' : ''}`)
  if (m.text) body.append(renderMarkdown(m.text))
  else if (m.streaming) {
    if (!waitStart.has(m.id)) waitStart.set(m.id, Date.now())
    body.append(h('span.typing', { 'aria-label': 'Thinking' }, h('i'), h('i'), h('i')), h('span.waited', { dataset: { id: m.id } }))
    // Counted once it's on the page.
    if (!waitTimer) waitTimer = setInterval(tickWaits, 1000)
  }
  const el = h(`div.msg.model${last ? '.last' : ''}`, body)
  if (m.error) el.append(errorBox(m))
  if (!m.streaming && (m.text || m.error)) {
    const actions = h('div.actions')
    if (m.text)
      actions.append(
        h('button.icon-btn', {
          title: 'Copy answer',
          'aria-label': 'Copy answer',
          html: icons.copy,
          onclick: (e: MouseEvent) => {
            void vx.invoke('ai.copy', m.text)
            const b = e.currentTarget as HTMLElement
            b.innerHTML = icons.check ?? icons.copy
            setTimeout(() => (b.innerHTML = icons.copy), 1200)
          }
        })
      )
    actions.append(
      h('button.icon-btn', {
        title: 'Regenerate',
        'aria-label': 'Regenerate answer',
        html: icons.reload,
        disabled: busy() || !canUse(),
        onclick: () => regenerate(m.id)
      })
    )
    if (m.stopped) actions.append(h('span.note', 'Stopped'))
    else if (m.timing?.first) actions.append(h('span.note.timing', { title: 'Time to the first words, and to the end of the answer' }, `${(m.timing.first / 1000).toFixed(1)} s · ${(m.timing.total / 1000).toFixed(1)} s`))
    el.append(actions)
  }
  msgEls.set(m.id, { el, body, text: m.text })
  return el
}

let shownIds = new Set<string>()
let shownTab: number | null | undefined
let chipsKey = ''

function drawMessages(): void {
  const stick = nearBottom()
  msgEls.clear()
  if (!ctx) return
  if (ctx.unavailable || !ctx.enabled) return void msgs.replaceChildren(notice(ctx.unavailable ?? 'AI features are turned off.', 'Turn AI on, or allow it in private windows, in Settings → AI.', 'Open AI settings'))
  if (!ctx.hasKey) return void msgs.replaceChildren(notice('Connect Gemini', 'The AI panel uses Google’s Gemini with your own free API key. In Settings, click “Get a key with Google”: you sign in to Google AI Studio and have one in about a minute. It’s stored encrypted on this computer and only used when you press send.', 'Get a key with Google'))
  if (!ctx.messages.length) return void msgs.replaceChildren(emptyState())
  const list = ctx.messages
  // Only messages that are new since the last draw rise in; redrawing the rest (opening the panel,
  // switching tabs, an answer finishing) must not replay their animation, which reads as a flicker.
  if (ctx.tabId !== shownTab) {
    shownTab = ctx.tabId
    shownIds = new Set(list.map((m) => m.id))
  }
  msgs.replaceChildren(
    ...list.map((m, i) => {
      const el = renderMessage(m, i === list.length - 1)
      if (shownIds.has(m.id)) el.classList.add('seen')
      return el
    })
  )
  for (const m of list) shownIds.add(m.id)
  if (stick) toBottom()
}

function notice(title: string, text: string, action: string): HTMLElement {
  const logo = h('div.logo')
  logo.innerHTML = logoSvg(accents, { size: 44 })
  return h('div.empty', logo, h('h2', title), h('p', text), h('button.btn.primary', { onclick: () => vx.invoke('ai.panel', 'settings') }, action))
}

function emptyState(): HTMLElement {
  const logo = h('div.logo')
  logo.innerHTML = logoSvg(accents, { size: 44 })
  const can = pageUsable()
  const q = (icon: string, label: string, fn: () => void) => h('button', { type: 'button', disabled: !can, onclick: fn }, h('span', { html: icon, style: 'display:contents' }), label)
  return h(
    'div.empty',
    logo,
    h('h2', 'Ask about this page'),
    h('p', can ? 'Pick a starting point, check what will be attached below, then press send.' : ctx?.noCapture ?? (ctx?.blockedBy ? 'This site is on your never-send list. You can still ask general questions.' : '')),
    h(
      'div.quick',
      q(icons.text, 'Summarize page', () => prefill('Summarize this page. Start with a one-sentence overview, then the key points.', mode === 'visual' ? 'both' : mode)),
      q(icons.image, 'Explain what I’m looking at', () => prefill('Explain what I’m looking at on this page.', 'both')),
      q(icons.sparkle, 'Ask about this page', () => prefill('', mode))
    )
  )
}

/** Quick actions fill in the message and attachments; you still press send. */
function prefill(text: string, m: AiMode): void {
  attach = true
  if (m !== mode) setMode(m, true)
  else void refreshCapture(true)
  input.value = text
  autosize()
  input.focus()
  input.setSelectionRange(input.value.length, input.value.length)
}

// ---------- sending ----------
function autosize(): void {
  input.style.height = 'auto'
  input.style.height = `${Math.min(180, input.scrollHeight)}px`
}

function drawComposer(): void {
  const usable = canUse()
  input.disabled = !usable
  input.placeholder = !usable ? 'AI isn’t set up yet' : pageUsable() ? 'Ask about this page…' : 'Ask a question…'
  if (busy()) {
    sendBtn.innerHTML = icons.square
    sendBtn.title = 'Stop'
    sendBtn.setAttribute('aria-label', 'Stop')
    sendBtn.disabled = false
  } else {
    sendBtn.innerHTML = icons.send
    sendBtn.title = 'Send (Enter)'
    sendBtn.setAttribute('aria-label', 'Send')
    sendBtn.disabled = !usable || !input.value.trim()
  }
  bannerEl.textContent = banner
  bannerEl.style.display = banner ? '' : 'none'
  newBtn.disabled = !ctx?.messages.length
  const blocked = !!ctx?.blockedBy
  siteBtn.classList.toggle('on', blocked)
  siteBtn.disabled = !ctx?.host || !usable
  siteBtn.title = blocked
    ? ctx!.blockedByHost
      ? `${ctx!.host} is never sent to AI. Click to allow it again.`
      : `Never sent: matches “${ctx!.blockedBy}”. Edit the list in Settings → AI.`
    : 'Never send this site to AI'
  modelLabel.textContent = ctx?.model ?? ''
  // Several saved keys: pick which one the panel uses (Settings › AI names and manages them).
  const ks = ctx?.keys ?? []
  keyPick.hidden = ks.length < 2
  if (ks.map((k) => k.id + k.name).join() !== keyPick.dataset.sig) {
    keyPick.dataset.sig = ks.map((k) => k.id + k.name).join()
    keyPick.replaceChildren(...ks.map((k) => h('option', { value: k.id }, k.name)))
  }
  if (ctx?.activeKey) keyPick.value = ctx.activeKey
}

async function send(): Promise<void> {
  if (!ctx || ctx.tabId === null || busy()) return
  const prompt = input.value.trim()
  if (!prompt || !canUse()) return
  const req: AiSendRequest = { tabId: ctx.tabId, mode, prompt, title: ctx.title, url: ctx.url }
  if (attach && pageUsable()) {
    if (capturing) {
      banner = 'Still capturing the page. Send again in a moment.'
      return drawComposer()
    }
    if (capture && capture.tabId === ctx.tabId) {
      req.url = capture.url
      req.title = capture.title
      if (mode !== 'visual' && capture.text && !removed.text) {
        // Quick answers send the first 21,000 characters of a long page: the model reads less before it starts.
        const cap = st?.settings.ai.speed === 'thorough' ? Infinity : 21_000
        req.text = capture.text.content.length > cap ? capture.text.content.slice(0, cap) : capture.text.content
        req.truncated = capture.text.truncated || capture.text.content.length > cap
      }
      if (mode !== 'text' && capture.image && !removed.image) req.image = capture.image.data
    }
  }
  banner = ''
  sendBtn.disabled = true
  const r = await vx.invoke('ai.send', req).catch((e: Error) => ({ ok: false as const, error: { code: 'other' as const, message: e.message } }))
  if (!r.ok) {
    banner = r.error.message
    return drawComposer()
  }
  if (ctx) ctx.busy = true
  input.value = ''
  autosize()
  // The page is now part of the conversation; attach it again only on request or for a new page.
  if (req.text !== undefined || req.image !== undefined) {
    attach = false
    capture = null
    captureKey = ''
  }
  drawChips()
  drawComposer()
  toBottom()
}

function regenerate(id: string): void {
  if (!ctx || ctx.tabId === null) return
  void vx.invoke('ai.regenerate', ctx.tabId, id).then((r) => {
    banner = r.ok ? '' : r.error.message
    drawComposer()
  })
}

input.addEventListener('input', () => {
  autosize()
  if (banner) banner = ''
  drawComposer()
})
input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    void send()
  }
})
sendBtn.addEventListener('click', () => {
  if (busy() && ctx?.tabId != null) void vx.invoke('ai.stop', ctx.tabId)
  else void send()
})
newBtn.addEventListener('click', () => {
  if (!ctx || ctx.tabId === null) return
  void vx.invoke('ai.clear', ctx.tabId)
  attach = true
  captureKey = ''
  void refreshCapture(true)
  input.focus()
})
siteBtn.addEventListener('click', () => {
  if (!ctx || ctx.tabId === null) return
  if (ctx.blockedBy && !ctx.blockedByHost) {
    banner = `This site matches “${ctx.blockedBy}” on your never-send list. Change the list in Settings → AI.`
    return drawComposer()
  }
  void vx.invoke('ai.site', ctx.tabId, !ctx.blockedBy)
})
settingsBtn.addEventListener('click', () => vx.invoke('ai.panel', 'settings'))
closeBtn.addEventListener('click', () => vx.invoke('ai.panel', 'close'))
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') document.querySelector('.lightbox')?.remove()
})

// ---------- events from main ----------
function applyContext(next: AiContext): void {
  const prevKey = ctx ? docKey(ctx) : ''
  ctx = next
  if (!modeTouched) mode = next.defaultMode
  const key = docKey(next)
  if (key !== attachKey) {
    // A different page (or tab): offer to attach it, unless this tab's chat already has it.
    attachKey = key
    const last = [...next.messages].reverse().find((m) => m.sent?.url)
    attach = !last || last.sent!.url!.split('#')[0] !== next.url.split('#')[0]
    removed.text = removed.image = false
    banner = ''
  }
  drawModes()
  drawMessages()
  drawComposer()
  if (key !== prevKey || !capture) void refreshCapture()
  else drawChips()
}

vx.on('ai', (ev: AiEvent) => {
  if (ev.type === 'context') return applyContext(ev.ctx)
  if (ev.type === 'focus') return input.focus()
  if (ev.type === 'ask') {
    // From the new tab's Ask widget: the question goes in the box; you still press Send.
    input.value = ev.text
    autosize()
    input.focus()
    input.setSelectionRange(input.value.length, input.value.length)
    return
  }
  if (!ctx || ev.tabId !== ctx.tabId) return // a background tab's answer: it shows when you switch back
  const m = ctx.messages.find((x) => x.id === ev.id)
  if (!m) return
  if (ev.type === 'delta') {
    m.text += ev.text
    scheduleStream(m)
    return
  }
  const finish = () => {
    if (ev.type === 'done') {
      m.streaming = false
      m.stopped = ev.stopped
      m.timing = ev.timing
    } else {
      m.streaming = false
      m.error = ev.error
    }
    revealed.delete(m.id)
    ctx!.busy = false
    drawMessages()
    drawComposer()
  }
  // Let the text that's still being revealed finish smoothly first (an error shows at once).
  if (ev.type === 'done' && revealing(m)) afterReveal.set(m.id, finish)
  else finish()
})

// The answer arrives in bursts; it's revealed at an even pace instead, quicker when far behind (it
// catches up in about a third of a second), on word boundaries. Reduced motion shows it at once.
const revealed = new Map<string, number>()
const afterReveal = new Map<string, () => void>()
let streamFrame = 0
const revealing = (m: AiMessage) => (revealed.get(m.id) ?? m.text.length) < m.text.length
function scheduleStream(m: AiMessage): void {
  if (streamFrame) return
  streamFrame = requestAnimationFrame(() => {
    streamFrame = 0
    const ref = msgEls.get(m.id)
    if (!ref) return drawMessages()
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('reduce-motion')
    let shown = revealed.get(m.id) ?? 0
    const left = m.text.length - shown
    if (reduce || left <= 0) shown = m.text.length
    else {
      // About 18 frames to catch up, 2 to 60 characters a frame (more only when very far behind).
      shown += Math.min(left > 2000 ? left : 60, Math.max(2, Math.ceil(left / 18)))
      const space = m.text.slice(shown, shown + 12).search(/\s/)
      shown = Math.min(m.text.length, space >= 0 ? shown + space : shown)
    }
    revealed.set(m.id, shown)
    const stick = nearBottom()
    ref.body.replaceChildren(renderMarkdown(m.text.slice(0, shown)))
    ref.text = m.text
    if (stick) toBottom()
    if (shown < m.text.length) scheduleStream(m)
    else {
      const then = afterReveal.get(m.id)
      afterReveal.delete(m.id)
      then?.()
    }
  })
}

// ---------- boot ----------
async function main(): Promise<void> {
  st = await bootTheme(
    (_s, t) => {
      accents = t.accents.accents
      if (ctx) drawMessages()
    },
    { workspace: true }
  )
  void st
  applyContext(await vx.invoke('ai.context'))
  input.focus()
}

// Open the connection while the question is being typed.
input.addEventListener('focus', () => void vx.invoke('ai.warm').catch(() => undefined))
input.addEventListener('input', () => void vx.invoke('ai.warm').catch(() => undefined), { once: true })

void main()
