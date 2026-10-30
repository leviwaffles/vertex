// Favicons, optionally redrawn as monochrome "themed icons" in the accent for that role.
import { faviconFallback, hostOf } from '@shared/url'
import type { Settings } from '@shared/types'
import { h } from './dom'
import { icons } from './icons'

const cache = new Map<string, string>()

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = src
  })
}

/** Turn any favicon into a single-color glyph. Transparent icons use their alpha; opaque ones use contrast against their background. */
export async function themedIcon(src: string, color: string, size = 32): Promise<string> {
  const key = `${color}|${size}|${src}`
  const hit = cache.get(key)
  if (hit) return hit
  const img = await loadImage(src)
  const c = document.createElement('canvas')
  c.width = c.height = size
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(img, 0, 0, size, size)
  const data = ctx.getImageData(0, 0, size, size)
  const px = data.data
  let opaque = 0
  for (let i = 3; i < px.length; i += 4) if (px[i] > 200) opaque++
  const mostlyOpaque = opaque / (size * size) > 0.85
  // Background reference = average of the four corners.
  const corner = (x: number, y: number) => (y * size + x) * 4
  const cs = [corner(0, 0), corner(size - 1, 0), corner(0, size - 1), corner(size - 1, size - 1)]
  const bg = [0, 1, 2].map((k) => cs.reduce((s, i) => s + px[i + k], 0) / 4)
  const [cr, cg, cb] = [1, 3, 5].map((o) => parseInt(color.slice(o, o + 2), 16))
  for (let i = 0; i < px.length; i += 4) {
    let a: number
    if (mostlyOpaque) {
      const d = Math.abs(px[i] - bg[0]) + Math.abs(px[i + 1] - bg[1]) + Math.abs(px[i + 2] - bg[2])
      a = Math.min(255, d * 1.6)
    } else a = px[i + 3]
    px[i] = cr
    px[i + 1] = cg
    px[i + 2] = cb
    px[i + 3] = a
  }
  ctx.putImageData(data, 0, 0)
  const out = c.toDataURL()
  cache.set(key, out)
  return out
}

/** Renders a favicon element: themed, original, or a letter/globe fallback. */
export function faviconEl(url: string, src: string | undefined, s: Settings, roleColor: string, size = 16): HTMLElement {
  if (url.startsWith('vertex:')) return h('span.favicon', { html: icons.vertexPage, style: `width:${size}px;height:${size}px;color:${roleColor}` })
  if (!src) return h('span.favicon.letter', { style: `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.6)}px` }, faviconFallback(url))
  const host = hostOf(url)
  const themed = s.icons.themed && !s.sites[host]?.originalIcon
  const img = h('img', { alt: '', draggable: 'false', style: `width:${size}px;height:${size}px` }) as HTMLImageElement
  const el = h('span.favicon', { style: `width:${size}px;height:${size}px` }, img)
  if (themed) {
    themedIcon(src, roleColor).then((d) => (img.src = d)).catch(() => (img.src = src))
  } else img.src = src
  img.onerror = () => el.replaceWith(h('span.favicon.letter', { style: `width:${size}px;height:${size}px` }, faviconFallback(url)))
  return el
}
