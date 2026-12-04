// API keys and tokens for widgets. Encrypted with Windows DPAPI (safeStorage) in their own file, never
// in boards.json, widget data, settings, exports or share codes. The page can set or clear a key and
// ask which keys are set, but can never read one back: main puts the key into the outgoing request
// itself (see fetch.ts), and only toward that widget's allowed hosts.
import { safeStorage } from 'electron'
import { canEncrypt } from '../securestore'
import fs from 'node:fs'
import { dataPath, readJson, writeFileAtomic } from '../store'

const FILE = () => dataPath('widget-secrets.json')
const KEY = /^[A-Za-z0-9_-]{1,40}$/
const MAX = 4096

/** instanceId -> secret name -> base64 ciphertext */
type SecretFile = Record<string, Record<string, string>>

let cache: SecretFile | null = null

function load(): SecretFile {
  if (cache) return cache
  const raw = readJson(FILE())
  const out: SecretFile = {}
  if (raw && typeof raw === 'object') {
    for (const [id, m] of Object.entries(raw as Record<string, unknown>)) {
      if (!m || typeof m !== 'object') continue
      const keys = Object.entries(m as Record<string, unknown>).filter(([k, v]) => KEY.test(k) && typeof v === 'string')
      if (keys.length) out[id] = Object.fromEntries(keys) as Record<string, string>
    }
  }
  return (cache = out)
}

function persist(): void {
  try {
    if (!cache || !Object.keys(cache).length) fs.rmSync(FILE(), { force: true })
    else writeFileAtomic(FILE(), JSON.stringify(cache))
  } catch (err) {
    console.error('[widget secrets] save failed', err)
  }
}

export const secretsAvailable = (): boolean => canEncrypt()

export function setSecret(instanceId: string, name: string, value: string | null): void {
  if (!KEY.test(name)) throw new Error('Bad key name')
  const all = load()
  if (value === null || value === '') {
    if (all[instanceId]) {
      delete all[instanceId][name]
      if (!Object.keys(all[instanceId]).length) delete all[instanceId]
    }
  } else {
    if (value.length > MAX) throw new Error('That key is too long')
    if (!secretsAvailable()) throw new Error('Secure storage isn’t available, so Vertex won’t store the key.')
    all[instanceId] = { ...(all[instanceId] ?? {}), [name]: safeStorage.encryptString(value).toString('base64') }
  }
  persist()
}

/** Main-process only: the plain key, for putting into a request. */
export function getSecret(instanceId: string, name: string): string | null {
  const enc = load()[instanceId]?.[name]
  if (!enc || !secretsAvailable()) return null
  try {
    return safeStorage.decryptString(Buffer.from(enc, 'base64'))
  } catch {
    return null
  }
}

/** Which keys this widget has (names only). */
export function secretNames(instanceId: string): string[] {
  return Object.keys(load()[instanceId] ?? {})
}

export function dropSecrets(instanceId: string): void {
  const all = load()
  if (!all[instanceId]) return
  delete all[instanceId]
  persist()
}

/** A duplicated widget keeps working with the same key. */
export function copySecrets(from: string, to: string): void {
  const all = load()
  if (!all[from] || all[to]) return
  all[to] = { ...all[from] }
  persist()
}
