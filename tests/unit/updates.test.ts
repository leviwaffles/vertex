import { describe, expect, it } from 'vitest'
import { generateKeyPairSync, sign } from 'node:crypto'
import { checkUpdateSignature, signedText, UPDATE_PUBLIC_KEY } from '../../src/main/updatesig'

const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const pub = publicKey.export({ format: 'der', type: 'spki' }).toString('base64')
const sha = Buffer.alloc(64, 7).toString('base64')
const make = (over: Record<string, unknown> = {}) => {
  const base = { version: '1.2.3', files: [{ url: 'Vertex-Setup-1.2.3-x64.exe', sha512: sha, size: 1000 }] }
  return { ...base, vertexSignature: sign(null, Buffer.from(signedText(base)), privateKey).toString('base64'), path: 'x', releaseDate: 'y', ...over }
}

describe('update signatures', () => {
  it('accepts a release signed with the key', () => expect(checkUpdateSignature(make(), pub)).toBeNull())
  it('refuses an unsigned or badly signed release, or another key', () => {
    expect(checkUpdateSignature(make({ vertexSignature: undefined }), pub)).toMatch(/signed/)
    expect(checkUpdateSignature(make({ vertexSignature: Buffer.alloc(64).toString('base64') }), pub)).toMatch(/signature/)
    expect(checkUpdateSignature(make(), UPDATE_PUBLIC_KEY)).toMatch(/signature/)
  })
  it('refuses a release whose version, file, size or checksum was changed', () => {
    const f = make().files[0]
    expect(checkUpdateSignature(make({ version: '9.9.9' }), pub)).toMatch(/signature/)
    for (const files of [[{ ...f, sha512: Buffer.alloc(64, 8).toString('base64') }], [{ ...f, size: 1001 }], [{ ...f, url: 'Other.exe' }], [f, f]]) expect(checkUpdateSignature(make({ files }), pub)).toMatch(/signature/)
  })
  it('refuses odd shapes', () => {
    expect(checkUpdateSignature(null, pub)).not.toBeNull()
    expect(checkUpdateSignature(make({ files: [] }), pub)).not.toBeNull()
    expect(checkUpdateSignature(make({ packages: { x64: {} } }), pub)).not.toBeNull()
    for (const url of ['https://evil.example/a.exe', '../a.exe', 'a b.exe', 'a.msi']) expect(checkUpdateSignature(make({ files: [{ url, sha512: sha, size: 1 }] }), pub)).not.toBeNull()
  })
  it('Linux takes only a signed AppImage, Windows only a signed .exe', () => {
    const base = { version: '1.2.3', files: [{ url: 'Vertex-1.2.3-x86_64.AppImage', sha512: sha, size: 1000 }] }
    const linux = { ...base, vertexSignature: sign(null, Buffer.from(signedText(base)), privateKey).toString('base64') }
    expect(checkUpdateSignature(linux, pub, 'linux')).toBeNull()
    expect(checkUpdateSignature(linux, pub, 'win32')).toMatch(/odd file/)
    expect(checkUpdateSignature(make(), pub, 'linux')).toMatch(/odd file/)
    expect(checkUpdateSignature({ ...linux, version: '9.9.9' }, pub, 'linux')).toMatch(/signature/)
  })
  it('has a real public key built in', () => expect(UPDATE_PUBLIC_KEY).toMatch(/^MCowBQYDK2VwAyEA[A-Za-z0-9+/]{43}=$/))
})
