// Small page thumbnails for "Jump back in". A page gets one a couple of seconds after it loads (at most
// once an hour per URL), never in private windows, kept as JPEGs in userData/thumbs (newest 400).
// Served as vertex://thumb/<hash>.jpg to Vertex's own pages only.
import type { WebContents } from 'electron'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { dataPath } from '../store'

const DIR = () => dataPath('thumbs')
const MAX = 400
const WIDTH = 320
const taken = new Map<string, number>()

export const thumbId = (url: string): string => crypto.createHash('sha1').update(url).digest('hex').slice(0, 24)
export const thumbFile = (id: string): string | null => (/^[0-9a-f]{24}$/.test(id) ? path.join(DIR(), `${id}.jpg`) : null)

export function hasThumb(url: string): boolean {
  const f = thumbFile(thumbId(url))
  return !!f && fs.existsSync(f)
}

/** Capture the page in `wc` (if it's still showing `url`) as a thumbnail. */
export function captureThumb(wc: WebContents, url: string): void {
  if (!/^https?:/.test(url)) return
  const last = taken.get(url) ?? 0
  if (Date.now() - last < 3600_000) return
  taken.set(url, Date.now())
  setTimeout(async () => {
    try {
      if (wc.isDestroyed() || wc.getURL() !== url) return
      const img = await wc.capturePage()
      if (img.isEmpty()) return
      const size = img.getSize()
      // Top of the page, 16:10.
      const crop = img.crop({ x: 0, y: 0, width: size.width, height: Math.min(size.height, Math.round(size.width * 0.625)) })
      const jpg = crop.resize({ width: WIDTH, quality: 'good' }).toJPEG(62)
      fs.mkdirSync(DIR(), { recursive: true })
      fs.writeFileSync(path.join(DIR(), `${thumbId(url)}.jpg`), jpg)
      prune()
    } catch {
      /* page went away */
    }
  }, 2000)
}

let pruneAt = 0
function prune(): void {
  if (Date.now() - pruneAt < 60_000) return
  pruneAt = Date.now()
  try {
    const files = fs.readdirSync(DIR()).map((n) => ({ n, t: fs.statSync(path.join(DIR(), n)).mtimeMs }))
    if (files.length <= MAX) return
    files.sort((a, b) => b.t - a.t)
    for (const f of files.slice(MAX)) fs.rmSync(path.join(DIR(), f.n), { force: true })
  } catch {
    /* ignore */
  }
}

export function clearThumbs(): void {
  fs.rmSync(DIR(), { recursive: true, force: true })
  taken.clear()
}
