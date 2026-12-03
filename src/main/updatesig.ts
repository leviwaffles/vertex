// Update signatures. Vertex's installer isn't code-signed, so every release is signed with an Ed25519
// key kept on the developer's PC (scripts/release.mjs). The signature covers the version and every file's
// name, size and SHA-512; electron-updater then checks the download against that SHA-512. A release that
// isn't signed by this key is refused before anything is downloaded, whoever controls the server.
// No Electron imports: unit-tested.
import { createPublicKey, verify } from 'node:crypto'

/** The public half of the release key (made by `node scripts/release.mjs --new-key`). */
export const UPDATE_PUBLIC_KEY = 'MCowBQYDK2VwAyEAda3Q/p2VN27qP8B8r5RQnYmRn6KqwK3G/8qmuahHZmM='

export interface SignedUpdate {
  version: string
  files: { url: string; sha512: string; size: number }[]
}

/** The exact text that is signed. Keep in step with scripts/release.mjs. */
export function signedText(u: SignedUpdate): string {
  return ['vertex-update-1', u.version, ...u.files.map((f) => `${f.url} ${f.size} ${f.sha512}`)].join('\n')
}

/** The installer each system takes: the Windows setup program, or the Linux AppImage. */
export const UPDATE_FILE: Record<'win32' | 'linux', RegExp> = {
  win32: /^[A-Za-z0-9._-]{1,120}\.exe$/,
  linux: /^[A-Za-z0-9._-]{1,120}\.AppImage$/
}

/** Null when the update info is correctly signed; otherwise why not. */
export function checkUpdateSignature(info: unknown, publicKey = UPDATE_PUBLIC_KEY, system: 'win32' | 'linux' = 'win32'): string | null {
  const i = (info ?? {}) as Record<string, unknown>
  const version = i.version
  const files = i.files
  const sig = i.vertexSignature
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) return 'The update has no valid version.'
  if (!Array.isArray(files) || !files.length || files.length > 4) return 'The update lists no files.'
  // Web-installer packages aren't covered by the signature, so they're never accepted.
  if (i.packages != null) return 'The update lists extra packages.'
  const clean: SignedUpdate['files'] = []
  for (const f of files as Record<string, unknown>[]) {
    // A plain file name on the update server, never another address, and this system's kind of installer.
    if (typeof f?.url !== 'string' || !UPDATE_FILE[system].test(f.url)) return 'The update has an odd file name.'
    if (typeof f.sha512 !== 'string' || !/^[A-Za-z0-9+/]{86}==$/.test(f.sha512)) return 'The update has no valid checksum.'
    if (typeof f.size !== 'number' || !Number.isInteger(f.size) || f.size <= 0) return 'The update has no valid size.'
    clean.push({ url: f.url, sha512: f.sha512, size: f.size })
  }
  if (typeof sig !== 'string' || sig.length > 200) return 'The update isn’t signed.'
  try {
    const key = createPublicKey({ key: Buffer.from(publicKey, 'base64'), format: 'der', type: 'spki' })
    if (verify(null, Buffer.from(signedText({ version, files: clean })), key, Buffer.from(sig, 'base64'))) return null
  } catch {
    /* falls through */
  }
  return 'The update’s signature isn’t valid, so Vertex didn’t download it.'
}
