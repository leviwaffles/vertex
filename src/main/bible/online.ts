// Online translations in main: your keys (encrypted with Windows, never in settings.json), the requests (only
// to the providers' hosts, through the same guarded transport as widget requests: no cookies, no proxy,
// checked addresses), and the on-disk cache each provider's terms allow. Nothing is requested until you
// save a key. Pure parts: src/shared/bible/online.ts.
import { app, safeStorage } from 'electron'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { bookByOsis } from '@shared/bible/books'
import type { BibleChapter, OnlineId } from '@shared/bible/types'
import {
  API_MAX_AGE,
  ESV_PARAMS,
  apiAttribution,
  esvEvict,
  esvMayKeep,
  esvQuery,
  parseApiBible,
  parseEsv,
  usfmOf,
  type CachedChapter
} from '@shared/bible/online'
import { dataPath } from '../store'
import { settings } from '../settings'
import { requestOnce } from '../widgets/transport'
import { offscreen } from '../testmode'
import { handle, v } from '../ipc'

// ---------------- where requests go ----------------
const ESV_BASE = 'https://api.esv.org'
const API_BASE = 'https://rest.api.bible'
const FUMS_BASE = 'https://fums.api.bible'
// Off-screen tests only (unpackaged, VERTEX_TEST_OFFSCREEN=1): a local stand-in for all three.
const testBase = !app.isPackaged && offscreen ? process.env.VERTEX_TEST_BIBLE_ONLINE : undefined
const base = (real: string, prefix: string) => (testBase ? `${testBase}/${prefix}` : real)

async function get(url: string, headers: Record<string, string>): Promise<{ status: number; body: string }> {
  const r = await requestOnce(new URL(url), {
    method: 'GET',
    headers: { accept: 'application/json', 'user-agent': 'Vertex', ...headers },
    timeoutMs: 13_000,
    maxBytes: 4_000_000,
    allowLocal: !!testBase
  })
  return { status: r.status, body: r.body }
}

export class OnlineError extends Error {
  constructor(
    readonly reason: 'key' | 'offline' | 'error',
    message: string
  ) {
    super(message)
  }
}

const failFor = (status: number, who: string): OnlineError =>
  status === 401 || status === 403
    ? new OnlineError('key', `${who} didn’t accept the key.`)
    : status === 429
      ? new OnlineError('error', `${who} asked Vertex to slow down. Try again later.`)
      : new OnlineError('error', `${who} answered with an error (${status}).`)

// ---------------- keys ----------------
type Keys = Partial<Record<OnlineId, string>>
const keyFile = () => dataPath('bible-keys.bin')

function readKeys(): Keys {
  try {
    if (!safeStorage.isEncryptionAvailable() || !fs.existsSync(keyFile())) return {}
    const o = JSON.parse(safeStorage.decryptString(fs.readFileSync(keyFile()))) as Keys
    return {
      ...(typeof o.esv === 'string' ? { esv: o.esv } : {}),
      ...(typeof o.api === 'string' ? { api: o.api } : {})
    }
  } catch {
    return {}
  }
}

function writeKeys(k: Keys): void {
  if (!k.esv && !k.api) {
    fs.rmSync(keyFile(), { force: true })
    return
  }
  fs.writeFileSync(keyFile(), safeStorage.encryptString(JSON.stringify(k)), { mode: 0o600 })
}

export interface OnlineStatus {
  esv: boolean
  api: boolean
  encryption: boolean
  /** The chosen API.Bible translation's copyright, for Settings › Bible. */
  apiCopyright: string
}

export function onlineStatus(): OnlineStatus {
  const k = readKeys()
  return {
    esv: !!k.esv,
    api: !!k.api,
    encryption: safeStorage.isEncryptionAvailable(),
    apiCopyright: readMeta()?.copyright ?? ''
  }
}

const plausible = (key: string) => /^[A-Za-z0-9_-]{16,128}$/.test(key)

/** Check a key with one small request, then keep it (encrypted). */
export async function saveKey(provider: OnlineId, raw: string): Promise<{ ok: boolean; message: string }> {
  const key = raw.trim()
  if (!plausible(key))
    return { ok: false, message: 'That doesn’t look like an API key. Copy it again from your account page.' }
  if (!safeStorage.isEncryptionAvailable())
    return { ok: false, message: 'Windows encryption isn’t available, so Vertex won’t store the key.' }
  try {
    if (provider === 'esv') {
      const r = await get(
        `${base(ESV_BASE, 'esv')}/v3/passage/text/?q=${encodeURIComponent('John 1:1')}&include-passage-references=false`,
        { authorization: `Token ${key}` }
      )
      if (r.status !== 200) throw failFor(r.status, 'The ESV API')
    } else {
      const r = await get(`${base(API_BASE, 'api')}/v1/bibles?language=eng`, { 'api-key': key })
      if (r.status !== 200) throw failFor(r.status, 'API.Bible')
    }
  } catch (e) {
    return {
      ok: false,
      message:
        e instanceof OnlineError
          ? e.message
          : 'Vertex couldn’t reach the service to check the key. Try again when you’re online.'
    }
  }
  writeKeys({ ...readKeys(), [provider]: key })
  if (provider === 'esv') settings.set('bible.online', { ...settings.value.bible.online, esv: true })
  return {
    ok: true,
    message:
      provider === 'esv'
        ? 'Key saved (encrypted with your Windows account). The ESV is ready.'
        : 'Key saved (encrypted with your Windows account). Now choose a translation.'
  }
}

/** Forget a key, and everything read with it (API.Bible's terms: removed when access ends). */
export function removeKey(provider: OnlineId): void {
  const k = readKeys()
  delete k[provider]
  writeKeys(k)
  fs.rmSync(cacheRoot(provider), { recursive: true, force: true })
  if (provider === 'api') fs.rmSync(metaFile(), { force: true })
  const now = settings.value.bible
  settings.set(
    'bible.online',
    provider === 'esv' ? { ...now.online, esv: false } : { ...now.online, api: null }
  )
  // A default that can't be read any more goes back to the bundled one.
  if (now.translation === provider) settings.set('bible.translation', 'bsb')
}

// ---------------- API.Bible: which translation ----------------
interface ApiMeta {
  id: string
  short: string
  name: string
  copyright: string
}
const metaFile = () => dataPath('bible-online', 'api-bible.json')
function readMeta(): ApiMeta | null {
  try {
    return JSON.parse(fs.readFileSync(metaFile(), 'utf8')) as ApiMeta
  } catch {
    return null
  }
}

const tidy = (x: unknown, max: number) =>
  typeof x === 'string'
    ? x
        .replace(/<[^>]*>/g, ' ')
        .replace(/\p{Cc}+/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, max)
    : ''

/** The English translations your API.Bible key can read. */
export async function apiBibles(): Promise<{ id: string; short: string; name: string }[]> {
  const key = readKeys().api
  if (!key) throw new OnlineError('key', 'Save an API.Bible key first.')
  const r = await get(`${base(API_BASE, 'api')}/v1/bibles?language=eng`, { 'api-key': key })
  if (r.status !== 200) throw failFor(r.status, 'API.Bible')
  const list = (JSON.parse(r.body) as { data?: unknown[] }).data ?? []
  return list
    .map((b) => b as Record<string, unknown>)
    .filter((b) => typeof b.id === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(b.id))
    .map((b) => ({
      id: b.id as string,
      short: tidy(b.abbreviationLocal || b.abbreviation, 16) || '?',
      name: tidy(b.nameLocal || b.name, 120) || (b.id as string)
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, 500)
}

/** Choose the API.Bible translation (null: none). Reads its copyright for the notices. */
export async function pickApiBible(id: string | null): Promise<void> {
  const key = readKeys().api
  fs.rmSync(cacheRoot('api'), { recursive: true, force: true })
  if (!id) {
    fs.rmSync(metaFile(), { force: true })
    settings.set('bible.online', { ...settings.value.bible.online, api: null })
    return
  }
  if (!key) throw new OnlineError('key', 'Save an API.Bible key first.')
  if (!/^[A-Za-z0-9-]{1,64}$/.test(id)) throw new Error('Unknown translation')
  const r = await get(`${base(API_BASE, 'api')}/v1/bibles/${id}`, { 'api-key': key })
  if (r.status !== 200) throw failFor(r.status, 'API.Bible')
  const b = (JSON.parse(r.body) as { data?: Record<string, unknown> }).data ?? {}
  const meta: ApiMeta = {
    id,
    short: tidy(b.abbreviationLocal || b.abbreviation, 16) || 'API',
    name: tidy(b.nameLocal || b.name, 120) || id,
    copyright: tidy(b.copyright, 2000)
  }
  fs.mkdirSync(path.dirname(metaFile()), { recursive: true })
  fs.writeFileSync(metaFile(), JSON.stringify(meta))
  settings.set('bible.online', {
    ...settings.value.bible.online,
    api: { id: meta.id, short: meta.short, name: meta.name }
  })
}

// ---------------- the cache ----------------
interface CacheEntry {
  fetchedAt: number
  used: number
  chapter: BibleChapter
}
const cacheRoot = (p: OnlineId) => dataPath('bible-online', p === 'esv' ? 'esv' : 'api-cache')
const cacheFile = (p: OnlineId, book: string, chapter: number) =>
  path.join(cacheRoot(p), `${book}.${chapter}.json`)

function readCache(p: OnlineId, book: string, chapter: number): CacheEntry | null {
  try {
    return JSON.parse(fs.readFileSync(cacheFile(p, book, chapter), 'utf8')) as CacheEntry
  } catch {
    return null
  }
}

function writeCache(p: OnlineId, c: BibleChapter): void {
  const verses = c.verses.filter((v) => v.text).length
  if (p === 'esv' && !esvMayKeep(c.book, verses)) return
  fs.mkdirSync(cacheRoot(p), { recursive: true })
  const now = Date.now()
  fs.writeFileSync(
    cacheFile(p, c.book, c.chapter),
    JSON.stringify({ fetchedAt: now, used: now, chapter: c } satisfies CacheEntry)
  )
  if (p === 'esv') trimEsv()
}

/** Keep the stored ESV text within its terms: 500 verses, less than half of any book. */
function trimEsv(): void {
  const dir = cacheRoot('esv')
  const list: (CachedChapter & { file: string })[] = []
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    const m = /^(\w+)\.(\d+)\.json$/.exec(f)
    if (!m) continue
    try {
      const e = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as CacheEntry
      list.push({
        book: m[1],
        chapter: Number(m[2]),
        verses: e.chapter.verses.filter((v) => v.text).length,
        used: e.used,
        file: f
      })
    } catch {
      fs.rmSync(path.join(dir, f), { force: true })
    }
  }
  for (const c of esvEvict(list))
    fs.rmSync(path.join(dir, (c as (typeof list)[number]).file), { force: true })
}

// ---------------- reading a chapter ----------------
// The ESV allows 60 requests a minute; stay well under it.
const recent: number[] = []
function takeTurn(): void {
  const now = Date.now()
  while (recent.length && now - recent[0] > 60_000) recent.shift()
  if (recent.length >= 34) throw new OnlineError('error', 'Too many chapters in a minute; try again shortly.')
  recent.push(now)
}

// FUMS: API.Bible counts how often each translation is read. A random id for this computer and one for this
// run of Vertex; nothing about you or your account.
let device = ''
const session = crypto.randomUUID()
function fums(token: unknown): void {
  if (typeof token !== 'string' || !/^[A-Za-z0-9._~-]{1,512}$/.test(token)) return
  if (!device) {
    const f = dataPath('bible-online', 'device-id')
    try {
      device = fs.readFileSync(f, 'utf8').trim()
    } catch {
      device = crypto.randomUUID()
      fs.mkdirSync(path.dirname(f), { recursive: true })
      fs.writeFileSync(f, device)
    }
  }
  void get(
    `${base(FUMS_BASE, 'fums')}/f3?t=${encodeURIComponent(token)}&dId=${device}&sId=${session}`,
    {}
  ).catch(() => {})
}

/** A chapter of an online translation: from the cache when the terms allow, else from the provider. */
export async function onlineChapter(p: OnlineId, book: string, chapter: number): Promise<BibleChapter> {
  const b = bookByOsis(book)
  if (!b || !Number.isInteger(chapter) || chapter < 1 || chapter > b.chapters)
    throw new Error('Unknown chapter')
  const key = readKeys()[p]
  if (!key) throw new OnlineError('key', p === 'esv' ? 'No ESV key saved.' : 'No API.Bible key saved.')
  const meta = p === 'api' ? readMeta() : null
  if (p === 'api' && !meta)
    throw new OnlineError('key', 'Choose an API.Bible translation in Settings › Bible.')
  const cached = readCache(p, book, chapter)
  const fresh = cached && (p === 'esv' || Date.now() - cached.fetchedAt < API_MAX_AGE)
  if (cached && fresh) {
    // Remember it was shown, for the ESV's least-recently-used limit.
    try {
      fs.writeFileSync(cacheFile(p, book, chapter), JSON.stringify({ ...cached, used: Date.now() }))
    } catch {
      /* read-only is fine */
    }
    return cached.chapter
  }
  try {
    takeTurn()
    let c: BibleChapter
    if (p === 'esv') {
      const qs = new URLSearchParams({ q: esvQuery(book, chapter), ...ESV_PARAMS })
      const r = await get(`${base(ESV_BASE, 'esv')}/v3/passage/text/?${qs}`, {
        authorization: `Token ${key}`
      })
      if (r.status !== 200) throw failFor(r.status, 'The ESV API')
      c = parseEsv(JSON.parse(r.body), book, chapter)
    } else {
      const qs = new URLSearchParams({
        'content-type': 'json',
        'include-notes': 'false',
        'include-titles': 'true',
        'include-chapter-numbers': 'false',
        'include-verse-numbers': 'true',
        'include-verse-spans': 'false'
      })
      const r = await get(
        `${base(API_BASE, 'api')}/v1/bibles/${meta!.id}/chapters/${usfmOf(book)}.${chapter}?${qs}`,
        { 'api-key': key }
      )
      if (r.status !== 200) throw failFor(r.status, 'API.Bible')
      const json = JSON.parse(r.body) as { data?: { copyright?: unknown }; meta?: Record<string, unknown> }
      c = parseApiBible(
        json,
        book,
        chapter,
        apiAttribution(meta!.short, meta!.name, tidy(json.data?.copyright, 2000) || meta!.copyright)
      )
      fums(json.meta?.fumsToken ?? json.meta?.fumsId)
    }
    writeCache(p, c)
    return c
  } catch (e) {
    if (e instanceof OnlineError) throw e
    // Not reachable: an older copy, if its terms still allow showing it.
    if (cached && (p === 'esv' || Date.now() - cached.fetchedAt < API_MAX_AGE)) return cached.chapter
    const net =
      /ENOTFOUND|EAI_AGAIN|ECONN|ETIMEDOUT|ENETUNREACH|offline|timeout/i.test(
        String((e as Error)?.message ?? e)
      ) ||
      (e as { kind?: string })?.kind === 'offline' ||
      (e as { kind?: string })?.kind === 'timeout'
    throw new OnlineError(net ? 'offline' : 'error', net ? 'Not connected.' : 'The reply couldn’t be read.')
  }
}

/** API.Bible content older than 30 days goes (its terms); run at start. */
export function sweepOnlineCache(): void {
  const dir = cacheRoot('api')
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    try {
      const e = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as CacheEntry
      if (Date.now() - e.fetchedAt > API_MAX_AGE) fs.rmSync(path.join(dir, f), { force: true })
    } catch {
      fs.rmSync(path.join(dir, f), { force: true })
    }
  }
}

// ---------------- Settings › Bible ----------------
export function initOnlineIpc(): void {
  sweepOnlineCache()
  const provider = (x: unknown): OnlineId => (x === 'api' ? 'api' : 'esv')
  const message = (e: unknown) =>
    e instanceof OnlineError ? e.message : 'Vertex couldn’t reach API.Bible. Try again when you’re online.'
  handle('bible.onlineStatus', () => onlineStatus())
  handle('bible.keySave', (_c, p, key) => saveKey(provider(p), v.str(key, 200)))
  handle('bible.keyRemove', (_c, p) => removeKey(provider(p)))
  handle('bible.apiBibles', async () => {
    try {
      return await apiBibles()
    } catch (e) {
      throw new Error(message(e))
    }
  })
  handle('bible.apiPick', async (_c, id) => {
    try {
      await pickApiBible(id === null ? null : v.str(id, 64))
    } catch (e) {
      throw new Error(message(e))
    }
  })
}
