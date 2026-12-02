import { afterEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { KeyStore, MAX_KEYS, type KeyCrypto } from '../../src/main/aikeys'

// Stand-in for DPAPI: reversible, but never the plain text.
const crypto: KeyCrypto = { available: () => true, encrypt: (s) => Buffer.from(s, 'utf8').reverse(), decrypt: (b) => Buffer.from(b).reverse().toString('utf8') }
const dirs: string[] = []
const store = (c = crypto) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'vx-keys-'))
  dirs.push(d)
  return { d, s: new KeyStore(() => path.join(d, 'ai-keys.json'), c, () => path.join(d, 'ai-key.bin')) }
}
afterEach(() => dirs.splice(0).forEach((d) => fs.rmSync(d, { recursive: true, force: true })))
const A = 'AIzaSyA-first-key-000000000000000aaaa'
const B = 'AIzaSyB-second-key-00000000000000bbbb'

describe('saved AI keys', () => {
  it('saves several, uses the newest, and never shows or stores a key in plain text', () => {
    const { d, s } = store()
    expect(s.add(A, 'Personal').ok).toBe(true)
    expect(s.add(B).ok).toBe(true)
    const l = s.list()
    expect(l.keys.map((k) => [k.name, k.hint])).toEqual([['Personal', 'aaaa'], ['Key 1', 'bbbb']])
    expect(s.get()).toBe(B)
    expect(JSON.stringify(l)).not.toContain('first-key')
    expect(fs.readFileSync(path.join(d, 'ai-keys.json'), 'utf8')).not.toContain('first-key')
  })
  it('selects, renames and keeps choices across restarts', () => {
    const { d, s } = store()
    s.add(A, 'One')
    const b = s.add(B, 'Two').id!
    const a = s.list().keys[0].id
    expect(s.select(a)).toBe(true)
    expect(s.get()).toBe(A)
    expect(s.get(b)).toBe(B)
    expect(s.rename(b, '  Work  ')).toBe(true)
    expect(s.rename(b, '   ')).toBe(false)
    expect(s.select('kunknown1')).toBe(false)
    const again = new KeyStore(() => path.join(d, 'ai-keys.json'), crypto)
    expect(again.list()).toMatchObject({ active: a, keys: [{ name: 'One' }, { name: 'Work' }] })
  })
  it('saving the same key again just switches to it', () => {
    const { s } = store()
    const a = s.add(A, 'One').id
    s.add(B, 'Two')
    const r = s.add(A)
    expect(r.id).toBe(a)
    expect(s.list().keys).toHaveLength(2)
    expect(s.list().active).toBe(a)
  })
  it('removing the key in use moves to another, and the last one leaves no file', () => {
    const { d, s } = store()
    const a = s.add(A).id!
    const b = s.add(B).id!
    expect(s.remove(b)).toBe(true)
    expect(s.list().active).toBe(a)
    expect(s.remove(a)).toBe(true)
    expect(s.list()).toEqual({ active: null, keys: [] })
    expect(s.get()).toBeNull()
    expect(fs.existsSync(path.join(d, 'ai-keys.json'))).toBe(false)
  })
  it('brings the old single key over once', () => {
    const { d, s } = store()
    fs.writeFileSync(path.join(d, 'ai-key.bin'), crypto.encrypt(A))
    expect(s.list().keys.map((k) => k.name)).toEqual(['My key'])
    expect(s.get()).toBe(A)
    expect(fs.existsSync(path.join(d, 'ai-key.bin'))).toBe(false)
  })
  it('refuses without encryption, and past the limit', () => {
    expect(store({ ...crypto, available: () => false }).s.add(A).ok).toBe(false)
    const { s } = store()
    for (let i = 0; i < MAX_KEYS; i++) expect(s.add(`AIzaSy-${String(i).padStart(30, '0')}`).ok).toBe(true)
    expect(s.add(B).ok).toBe(false)
  })
  it('ignores a damaged file', () => {
    const { d, s } = store()
    fs.writeFileSync(path.join(d, 'ai-keys.json'), '{"active":"x","keys":[{"id":"../bad","name":1}]}')
    expect(s.list()).toEqual({ active: null, keys: [] })
  })
})
