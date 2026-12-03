// The AI side panel's main-process half. Every Gemini call happens here; the panel only sees results.
//
// Privacy rules enforced here (not just in the UI):
//  - Nothing is sent unless the panel sends a message the user typed or picked (no background calls).
//  - The API key is encrypted with Windows DPAPI (safeStorage) in its own file, never in settings.json,
//    never in settings exports, and never sent to any renderer.
//  - Page text and screenshots are re-checked before sending: right tab, same page, not on the
//    never-send list, not an internal page, sane sizes, real JPEG.
//  - Private windows can't use AI unless Settings → AI allows it.
import { KeyStore } from './aikeys'
import { app, clipboard, safeStorage } from 'electron'
import { GoogleGenAI, ThinkingLevel, type Content, type Part } from '@google/genai'
import {
  BLOCK_REASONS,
  MAX_IMAGE_B64,
  MAX_PAGE_TEXT,
  MAX_PROMPT,
  SYSTEM_INSTRUCTION,
  aiError,
  localError,
  classifyError,
  countWords,
  isJpegBase64,
  isStudioKey,
  looksLikeApiKey,
  matchNeverSend,
  pagePart,
  siteEntry
} from '@shared/ai'
import { uid } from '@shared/random'
import type { AiContext, AiError, AiMessage, AiMode } from '@shared/types'
import type { AiSendRequest, AiKeyStatus } from '@shared/ipc'
import { handle, send, broadcast, v } from './ipc'
import { settings } from './settings'
import { dataPath } from './store'
import { hooks } from './hooks'
import { BrowserWin } from './window'
import { capturePage, noCaptureReason, thumbnail } from './pagecapture'
import { openInternal } from './actions'

const MODES: readonly AiMode[] = ['text', 'visual', 'both']
/** Older screenshots in a conversation are dropped from requests (they cost a lot of tokens). */
const KEEP_IMAGES = 2
const MAX_MESSAGES = 60

// ---------- API keys (several can be saved; each encrypted at rest; one is in use) ----------
const keys = new KeyStore(() => dataPath('ai-keys.json'), {
  available: () => safeStorage.isEncryptionAvailable(),
  encrypt: (s) => safeStorage.encryptString(s),
  decrypt: (b) => safeStorage.decryptString(b)
}, () => dataPath('ai-key.bin'))

const readKey = (id?: string): string | null => (safeStorage.isEncryptionAvailable() ? keys.get(id) : null)
const hasKey = () => keys.list().active !== null

/** Something about the keys changed: Settings and every AI panel redraw. */
function keysChanged(): void {
  broadcast('aiKey', keyStatus())
  pushAll()
}

function saveKey(key: string, name?: string): { ok: boolean; message: string } {
  if (!looksLikeApiKey(key)) return { ok: false, message: 'That doesn’t look like a Gemini API key. Copy it again from Google AI Studio.' }
  const r = keys.add(key, name)
  if (r.ok) keysChanged()
  return r
}

const AI_STUDIO_KEYS = 'https://aistudio.google.com/apikey'
/** How long after clicking "Get a key with Google" Settings may check the clipboard for the new key. */
const CONNECT_WINDOW = 15 * 60_000
let connectUntil = 0
const keyStatus = (): AiKeyStatus => {
  const l = keys.list()
  return { set: l.active !== null, encryption: safeStorage.isEncryptionAvailable(), active: l.active, keys: l.keys }
}

function client(apiKey: string): GoogleGenAI {
  // Tests point this at a local mock server; release builds always talk to Google.
  const baseUrl = !app.isPackaged ? process.env.VERTEX_GEMINI_BASE_URL : undefined
  return new GoogleGenAI({ apiKey, httpOptions: { timeout: 120_000, ...(baseUrl ? { baseUrl } : {}) } })
}

// ---------- conversations, one per tab ----------
interface Chat {
  messages: AiMessage[]
  /** The exact request parts behind each user message (page text, screenshot, prompt). */
  parts: Map<string, Part[]>
  abort?: AbortController
  busy: boolean
}
const chats = new Map<number, Chat>()

function chatFor(tabId: number): Chat {
  let c = chats.get(tabId)
  if (!c) chats.set(tabId, (c = { messages: [], parts: new Map(), busy: false }))
  return c
}

/** The view a panel shows of a chat (without request parts). */
const viewOf = (c: Chat | undefined): AiMessage[] => (c ? c.messages.map((m) => ({ ...m })) : [])

function context(win: BrowserWin): AiContext {
  const s = settings.value.ai
  const tab = win.active
  const url = tab?.url ?? ''
  const blockedBy = /^https?:/.test(url) ? matchNeverSend(url, s.neverSend) : null
  const chat = tab ? chats.get(tab.id) : undefined
  return {
    enabled: s.enabled,
    unavailable: !s.enabled ? 'AI features are turned off.' : win.isPrivate && !s.allowPrivate ? 'AI is off in private windows.' : undefined,
    hasKey: hasKey(),
    keys: keys.list().keys.map((k) => ({ id: k.id, name: k.name })),
    activeKey: keys.list().active,
    model: s.model,
    defaultMode: s.defaultMode,
    tabId: tab?.id ?? null,
    title: tab?.title ?? '',
    url,
    noCapture: noCaptureReason(tab),
    blockedBy: blockedBy ?? undefined,
    blockedByHost: !!blockedBy && blockedBy === siteEntry(url),
    host: siteEntry(url) ?? '',
    messages: viewOf(chat),
    busy: !!chat?.busy
  }
}

// Only push a new context when something the panel shows changed (window state pushes are frequent).
const lastSig = new WeakMap<BrowserWin, string>()
function pushContext(win: BrowserWin, force = false): void {
  const wc = win.aiView?.webContents
  if (!wc || wc.isDestroyed()) return
  const ctx = context(win)
  const sig = JSON.stringify([ctx.tabId, ctx.url, ctx.title, ctx.noCapture, ctx.blockedBy, ctx.hasKey, ctx.enabled, ctx.unavailable, ctx.model, ctx.defaultMode, ctx.busy, ctx.messages.map((m) => [m.id, m.streaming, !!m.error, m.stopped])])
  if (!force && lastSig.get(win) === sig) return
  lastSig.set(win, sig)
  send(wc, 'ai', { type: 'context', ctx })
}

function panelFor(tabId: number): Electron.WebContents | null {
  const found = BrowserWin.findTab(tabId)
  const wc = found?.win.aiView?.webContents
  return wc && !wc.isDestroyed() ? wc : null
}

function pushAll(): void {
  for (const w of BrowserWin.all) pushContext(w, true)
}

// ---------- requests ----------
/** Stop waiting when nothing arrives: before the first part of an answer, and between parts. Tests can shorten them. */
const testStall = !app.isPackaged ? Number(process.env.VERTEX_AI_STALL_MS) || 0 : 0
const STALL_FIRST_MS = testStall || 90_000
const STALL_NEXT_MS = testStall || 45_000
/** Request history: alternating turns, failed exchanges left out, only the newest screenshots kept. */
function buildContents(chat: Chat, uptoId: string): Content[] {
  const out: Content[] = []
  const msgs = chat.messages
  const end = msgs.findIndex((m) => m.id === uptoId)
  const list = end < 0 ? msgs : msgs.slice(0, end)
  let imagesLeft = KEEP_IMAGES
  const pairs: Content[][] = []
  for (let i = 0; i < list.length; i++) {
    const m = list[i]
    if (m.role !== 'user') continue
    const reply = list[i + 1]
    const userParts = chat.parts.get(m.id) ?? [{ text: m.text }]
    if (reply && reply.role === 'model') {
      if (reply.error && !reply.text) continue // the exchange failed: don't replay it
      pairs.push([{ role: 'user', parts: userParts }, { role: 'model', parts: [{ text: reply.text || '(no answer)' }] }])
    } else pairs.push([{ role: 'user', parts: userParts }])
  }
  // Walk newest first to decide which screenshots stay.
  for (let p = pairs.length - 1; p >= 0; p--) {
    const user = pairs[p][0]
    user.parts = (user.parts ?? []).map((part) => {
      if (!part.inlineData) return part
      if (imagesLeft > 0) {
        imagesLeft--
        return part
      }
      return { text: '[An earlier screenshot of the page was attached here.]' }
    })
  }
  for (const pr of pairs) out.push(...pr)
  return out
}

/** The thinking level each model accepts for quick answers: MINIMAL, else LOW, else none (older models). */
const quickLevel = new Map<string, ThinkingLevel | null>()

/** Open the connection to Gemini ahead of the question (it saves the handshake on the first answer). */
let warmUntil = 0
export function warmAi(): void {
  const key = readKey()
  if (!key || Date.now() < warmUntil) return
  warmUntil = Date.now() + 60_000
  void client(key).models.get({ model: settings.value.ai.model }).catch(() => undefined)
}

/** Busy, overloaded, or the connection dropped before anything arrived: worth trying again. */
function transient(err: unknown): boolean {
  const e = err as { status?: number; message?: string; code?: string; cause?: { code?: string } }
  const status = typeof e?.status === 'number' ? e.status : 0
  // A used-up daily quota won't come back in a second; a busy server usually does.
  if (status === 429) return !/exceeded your current quota|per day/i.test(String(e?.message ?? ''))
  if ([500, 502, 503, 504].includes(status)) return true
  return !status && /fetch failed|ECONNRESET|ETIMEDOUT|EAI_AGAIN|socket|network|UND_ERR/i.test(`${e?.message ?? ''} ${e?.code ?? ''} ${e?.cause?.code ?? ''}`)
}

/**
 * Start the answer. Quick answers ask the model to think less first (most of the wait before the first
 * word). Gemini sometimes answers "busy" or drops the connection: up to two more tries, a moment apart,
 * all before any text has arrived, so nothing is ever shown twice.
 */
async function openStream(key: string, chat: Chat, replyId: string, signal: AbortSignal) {
  const model = settings.value.ai.model
  const quick = settings.value.ai.speed !== 'thorough'
  for (let attempt = 0; ; attempt++) {
    const level = quick ? (quickLevel.has(model) ? quickLevel.get(model)! : ThinkingLevel.MINIMAL) : null
    try {
      return await client(key).models.generateContentStream({
        model,
        contents: buildContents(chat, replyId),
        config: { systemInstruction: SYSTEM_INSTRUCTION, abortSignal: signal, ...(level ? { thinkingConfig: { thinkingLevel: level } } : {}) }
      })
    } catch (err) {
      if (signal.aborted) throw err
      const msg = String((err as Error)?.message ?? '')
      if (level && (err as { status?: number })?.status === 400 && /thinking/i.test(msg)) {
        // Not this level: try the next one down (MINIMAL, then LOW, then none) and remember it.
        quickLevel.set(model, level === ThinkingLevel.MINIMAL ? ThinkingLevel.LOW : null)
        attempt--
        continue
      }
      if (attempt >= 2 || !transient(err)) throw err
      await new Promise((r) => setTimeout(r, attempt === 0 ? 700 : 2000))
      if (signal.aborted) throw err
    }
  }
}

async function run(tabId: number, chat: Chat, reply: AiMessage): Promise<void> {
  const key = readKey()
  const panel = () => panelFor(tabId)
  const fail = (error: AiError) => {
    reply.error = error
    reply.streaming = false
    chat.busy = false
    send(panel(), 'ai', { type: 'error', tabId, id: reply.id, error })
    const w = BrowserWin.findTab(tabId)?.win
    if (w) pushContext(w, true)
  }
  if (!key) return fail(aiError('nokey'))
  const abort = new AbortController()
  chat.abort = abort
  chat.busy = true
  // Waiting forever looks broken: give up if nothing at all comes back for a while (a model may think
  // before it writes, so the first wait is longer).
  let stalled = false
  let watchdog: ReturnType<typeof setTimeout> | undefined
  const wait = (ms: number) => {
    clearTimeout(watchdog)
    watchdog = setTimeout(() => {
      stalled = true
      abort.abort()
    }, ms)
  }
  wait(STALL_FIRST_MS)
  const started = Date.now()
  let first = 0
  try {
    const stream = await openStream(key, chat, reply.id, abort.signal)
    let blocked = false
    for await (const chunk of stream) {
      if (abort.signal.aborted) break
      wait(STALL_NEXT_MS)
      const fb = chunk.promptFeedback?.blockReason
      const finish = chunk.candidates?.[0]?.finishReason
      if ((fb && fb !== 'BLOCKED_REASON_UNSPECIFIED') || (finish && BLOCK_REASONS.has(String(finish)) && finish !== 'OTHER')) blocked = true
      const text = chunk.text
      if (text) {
        if (!first) first = Date.now() - started
        reply.text += text
        send(panel(), 'ai', { type: 'delta', tabId, id: reply.id, text })
      }
    }
    if (stalled) return fail(aiError('slow'))
    if (abort.signal.aborted) {
      reply.stopped = true
    } else if (blocked) {
      return fail(aiError('blocked'))
    } else if (!reply.text) {
      return fail(aiError('other', 'The answer was empty.'))
    }
    reply.streaming = false
    reply.timing = { first, total: Date.now() - started }
    chat.busy = false
    send(panel(), 'ai', { type: 'done', tabId, id: reply.id, stopped: reply.stopped, timing: reply.timing })
    const w = BrowserWin.findTab(tabId)?.win
    if (w) pushContext(w, true)
  } catch (err) {
    if (stalled) return fail(aiError('slow'))
    if (abort.signal.aborted) {
      reply.stopped = true
      reply.streaming = false
      chat.busy = false
      send(panel(), 'ai', { type: 'done', tabId, id: reply.id, stopped: true })
      const w = BrowserWin.findTab(tabId)?.win
      if (w) pushContext(w, true)
      return
    }
    fail(classifyError(err))
  } finally {
    clearTimeout(watchdog)
    if (chat.abort === abort) chat.abort = undefined
  }
}

const sameDoc = (a: string, b: string) => a.split('#')[0] === b.split('#')[0]

/** Validate a message from the panel, then start streaming the answer. */
function sendMessage(win: BrowserWin, raw: unknown): { ok: true; id: string } | { ok: false; error: AiError } {
  const r = v.obj(raw) as Partial<AiSendRequest>
  const tabId = v.int(r.tabId)
  const mode = v.oneOf(r.mode, MODES)
  const prompt = v.str(r.prompt, MAX_PROMPT).trim()
  const title = v.str(r.title ?? '', 1000).slice(0, 300)
  const url = v.str(r.url ?? '', 8000)
  const text = r.text === undefined ? undefined : v.str(r.text, MAX_PAGE_TEXT + 2000)
  const image = r.image === undefined ? undefined : v.str(r.image, MAX_IMAGE_B64)
  if (!prompt) throw new Error('Empty message')
  if (text !== undefined && mode === 'visual') throw new Error('Text in visual mode')
  if (image !== undefined && (mode === 'text' || !isJpegBase64(image))) throw new Error('Bad screenshot')

  if (!win.aiAvailable()) return { ok: false, error: localError(win.isPrivate ? 'AI is off in private windows.' : 'AI features are turned off.') }
  if (!hasKey()) return { ok: false, error: aiError('nokey') }
  const tab = win.active
  if (!tab || tab.id !== tabId) return { ok: false, error: localError('Switch back to that tab to send this message.') }
  const chat = chatFor(tabId)
  if (chat.busy) return { ok: false, error: localError('Wait for the current answer, or press Stop.') }

  const attaching = text !== undefined || image !== undefined
  if (attaching) {
    const live = tab.wc?.getURL() ?? tab.url
    const reason = noCaptureReason(tab)
    if (reason) return { ok: false, error: localError(reason) }
    if (!sameDoc(live, url)) return { ok: false, error: localError('The page changed since it was captured. Refresh the attachment and send again.') }
    const blocked = matchNeverSend(live, settings.value.ai.neverSend)
    if (blocked) return { ok: false, error: localError(`This site is on your never-send list (${blocked}). Remove the attachment, or change the list in Settings → AI.`) }
  }

  const parts: Part[] = []
  if (text !== undefined) parts.push({ text: pagePart(title, url, text, !!r.truncated) })
  else if (image !== undefined) parts.push({ text: pagePart(title, url, '(Only a screenshot of the visible part of this page is attached.)', false) })
  if (image !== undefined) parts.push({ inlineData: { mimeType: 'image/jpeg', data: image } })
  parts.push({ text: attaching ? `User's question about the page:\n${prompt}` : prompt })

  const user: AiMessage = {
    id: uid('m'),
    role: 'user',
    text: prompt,
    sent: attaching
      ? {
          mode: text !== undefined && image !== undefined ? 'both' : text !== undefined ? 'text' : 'visual',
          words: text !== undefined ? countWords(text) : undefined,
          truncated: text !== undefined ? !!r.truncated : undefined,
          thumb: image !== undefined ? thumbnail(image) : undefined,
          title,
          url
        }
      : undefined
  }
  const reply: AiMessage = { id: uid('m'), role: 'model', text: '', streaming: true }
  chat.messages.push(user, reply)
  chat.parts.set(user.id, parts)
  chat.busy = true
  trim(chat)
  pushContext(win, true)
  void run(tabId, chat, reply)
  return { ok: true, id: reply.id }
}

function trim(chat: Chat): void {
  while (chat.messages.length > MAX_MESSAGES) {
    const gone = chat.messages.shift()!
    chat.parts.delete(gone.id)
  }
}

function regenerate(win: BrowserWin, tabId: number, messageId: string): { ok: true; id: string } | { ok: false; error: AiError } {
  const chat = chats.get(tabId)
  if (!chat || win.active?.id !== tabId) return { ok: false, error: localError('Switch back to that tab first.') }
  if (chat.busy) return { ok: false, error: localError('Wait for the current answer, or press Stop.') }
  if (!win.aiAvailable()) return { ok: false, error: localError('AI features are turned off.') }
  const i = chat.messages.findIndex((m) => m.id === messageId && m.role === 'model')
  if (i < 1) return { ok: false, error: localError('That answer is no longer in this chat.') }
  // Everything after the question being re-asked goes (later turns built on the old answer).
  for (const m of chat.messages.splice(i)) chat.parts.delete(m.id)
  const reply: AiMessage = { id: uid('m'), role: 'model', text: '', streaming: true }
  chat.messages.push(reply)
  chat.busy = true
  pushContext(win, true)
  void run(tabId, chat, reply)
  return { ok: true, id: reply.id }
}

function winFor(sender: Electron.WebContents): BrowserWin {
  const w = BrowserWin.fromWebContents(sender)
  if (!w) throw new Error('No window')
  return w
}

export function initAi(): void {
  hooks.onAiState = (win) => pushContext(win)
  hooks.onTabDestroyed = (tabId) => {
    const c = chats.get(tabId)
    c?.abort?.abort()
    chats.delete(tabId)
  }

  // Settings that change what the panel may do take effect at once in every window.
  settings.onChange((s, prev) => {
    const a = s.ai, p = prev.ai
    const same = a.enabled === p.enabled && a.allowPrivate === p.allowPrivate && a.model === p.model && a.defaultMode === p.defaultMode && a.neverSend.join() === p.neverSend.join()
    if (same && s.layout.tabPosition === prev.layout.tabPosition) return
    for (const w of BrowserWin.all) {
      if (!w.aiAvailable()) {
        if (w.aiOpen) w.aiOpen = false
        for (const t of w.tabs) chats.get(t.id)?.abort?.abort()
      }
      w.pushState()
      w.layout()
      pushContext(w, true)
    }
  })

  handle('ai.context', (c) => context(winFor(c.sender)))
  handle('ai.warm', () => warmAi())

  handle('ai.capture', async (c, mode) => {
    const win = winFor(c.sender)
    const m = v.oneOf(mode, MODES)
    if (!win.aiAvailable()) return { error: 'AI is turned off here.' }
    const tab = win.active
    const reason = noCaptureReason(tab)
    if (reason || !tab) return { error: reason ?? 'No tab is open.' }
    const blocked = matchNeverSend(tab.url, settings.value.ai.neverSend)
    if (blocked) return { error: `This site is on your never-send list (${blocked}).` }
    return capturePage(tab, m)
  })

  handle('ai.send', (c, req) => sendMessage(winFor(c.sender), req))
  handle('ai.regenerate', (c, tabId, id) => regenerate(winFor(c.sender), v.int(tabId), v.str(id, 100)))

  handle('ai.stop', (c, tabId) => {
    const win = winFor(c.sender)
    const id = v.int(tabId)
    if (!win.tabs.some((t) => t.id === id)) return
    chats.get(id)?.abort?.abort()
  })

  handle('ai.clear', (c, tabId) => {
    const win = winFor(c.sender)
    const id = v.int(tabId)
    if (!win.tabs.some((t) => t.id === id)) return
    chats.get(id)?.abort?.abort()
    chats.delete(id)
    pushContext(win, true)
  })

  handle('ai.site', (c, tabId, never) => {
    const win = winFor(c.sender)
    const tab = win.tabs.find((t) => t.id === v.int(tabId))
    const entry = tab && siteEntry(tab.url)
    if (!entry) return
    const list = settings.value.ai.neverSend
    if (never) {
      if (!matchNeverSend(tab.url, list)) settings.set('ai.neverSend', [...list, entry])
    } else settings.set('ai.neverSend', list.filter((p) => p !== entry && p !== 'www.' + entry))
  })

  handle('ai.panel', (c, op) => {
    const win = winFor(c.sender)
    if (v.oneOf(op, ['close', 'settings'] as const) === 'close') win.toggleAi(false)
    else openInternal(win, 'settings', 'ai')
  })

  handle('ai.copy', (_c, text) => clipboard.writeText(v.str(text, 400_000)))

  handle('ai.openLink', (c, url) => {
    const u = v.str(url, 8000)
    if (!/^https?:\/\//i.test(u)) return
    winFor(c.sender).newTab(u)
  })

  // ---- key management (Settings → AI; the panel may only see names and pick one) ----
  handle('ai.key.status', () => keyStatus())
  handle('ai.key.set', (_c, raw, name) => saveKey(v.str(raw, 300).trim(), typeof name === 'string' ? v.str(name, 40) : undefined))
  handle('ai.key.select', (_c, id) => {
    if (keys.select(v.str(id, 40))) keysChanged()
  })
  handle('ai.key.rename', (_c, id, name) => {
    if (keys.rename(v.str(id, 40), v.str(name, 40))) keysChanged()
  })

  // "Get a key with Google": open AI Studio (you sign in and create a key there), then offer to take
  // the key you copy. The clipboard is only looked at during this flow, only when Settings asks
  // (while it's on screen), and the key itself never goes to the page: Settings just learns that a
  // key-shaped value is there, and main reads and saves it when you click "Use this key".
  handle('ai.key.connect', (c) => {
    connectUntil = Date.now() + CONNECT_WINDOW
    const win = winFor(c.sender)
    const opener = win.tabs.find((t) => t.wc === c.sender)
    win.newTab(AI_STUDIO_KEYS, { opener })
  })
  handle('ai.key.clipboard', async () => {
    if (Date.now() > connectUntil) return { active: false, found: false }
    return { active: true, found: isStudioKey(await clipboard.readText()) }
  })
  handle('ai.key.useClipboard', async () => {
    if (Date.now() > connectUntil) return { ok: false, message: 'Click “Get a key with Google” again to continue.' }
    const text = (await clipboard.readText()).trim()
    if (!isStudioKey(text)) return { ok: false, message: 'There’s no Gemini key on the clipboard. Click Copy next to your key in AI Studio.' }
    const r = saveKey(text)
    if (r.ok) {
      connectUntil = 0
      clipboard.clear() // don't leave the key lying around on the clipboard
    }
    return r
  })
  handle('ai.key.clear', (_c, id) => {
    const which = typeof id === 'string' ? v.str(id, 40) : keys.list().active
    if (which && keys.remove(which)) keysChanged()
  })
  handle('ai.key.test', async (_c, id) => {
    const key = readKey(typeof id === 'string' ? v.str(id, 40) : undefined)
    if (!key) return { ok: false, message: aiError('nokey').message }
    const model = settings.value.ai.model
    try {
      await client(key).models.get({ model })
      return { ok: true, message: `Your key works with ${model}.` }
    } catch (err) {
      return { ok: false, message: classifyError(err).message }
    }
  })
}
