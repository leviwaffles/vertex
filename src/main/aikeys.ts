// Saved Gemini API keys. Several can be kept, each with a name, and one is in use. Every key is
// encrypted on its own with Windows DPAPI (safeStorage) in ai-keys.json, never in settings.json or
// backups. Pages only ever see names and the last four characters, never a key.
// The crypto and the file are passed in, so this runs in unit tests without Electron.
import fs from 'node:fs'

export interface KeyCrypto {
  available(): boolean
  encrypt(plain: string): Buffer
  decrypt(data: Buffer): string
}

export interface KeyInfo {
  id: string
  name: string
  /** The key's last four characters, to tell keys apart. */
  hint: string
  addedAt: number
}

interface Stored extends KeyInfo {
  data: string // base64 ciphertext
}

interface KeyFile {
  active: string | null
  keys: Stored[]
}

export const MAX_KEYS = 20
const NAME_MAX = 40
const ID = /^k[a-z0-9]{4,20}$/

export class KeyStore {
  private cache: KeyFile | null = null

  constructor(
    private file: () => string,
    private crypto: KeyCrypto,
    /** The old single-key file, brought in once as the first saved key. */
    private legacy?: () => string
  ) {}

  private load(): KeyFile {
    if (this.cache) return this.cache
    let f: KeyFile = { active: null, keys: [] }
    try {
      const raw = JSON.parse(fs.readFileSync(this.file(), 'utf8')) as Partial<KeyFile>
      const keys = (Array.isArray(raw.keys) ? raw.keys : [])
        .filter((k): k is Stored => !!k && typeof k === 'object' && ID.test(k.id) && typeof k.data === 'string' && typeof k.name === 'string')
        .slice(0, MAX_KEYS)
        .map((k) => ({ id: k.id, name: k.name.slice(0, NAME_MAX) || 'Key', hint: typeof k.hint === 'string' ? k.hint.slice(-4) : '', addedAt: typeof k.addedAt === 'number' ? k.addedAt : 0, data: k.data }))
      f = { keys, active: keys.some((k) => k.id === raw.active) ? (raw.active as string) : (keys[0]?.id ?? null) }
    } catch {
      /* no file yet */
    }
    this.cache = f
    if (!f.keys.length) this.adoptLegacy()
    return this.cache
  }

  private adoptLegacy(): void {
    const old = this.legacy?.()
    if (!old || !fs.existsSync(old)) return
    try {
      const plain = this.crypto.decrypt(fs.readFileSync(old))
      const k = this.entry(plain, 'My key')
      this.cache = { active: k.id, keys: [k] }
      this.save()
      fs.rmSync(old, { force: true })
    } catch {
      /* unreadable (another Windows account): leave it */
    }
  }

  private entry(plain: string, name: string): Stored {
    return { id: `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: name.slice(0, NAME_MAX), hint: plain.slice(-4), addedAt: Date.now(), data: this.crypto.encrypt(plain).toString('base64') }
  }

  private save(): void {
    fs.writeFileSync(this.file(), JSON.stringify(this.cache), { mode: 0o600 })
  }

  private plain(k: Stored): string | null {
    try {
      return this.crypto.decrypt(Buffer.from(k.data, 'base64'))
    } catch {
      return null
    }
  }

  list(): { active: string | null; keys: KeyInfo[] } {
    const f = this.load()
    return { active: f.active, keys: f.keys.map(({ data: _d, ...k }) => (void _d, k)) }
  }

  /** The key in use (or a given one), decrypted. Main process only. */
  get(id?: string): string | null {
    const f = this.load()
    const k = f.keys.find((x) => x.id === (id ?? f.active))
    return k ? this.plain(k) : null
  }

  /** Save a key and use it. The same key saved again is just selected (and renamed if a name is given). */
  add(plain: string, name?: string): { ok: boolean; message: string; id?: string } {
    if (!this.crypto.available()) return { ok: false, message: 'Windows encryption isn’t available, so Vertex won’t store the key.' }
    const f = this.load()
    const same = f.keys.find((k) => this.plain(k) === plain)
    const label = (name ?? '').trim()
    if (same) {
      f.active = same.id
      if (label) same.name = label.slice(0, NAME_MAX)
      this.save()
      return { ok: true, message: `That key was already saved as “${same.name}”; it’s in use now.`, id: same.id }
    }
    if (f.keys.length >= MAX_KEYS) return { ok: false, message: `You have ${MAX_KEYS} keys, the most Vertex keeps. Remove one first.` }
    const k = this.entry(plain, label || this.freeName())
    f.keys.push(k)
    f.active = k.id
    this.save()
    return { ok: true, message: `Saved “${k.name}” and switched to it (encrypted with your Windows account).`, id: k.id }
  }

  private freeName(): string {
    const names = new Set(this.load().keys.map((k) => k.name))
    for (let n = 1; ; n++) if (!names.has(`Key ${n}`)) return `Key ${n}`
  }

  select(id: string): boolean {
    const f = this.load()
    if (!f.keys.some((k) => k.id === id)) return false
    f.active = id
    this.save()
    return true
  }

  rename(id: string, name: string): boolean {
    const k = this.load().keys.find((x) => x.id === id)
    const n = name.trim().slice(0, NAME_MAX)
    if (!k || !n) return false
    k.name = n
    this.save()
    return true
  }

  /** Remove a key. If it was in use, the next saved one is used. */
  remove(id: string): boolean {
    const f = this.load()
    const i = f.keys.findIndex((k) => k.id === id)
    if (i < 0) return false
    f.keys.splice(i, 1)
    if (f.active === id) f.active = f.keys[Math.min(i, f.keys.length - 1)]?.id ?? null
    if (f.keys.length) this.save()
    else fs.rmSync(this.file(), { force: true })
    return true
  }
}
