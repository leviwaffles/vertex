// Short shareable board codes: "VXB1-" + base64url(deflate-raw(JSON)). Layout and settings only, never
// widget data (notes, to-dos) or keys. Decoding returns the raw export, which still has to go through
// importBoards() like any untrusted file.
import { exportBoards } from './collection'
import type { Board } from './model'

const PREFIX = 'VXB1-'
/** Longest code accepted, and the most its JSON may expand to. */
const MAX_CODE = 200_000
const MAX_JSON = 2_000_000

function toB64Url(bytes: Uint8Array): string {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
function fromB64Url(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4))
  return Uint8Array.from(b, (c) => c.charCodeAt(0))
}

async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream, limit = Infinity): Promise<Uint8Array> {
  const reader = new Blob([data as BlobPart]).stream().pipeThrough(stream).getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > limit) {
      await reader.cancel()
      throw new Error('That board code is too large.')
    }
    chunks.push(value)
  }
  const out = new Uint8Array(size)
  let at = 0
  for (const c of chunks) {
    out.set(c, at)
    at += c.length
  }
  return out
}

export async function encodeBoardCode(boards: Board[]): Promise<string> {
  const json = JSON.stringify(exportBoards(boards))
  return PREFIX + toB64Url(await pipe(new TextEncoder().encode(json), new CompressionStream('deflate-raw')))
}

/** The raw export inside a code (validate it with importBoards). */
export async function decodeBoardCode(code: string): Promise<unknown> {
  const c = code.trim().replace(/\s+/g, '')
  if (!c.startsWith(PREFIX)) throw new Error('That isn’t a Vertex board code (it should start with VXB1-).')
  if (c.length > MAX_CODE) throw new Error('That board code is too large.')
  try {
    const raw = await pipe(fromB64Url(c.slice(PREFIX.length)), new DecompressionStream('deflate-raw'), MAX_JSON)
    return JSON.parse(new TextDecoder().decode(raw))
  } catch (err) {
    if (err instanceof Error && /too large/.test(err.message)) throw err
    throw new Error('That board code is damaged or incomplete.')
  }
}
