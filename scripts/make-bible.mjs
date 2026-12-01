// Builds resources/bible/ from the four public-domain USFM downloads listed in resources/bible/SOURCES.md.
//   node scripts/make-bible.mjs <folder with bsb.zip, kjv.zip, web.zip, asv.zip>
// The results are committed, so this only runs again to take a newer edition. Each zip must match the
// hash below. Output: one brotli-compressed JSON file per book and index.json (counts and file hashes).
// The format is described in src/shared/bible/types.ts.
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

const SOURCES = {
  bsb: { file: 'bsb_usfm.zip', url: 'https://bereanbible.com/bsb_usfm.zip', sha256: 'be31ef23eb38492de9e6e17983b7d46a1a4abe010bd1ff2ad3e338795d21233d' },
  kjv: { file: 'eng-kjv2006_usfm.zip', url: 'https://ebible.org/Scriptures/eng-kjv2006_usfm.zip', sha256: 'b6faa67117ccaba49df9e7df224a553f11758ae7c5d58f0f7979e2b73ac4480b' },
  web: { file: 'engwebp_usfm.zip', url: 'https://ebible.org/Scriptures/engwebp_usfm.zip', sha256: 'a78b49d0faf717d128ff95ed89c237722197eaf70ba4f0c169d708795a43964d' },
  asv: { file: 'eng-asv_usfm.zip', url: 'https://ebible.org/Scriptures/eng-asv_usfm.zip', sha256: '00b7b6c76cb1eb67b22ca51bd5ac13c2df526c13e1c38e78b862a7a2367f7071' }
}
// USFM book id -> OSIS id, in canonical order.
const BOOKS = Object.entries({
  GEN: 'Gen', EXO: 'Exod', LEV: 'Lev', NUM: 'Num', DEU: 'Deut', JOS: 'Josh', JDG: 'Judg', RUT: 'Ruth', '1SA': '1Sam', '2SA': '2Sam',
  '1KI': '1Kgs', '2KI': '2Kgs', '1CH': '1Chr', '2CH': '2Chr', EZR: 'Ezra', NEH: 'Neh', EST: 'Esth', JOB: 'Job', PSA: 'Ps', PRO: 'Prov',
  ECC: 'Eccl', SNG: 'Song', ISA: 'Isa', JER: 'Jer', LAM: 'Lam', EZK: 'Ezek', DAN: 'Dan', HOS: 'Hos', JOL: 'Joel', AMO: 'Amos',
  OBA: 'Obad', JON: 'Jonah', MIC: 'Mic', NAM: 'Nah', HAB: 'Hab', ZEP: 'Zeph', HAG: 'Hag', ZEC: 'Zech', MAL: 'Mal',
  MAT: 'Matt', MRK: 'Mark', LUK: 'Luke', JHN: 'John', ACT: 'Acts', ROM: 'Rom', '1CO': '1Cor', '2CO': '2Cor', GAL: 'Gal', EPH: 'Eph',
  PHP: 'Phil', COL: 'Col', '1TH': '1Thess', '2TH': '2Thess', '1TI': '1Tim', '2TI': '2Tim', TIT: 'Titus', PHM: 'Phlm', HEB: 'Heb', JAS: 'Jas',
  '1PE': '1Pet', '2PE': '2Pet', '1JN': '1John', '2JN': '2John', '3JN': '3John', JUD: 'Jude', REV: 'Rev'
})

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex')

/** The files of a zip (stored or deflated; no zip64, no encryption). */
function unzip(buf) {
  let end = buf.length - 22
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--
  if (end < 0) throw new Error('not a zip')
  const out = new Map()
  let p = buf.readUInt32LE(end + 16)
  for (let i = buf.readUInt16LE(end + 10); i > 0; i--) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('bad zip directory')
    const method = buf.readUInt16LE(p + 10)
    const size = buf.readUInt32LE(p + 20)
    const n = buf.readUInt16LE(p + 28)
    const local = buf.readUInt32LE(p + 42)
    const name = buf.toString('utf8', p + 46, p + 46 + n)
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28)
    const data = buf.subarray(start, start + size)
    if (method !== 0 && method !== 8) throw new Error('unsupported zip method ' + method)
    out.set(name, method === 8 ? zlib.inflateRawSync(data) : data)
    p += 46 + n + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32)
  }
  return out
}

// Paragraph markers -> line kind: 0 new paragraph, 1 poetry or list line, 2 indented line.
const PARA = { p: 0, m: 0, mi: 0, nb: -1, pi1: 0, pc: 0, lf: 0, b: -1, q1: 1, q2: 2, q3: 2, qr: 2, li1: 1, li2: 2 }
const HEAD = new Set(['s1', 's2', 'ms', 'ms1', 'sp', 'qa', 'qc'])
const DROP = new Set(['id', 'ide', 'h', 'toc1', 'toc2', 'toc3', 'mt1', 'mt2', 'mt3', 'r', 'cl'])
// Character markers whose text stays in the verse. wj = words of Jesus.
const CHARS = new Set(['w', 'add', 'nd', 'wj', 'qs', 'tl', 'bk'])

/** Remove notes and cross-references (with everything inside them) and word attributes. */
const clean = (s) =>
  s
    .replace(/^﻿/, '')
    .replace(/\\r [^\r\n]*/g, '') // parallel passages under a heading
    .replace(/\\f [\s\S]*?\\f\*/g, '')
    .replace(/\\x [\s\S]*?\\x\*/g, '')
    .replace(/\|[^\\|]*(?=\\\+?w\*)/g, '')
    .replace(/\\\+/g, '\\')

export function parseUsfm(raw, where) {
  const tokens = clean(raw).split(/(\\[a-z]+\d?\*?)/)
  const chapters = []
  let ch = null
  let v = null // current verse number
  let mode = 'drop' // drop | verse | head | title
  let red = false
  let pending = 0 // line kind waiting for text, or null
  let head = ''
  const fail = (m) => {
    throw new Error(`${where} ${chapters.length}:${v}: ${m}`)
  }
  const endHead = () => {
    const t = head.replace(/\s+/g, ' ').trim()
    head = ''
    if (!t || !ch) return
    const last = ch.heads[ch.heads.length - 1]
    if (mode === 'title') {
      // "Psalms 1–41" under BOOK I is a heading, not a title.
      if (/^Psalms \d+–\d+$/.test(t) && last) last[1] += ` (${t})`
      else ch.title = ch.title ? `${ch.title} ${t}` : t
    } else if (mode === 'head') {
      // The Hebrew letter and its name come as two lines in the BSB.
      if (last && last[0] === (v ?? 0) + 1 && /^[֐-׿]$/.test(last[1])) last[1] += ` ${t}`
      else ch.heads.push([(v ?? 0) + 1, t])
    }
  }
  const text = (s) => {
    if (!s) return
    if (mode === 'head' || mode === 'title') head += s
    else if (mode === 'verse') {
      if (!s.trim() && pending !== null) return
      if (v === null) {
        if (s.trim()) fail('text before the first verse: ' + s.trim().slice(0, 40))
        return
      }
      const cur = ch.verses.get(v)
      if (pending !== null) {
        s = s.replace(/^\s+/, '')
        cur.parts.push({ br: pending })
        pending = null
      }
      cur.parts.push({ s, red })
    }
  }
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if (!t.startsWith('\\')) {
      text(t)
      continue
    }
    const close = t.endsWith('*')
    const m = t.slice(1, close ? -1 : undefined)
    const rest = () => tokens[i + 1] ?? ''
    if (CHARS.has(m)) {
      if (m === 'wj') red = !close
      // The one space after an opening marker belongs to the marker.
      if (!close) tokens[i + 1] = rest().replace(/^\s/, '')
      continue
    }
    if (close) fail('unexpected ' + t)
    if (m === 'c') {
      endHead()
      const n = /^\s+(\d+)\s/.exec(rest() + ' ')
      if (!n || Number(n[1]) !== chapters.length + 1) fail('chapter out of order')
      ch = { title: '', heads: [], verses: new Map() }
      chapters.push(ch)
      tokens[i + 1] = ''
      v = null
      pending = 0
      mode = 'verse'
    } else if (m === 'v') {
      const n = /^\s+(\d+)\s*/.exec(rest())
      if (!n || /^\s+\d+[-–,]/.test(rest())) fail('unsupported verse number')
      const num = Number(n[1])
      if (ch.verses.has(num) || num <= (v ?? 0)) fail('verse out of order: ' + num)
      v = num
      ch.verses.set(v, { parts: [] })
      tokens[i + 1] = rest().slice(n[0].length)
      // A psalm title that carries the verse number: the title stays a title.
      if (mode === 'head') fail('verse inside a heading')
    } else if (m in PARA) {
      endHead()
      mode = 'verse'
      if (PARA[m] >= 0) pending = pending === 0 ? (PARA[m] === 0 ? 0 : 10 + PARA[m]) : PARA[m]
      else if (m === 'b') pending = 0
      tokens[i + 1] = rest().replace(/^\s+/, '')
    } else if (m === 'd') {
      endHead()
      // In Psalm 119 it's an acrostic letter. Elsewhere, after verse text, it's a closing line of that
      // verse (Habakkuk 3:19 only); before it, a psalm title.
      const started = v !== null && ch.verses.get(v).parts.some((x) => x.s?.trim())
      const acrostic = where.endsWith(' Ps') && chapters.length === 119
      mode = acrostic ? 'head' : started ? 'verse' : 'title'
      if (mode === 'verse' && !(where.endsWith(' Hab') && v === 19)) fail('closing line')
      pending = 0
    } else if (HEAD.has(m)) {
      endHead()
      mode = 'head'
      pending = 0
    } else if (DROP.has(m)) {
      endHead()
      mode = 'drop'
    } else fail('unknown marker ' + t)
  }
  endHead()

  return chapters.map((c) => {
    const size = Math.max(0, ...c.verses.keys())
    const out = { v: [] }
    const lines = {}
    const redRanges = {}
    for (let n = 1; n <= size; n++) {
      const cur = c.verses.get(n)
      let s = ''
      const br = []
      const rr = []
      for (const part of cur?.parts ?? []) {
        if (part.br !== undefined) {
          s = s.replace(/\s+$/, '')
          // Offset of the first character of the new line (one space separates lines in the plain text).
          br.push([s ? s.length + 1 : 0, part.br >= 10 ? part.br - 10 + 2 : part.br])
          if (s) s += ' '
          continue
        }
        let add = part.s.replace(/\s+/g, ' ')
        if (!s || s.endsWith(' ')) add = add.replace(/^ /, '')
        if (!add) continue
        if (part.red && add.trim()) {
          const prev = rr[rr.length - 1]
          if (prev && !s.slice(prev[1]).trim()) prev[1] = s.length + add.length
          else rr.push([s.length, s.length + add.length])
        }
        s += add
      }
      s = s.replace(/\s+$/, '')
      if (/¶|[^.] [,;:!?]|[a-z] \.(?! \.)|[a-z][.,:][A-Za-z]/.test(s)) [s] = tidy(s, br, rr)
      for (const r of rr) while (r[1] > s.length || s[r[1] - 1] === ' ') r[1]--
      out.v.push(s || null)
      // A break at the very end (blank tail) says nothing.
      const good = br.filter((b) => b[0] < s.length || b[0] === 0)
      if (s && good.length) lines[n] = good
      if (rr.length) redRanges[n] = rr
    }
    if (c.title) out.t = c.title
    if (c.heads.length) out.h = c.heads
    if (Object.keys(lines).length) out.l = lines
    if (Object.keys(redRanges).length) out.r = redRanges
    return out
  })
}

/**
 * Whitespace only: the KJV's pilcrows become paragraph breaks, and a stray space a source leaves before
 * punctuation ("goodbye .") goes, and one it leaves out after punctuation (three in the BSB) comes back. Offsets of line breaks and red ranges move along.
 */
function tidy(s, br, rr) {
  const gap = /(?<=[a-z][.,:])(?=[A-Za-z])/.exec(s)
  if (gap) {
    s = s.slice(0, gap.index) + ' ' + s.slice(gap.index)
    for (const x of [...br, ...rr]) for (const i of [0, 1]) if ((i === 0 || rr.includes(x)) && x[i] >= gap.index) x[i]++
  }
  for (;;) {
    const m = /¶ ?|(?<=[A-Za-z’”]) (?=[,;:!?]|\.(?! \.))/.exec(s)
    if (!m) return [s]
    const at = m.index
    const n = m[0].length
    if (m[0][0] === '¶' && !br.some((x) => x[0] === at)) {
      br.push([at, 0])
      br.sort((x, y) => x[0] - y[0])
    }
    s = s.slice(0, at) + s.slice(at + n)
    const move = (x) => (x > at ? Math.max(at, x - n) : x)
    for (const x of br) x[0] = move(x[0])
    for (const x of rr) (x[0] = move(x[0])), (x[1] = move(x[1]))
  }
}

function main() {
  const dir = process.argv[2]
  if (!dir) throw new Error('usage: node scripts/make-bible.mjs <folder with the zips>')
  const outDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'resources', 'bible')
  const index = { format: 1, translations: {} }
  for (const [id, src] of Object.entries(SOURCES)) {
    const zip = fs.readFileSync(path.join(dir, id + '.zip'))
    if (sha(zip) !== src.sha256) throw new Error(`${id}.zip is not the expected edition`)
    const texts = new Map()
    for (const [name, data] of unzip(zip)) {
      if (!name.endsWith('.usfm')) continue
      const s = data.toString('utf8')
      const code = /\\id (\w{3})/.exec(s)?.[1]
      if (code) texts.set(code, s)
    }
    fs.rmSync(path.join(outDir, id), { recursive: true, force: true })
    fs.mkdirSync(path.join(outDir, id), { recursive: true })
    const info = { source: src, verses: 0, omitted: [], redLetter: false, books: {} }
    let bytes = 0
    for (const [code, osis] of BOOKS) {
      const chapters = parseUsfm(texts.get(code), `${id} ${osis}`)
      const json = Buffer.from(JSON.stringify({ f: 1, t: id, b: osis, c: chapters }))
      const packed = zlib.brotliCompressSync(json, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_LGWIN]: 22, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: json.length } })
      fs.writeFileSync(path.join(outDir, id, osis + '.br'), packed)
      bytes += packed.length
      chapters.forEach((c, i) =>
        c.v.forEach((t, j) => {
          if (t) info.verses++
          else info.omitted.push(`${osis}.${i + 1}.${j + 1}`)
        })
      )
      if (chapters.some((c) => c.r)) info.redLetter = true
      info.books[osis] = { sha256: sha(packed), verses: chapters.map((c) => c.v.length) }
    }
    index.translations[id] = info
    console.log(id, info.verses, 'verses,', bytes, 'bytes, red letter', info.redLetter, 'omitted', info.omitted.join(' '))
  }
  fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify(index) + '\n')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
