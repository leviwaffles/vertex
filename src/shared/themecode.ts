// Short shareable theme codes: "VX1-" + base64url(deflate-raw(JSON)).
import { cleanPalette, cleanTheme } from './settings'
import type { BackgroundSettings, Palette, Theme } from './types'

export interface ThemeBundle {
  theme: Theme
  palette: Palette
  background?: Partial<BackgroundSettings>
}

const PREFIX = 'VX1-'

function toB64Url(bytes: Uint8Array): string {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
function fromB64Url(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4))
  return Uint8Array.from(b, (c) => c.charCodeAt(0))
}

async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Response(new Blob([data as BlobPart]).stream().pipeThrough(stream))
  return new Uint8Array(await out.arrayBuffer())
}

export async function encodeThemeCode(bundle: ThemeBundle): Promise<string> {
  const json = JSON.stringify({ t: bundle.theme, p: bundle.palette, b: bundle.background })
  const packed = await pipe(new TextEncoder().encode(json), new CompressionStream('deflate-raw'))
  return PREFIX + toB64Url(packed)
}

export async function decodeThemeCode(code: string): Promise<ThemeBundle> {
  const c = code.trim()
  if (!c.startsWith(PREFIX)) throw new Error('That isn’t a Vertex theme code (it should start with VX1-).')
  let parsed: { t?: unknown; p?: unknown; b?: unknown }
  try {
    const raw = await pipe(fromB64Url(c.slice(PREFIX.length)), new DecompressionStream('deflate-raw'))
    parsed = JSON.parse(new TextDecoder().decode(raw))
  } catch {
    throw new Error('This theme code is damaged or incomplete.')
  }
  const theme = cleanTheme(parsed.t)
  const palette = cleanPalette(parsed.p)
  if (!theme || !palette) throw new Error('This theme code is missing colors.')
  return { theme, palette, background: parsed.b && typeof parsed.b === 'object' ? (parsed.b as Partial<BackgroundSettings>) : undefined }
}
