// Saved sign-ins. Passwords are encrypted with Windows' DPAPI (Electron safeStorage), so they're tied to
// your Windows account. Filling only happens when you click Fill, only in the top frame of a page whose
// origin exactly matches the saved one, and only over HTTPS (or localhost). Nothing fills on page load.
// Page scripts run in an isolated world: the page can't see or change Vertex's code, only the field values.
import { clipboard, safeStorage, type WebContents } from 'electron'
import { canEncrypt } from './securestore'
import type { LoginSummary } from '@shared/types'
import { generatePassword } from '@shared/safety'
import type { PageLogins } from '@shared/ipc'
import { uid } from '@shared/random'
import { JsonStore, dataPath } from './store'
import { broadcast } from './ipc'
import { settings } from './settings'

const WORLD = 1301

interface Stored extends LoginSummary {
  secret: string // base64 of safeStorage.encryptString(password)
}

let store: JsonStore<Stored[]>

export function initPasswords(): void {
  store = new JsonStore(dataPath('logins.json'), (raw) =>
    Array.isArray(raw)
      ? (raw as Stored[]).filter((x) => x && typeof x.id === 'string' && typeof x.origin === 'string' && typeof x.secret === 'string')
      : []
  )
}

const summary = ({ id, origin, username, createdAt, lastUsed }: Stored): LoginSummary => ({ id, origin, username, createdAt, lastUsed })

export function listLogins(): LoginSummary[] {
  return store.data.map(summary).sort((a, b) => a.origin.localeCompare(b.origin) || a.username.localeCompare(b.username))
}

function changed(): void {
  store.save()
  broadcast('passwords', listLogins())
}

/** The origin passwords are saved under, or null if this page can't have saved passwords. */
export function loginOrigin(url: string): string | null {
  try {
    const u = new URL(url)
    if (u.protocol === 'https:') return u.origin
    if (u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)) return u.origin
  } catch {
    /* not a URL */
  }
  return null
}

export function countFor(origin: string): number {
  return store.data.filter((x) => x.origin === origin).length
}

function decrypt(s: Stored): string | null {
  try {
    return safeStorage.decryptString(Buffer.from(s.secret, 'base64'))
  } catch {
    return null
  }
}

export function removeLogin(id: string | 'all'): void {
  store.data = id === 'all' ? [] : store.data.filter((x) => x.id !== id)
  changed()
}

/** Copy a password; the clipboard is cleared after 30 seconds if it still holds it. */
export function copyPassword(id: string): boolean {
  const s = store.data.find((x) => x.id === id)
  const pw = s && decrypt(s)
  if (!pw) return false
  void clipboard.writeText(pw)
  setTimeout(async () => {
    if ((await clipboard.readText()) === pw) void clipboard.clear()
  }, 30000)
  return true
}

// ---------- page scripts (isolated world) ----------
const FIND = `
const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !el.disabled && !el.readOnly }
const pws = [...document.querySelectorAll('input[type=password]')].filter(vis)
const pw = pws[0] || null
const scope = (pw && pw.form) || document
const textLike = (el) => ['text', 'email', 'tel', ''].includes((el.getAttribute('type') || '').toLowerCase())
let user = null
if (pw) {
  const inputs = [...scope.querySelectorAll('input')].filter(vis)
  for (let i = inputs.indexOf(pw) - 1; i >= 0; i--) if (textLike(inputs[i])) { user = inputs[i]; break }
}
if (!user) user = [...scope.querySelectorAll('input[autocomplete~=username], input[autocomplete~=email], input[type=email], input[name*=user i], input[name*=login i], input[name*=email i], input[id*=user i], input[id*=email i]')].filter((el) => vis(el) && textLike(el))[0] || null
`

const DETECT = `(() => { ${FIND}; return { form: !!(pw || user), username: user ? user.value : '', password: pw ? pw.value : '' } })()`

const fillScript = (username: string, password: string, allPasswordFields = false) => `(() => {
  ${FIND}
  const set = (el, v) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v)
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
  }
  const u = ${JSON.stringify(username)}, p = ${JSON.stringify(password)}
  if (user && u) set(user, u)
  const targets = ${allPasswordFields ? 'pws.filter((el) => (el.form || document) === scope)' : 'pw ? [pw] : []'}
  for (const el of targets) set(el, p)
  return !!(targets.length || (user && u))
})()`

async function run<T>(wc: WebContents, code: string): Promise<T | null> {
  try {
    return (await wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code }])) as T
  } catch {
    return null
  }
}

/** Light check after each page load: is there a sign-in form, and are logins saved for this site? */
export async function detectLogin(wc: WebContents): Promise<{ form: boolean; saved: number } | undefined> {
  const origin = loginOrigin(wc.getURL())
  if (!origin || !settings.value.privacy.passwords) return undefined
  const r = await run<{ form: boolean }>(wc, DETECT)
  return { form: !!r?.form, saved: countFor(origin) }
}

function saveBlocked(isPrivate: boolean, origin: string | null): string | undefined {
  if (!settings.value.privacy.passwords) return 'Saving passwords is turned off (Settings → Passwords).'
  if (!origin) return 'Passwords are only saved for secure (HTTPS) sites.'
  if (isPrivate) return 'Passwords aren’t saved in private windows.'
  if (!canEncrypt()) return process.platform === 'linux' ? 'No keyring is running (like GNOME Keyring or KWallet), so Vertex won’t store passwords.' : 'Secure storage isn’t available, so Vertex won’t store passwords.'
  return undefined
}

export async function pageLogins(wc: WebContents, isPrivate: boolean): Promise<PageLogins> {
  const origin = loginOrigin(wc.getURL())
  const r = origin ? await run<{ form: boolean }>(wc, DETECT) : null
  return {
    origin: origin ?? new URL(wc.getURL()).origin,
    logins: origin ? listLogins().filter((x) => x.origin === origin) : [],
    form: !!r?.form,
    blocked: saveBlocked(isPrivate, origin)
  }
}

export async function fillLogin(wc: WebContents, id: string): Promise<boolean> {
  const origin = loginOrigin(wc.getURL())
  const s = store.data.find((x) => x.id === id)
  if (!origin || !s || s.origin !== origin) return false // never fill on a different site
  const pw = decrypt(s)
  if (pw === null) return false
  const ok = (await run<boolean>(wc, fillScript(s.username, pw))) === true
  if (ok) {
    s.lastUsed = Date.now()
    changed()
  }
  return ok
}

function upsert(origin: string, username: string, password: string): void {
  const secret = safeStorage.encryptString(password).toString('base64')
  const existing = store.data.find((x) => x.origin === origin && x.username === username)
  if (existing) existing.secret = secret
  else store.data.push({ id: uid('pw'), origin, username, secret, createdAt: Date.now() })
  changed()
}

export async function saveFromPage(wc: WebContents, isPrivate: boolean): Promise<{ ok: boolean; message: string }> {
  const origin = loginOrigin(wc.getURL())
  const blocked = saveBlocked(isPrivate, origin)
  if (blocked) return { ok: false, message: blocked }
  const r = await run<{ form: boolean; username: string; password: string }>(wc, DETECT)
  if (!r?.password) return { ok: false, message: 'Type your username and password on the page first, then save.' }
  upsert(origin!, String(r.username).slice(0, 500), String(r.password).slice(0, 1000))
  return { ok: true, message: `Saved sign-in${r.username ? ` for ${r.username}` : ''}.` }
}

export async function generateForPage(wc: WebContents, isPrivate: boolean): Promise<{ ok: boolean; message: string }> {
  const origin = loginOrigin(wc.getURL())
  const blocked = saveBlocked(isPrivate, origin)
  if (blocked) return { ok: false, message: blocked }
  const pw = generatePassword()
  const filled = await run<boolean>(wc, fillScript('', pw, true))
  if (!filled) return { ok: false, message: 'No password field found on this page.' }
  const r = await run<{ username: string }>(wc, DETECT)
  upsert(origin!, String(r?.username ?? '').slice(0, 500), pw)
  return { ok: true, message: 'Strong password filled in and saved. Finish signing up on the page.' }
}

export function flushPasswords(): void {
  store?.flush()
}
