// Draws the Vertex logo (default accents) into build/icon.ico + build/icon.png with no image libraries:
// anti-aliased capsules via 4x4 supersampling, a tiny PNG encoder (zlib), and an ICO container of PNGs.
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const out = path.join(root, 'build')
fs.mkdirSync(out, { recursive: true })

// Keep in sync with src/shared/logo.ts
const POINT = { x: 50, y: 54 }
const ENDS = [{ x: 16, y: 22 }, { x: 86, y: 30 }, { x: 42, y: 90 }]
const COLORS = ['#051436', '#6C8EBF', '#D9826B']
const DOT = '#051436'
const BG = '#FCFBF4'

const hex = (c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)]

function segDist(px, py, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y
  const t = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / (dx * dx + dy * dy)))
  const x = a.x + t * dx, y = a.y + t * dy
  return Math.hypot(px - x, py - y)
}

function render(size) {
  const px = Buffer.alloc(size * size * 4)
  const S = 4
  const pad = size >= 48 ? 0.06 : 0.02 // rounded tile padding
  const sw = size <= 24 ? 11 : 9.5 // thicker strokes at tiny sizes
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0
      for (let sy = 0; sy < S; sy++) {
        for (let sx = 0; sx < S; sx++) {
          const u = ((x + (sx + 0.5) / S) / size) * 100
          const v = ((y + (sy + 0.5) / S) / size) * 100
          // tile background: rounded square
          const p = pad * 100, rad = 22
          const qx = Math.max(p + rad - u, 0, u - (100 - p - rad))
          const qy = Math.max(p + rad - v, 0, v - (100 - p - rad))
          const inTile = Math.hypot(qx, qy) <= rad
          if (!inTile) continue
          let col = hex(BG)
          const k = size >= 48 ? 0.8 : 0.92
          const lu = 50 + (u - 50) / k, lv = 50 + (v - 50) / k
          // lines (later lines drawn over earlier)
          for (let i = 0; i < 3; i++) if (segDist(lu, lv, POINT, ENDS[i]) <= sw / 2) col = hex(COLORS[i])
          if (Math.hypot(lu - POINT.x, lv - POINT.y) <= sw * 1.15) col = hex(DOT)
          r += col[0]; g += col[1]; b += col[2]; a += 255
        }
      }
      const n = S * S
      const i = (y * size + x) * 4
      const cov = a / n / 255
      px[i] = cov ? r / (a / 255) : 0
      px[i + 1] = cov ? g / (a / 255) : 0
      px[i + 2] = cov ? b / (a / 255) : 0
      px[i + 3] = Math.round(a / n)
    }
  }
  return px
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(buf) {
  let c = 0xffffffff
  for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}
function png(size, rgba) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  const raw = Buffer.alloc(size * (size * 4 + 1))
  for (let y = 0; y < size; y++) rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4)
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))])
}

const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256]
const pngs = sizes.map((s) => png(s, render(s)))
const header = Buffer.alloc(6)
header.writeUInt16LE(0, 0)
header.writeUInt16LE(1, 2)
header.writeUInt16LE(sizes.length, 4)
let offset = 6 + 16 * sizes.length
const dir = sizes.map((s, i) => {
  const e = Buffer.alloc(16)
  e[0] = s >= 256 ? 0 : s
  e[1] = s >= 256 ? 0 : s
  e.writeUInt16LE(1, 4)
  e.writeUInt16LE(32, 6)
  e.writeUInt32LE(pngs[i].length, 8)
  e.writeUInt32LE(offset, 12)
  offset += pngs[i].length
  return e
})
fs.writeFileSync(path.join(out, 'icon.ico'), Buffer.concat([header, ...dir, ...pngs]))
fs.writeFileSync(path.join(out, 'icon.png'), png(512, render(512)))
console.log('icons written to build/')
