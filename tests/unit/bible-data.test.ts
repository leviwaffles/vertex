import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { BOOKS } from '../../src/shared/bible/books'
import { TRANSLATION_IDS, type StoredChapter, type TranslationId } from '../../src/shared/bible/types'
import { readBook, readChapter, readIndex, type BibleIndexFile } from '../../src/main/bible/text'
import { findMarks, fold, ftsExpression, parseQuery } from '../../src/main/bible/query'
import { BibleSearchDb, isDamaged } from '../../src/main/bible/searchdb'

const dir = path.resolve('resources/bible')
const texts = {} as Record<TranslationId, Record<string, StoredChapter[]>>
let index: BibleIndexFile

beforeAll(async () => {
  index = await readIndex(dir)
  for (const t of TRANSLATION_IDS) {
    texts[t] = {}
    for (const b of BOOKS) texts[t][b.osis] = await readBook(dir, t, b.osis)
  }
}, 60_000)

// The 16 verses the critical text leaves out, omitted by the BSB and ASV (they are in footnotes there).
const VARIANTS =
  'Matt.17.21 Matt.18.11 Matt.23.14 Mark.7.16 Mark.9.44 Mark.9.46 Mark.11.26 Mark.15.28 Luke.17.36 Luke.23.17 John.5.4 Acts.8.37 Acts.15.34 Acts.24.7 Acts.28.29 Rom.16.24'.split(' ')

describe('bundled texts', () => {
  it('stay under 21 MB', () => {
    let bytes = 0
    for (const f of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) if (f.isFile()) bytes += fs.statSync(path.join(f.parentPath, f.name)).size
    expect(bytes).toBeLessThan(21 * 1024 * 1024)
  })

  it.each(TRANSLATION_IDS)('%s: files match their hashes; every book and chapter is there', (t) => {
    for (const b of BOOKS) {
      const file = fs.readFileSync(path.join(dir, t, b.osis + '.br'))
      expect(crypto.createHash('sha256').update(file).digest('hex'), b.osis).toBe(index.translations[t].books[b.osis].sha256)
      expect(texts[t][b.osis], b.osis).toHaveLength(b.chapters)
      expect(texts[t][b.osis].map((c) => c.v.length)).toEqual(index.translations[t].books[b.osis].verses)
    }
  })

  // Verses with text, and verse numbers without.
  it.each([
    ['kjv', 31102, []],
    ['bsb', 31086, VARIANTS],
    ['asv', 31086, VARIANTS],
    ['web', 31098, ['Luke.17.36', 'Acts.8.37', 'Acts.15.34', 'Acts.24.7', 'Rom.16.25']]
  ] as [TranslationId, number, string[]][])('%s: %i verses', (t, want, omitted) => {
    let n = 0
    const gone: string[] = []
    for (const b of BOOKS) texts[t][b.osis].forEach((c, i) => c.v.forEach((v, j) => (v ? n++ : gone.push(`${b.osis}.${i + 1}.${j + 1}`))))
    expect(n).toBe(want)
    expect(gone).toEqual(omitted)
    expect(index.translations[t].verses).toBe(want)
  })

  it('number verses alike, except where the WEB places Romans 16:25–27 at 14:24–26', () => {
    const diff: string[] = []
    for (const t of TRANSLATION_IDS)
      for (const b of BOOKS)
        texts[t][b.osis].forEach((c, i) => {
          const k = texts.kjv[b.osis][i].v.length
          if (c.v.length !== k) diff.push(`${t} ${b.osis} ${i + 1}: ${c.v.length} (KJV ${k})`)
        })
    expect(diff).toEqual(['web Rom 14: 26 (KJV 23)', 'web Rom 16: 25 (KJV 27)'])
  })

  it('known chapter sizes (KJV)', () => {
    const size = (b: string, c: number) => texts.kjv[b][c - 1].v.length
    expect([size('Gen', 1), size('Ps', 117), size('Ps', 119), size('John', 3), size('John', 11), size('Rev', 22), size('3John', 1)]).toEqual([31, 2, 176, 36, 57, 21, 14])
    const ot = BOOKS.filter((b) => b.testament === 'OT').reduce((n, b) => n + texts.kjv[b.osis].reduce((m, c) => m + c.v.length, 0), 0)
    expect(ot).toBe(23145)
  })

  it.each(TRANSLATION_IDS)('%s: clean text and valid offsets', (t) => {
    const bad: string[] = []
    for (const b of BOOKS)
      texts[t][b.osis].forEach((c, i) => {
        const at = `${b.osis} ${i + 1}`
        for (const [v, s] of c.h ?? []) if (!s || /[\\|¶]/.test(s) || v < 1 || v > c.v.length + 1) bad.push(`${at} heading ${v} ${s}`)
        if (c.t !== undefined && (!c.t || /[\\|¶]/.test(c.t))) bad.push(`${at} title`)
        c.v.forEach((s, j) => {
          if (s === null) return
          // Printable text only, single spaces, no leftover markup, notes or pilcrows.
          if (!s || s !== s.trim() || /\s\s|[^\S ]|[\\|{}<>*¶"]|\p{C}/u.test(s)) bad.push(`${at}:${j + 1} ${s.slice(0, 60)}`)
          let prev = -1
          for (const [o, k] of c.l?.[j + 1] ?? []) {
            if (o <= prev || o >= s.length || k < 0 || k > 4 || (o > 0 && s[o - 1] !== ' ') || s[o] === ' ') bad.push(`${at}:${j + 1} line ${o} ${k}`)
            prev = o
          }
          let end = -1
          for (const [x, y] of c.r?.[j + 1] ?? []) {
            if (x <= end || y <= x || y > s.length || s[x] === ' ' || s[y - 1] === ' ') bad.push(`${at}:${j + 1} red ${x} ${y}`)
            end = y
          }
        })
        for (const n of [...Object.keys(c.l ?? {}), ...Object.keys(c.r ?? {})]) if (!c.v[Number(n) - 1]) bad.push(`${at} marks on a missing verse ${n}`)
      })
    expect(bad).toEqual([])
  })

  it('psalm titles are not verse text', () => {
    for (const t of TRANSLATION_IDS) {
      const titles = texts[t].Ps.filter((c) => c.t).length
      expect(titles, t).toBe(116)
      expect(texts[t].Ps[2].t).toMatch(/^A Psalm (of|by) David/)
      expect(texts[t].Ps[2].v[0]).not.toMatch(/Absalom/)
    }
  })

  it('Psalm 119 has its 22 acrostic headings in every translation', () => {
    for (const t of TRANSLATION_IDS) {
      const heads = (texts[t].Ps[118].h ?? []).filter((h) => h[0] % 8 === 1 && /[A-Z]{2,}/.test(h[1]))
      expect(heads.length, t).toBe(22)
      for (const c of texts[t].Ps[118].v) expect(c).not.toMatch(/(?<!LORD|JEHOVAH|JAH)\b[A-Z]{2,}$/)
    }
  })

  it('words of Jesus: marked in BSB, KJV and WEB only', () => {
    for (const t of TRANSLATION_IDS) {
      const marked = BOOKS.filter((b) => texts[t][b.osis].some((c) => c.r)).map((b) => b.osis)
      expect(index.translations[t].redLetter).toBe(t !== 'asv')
      expect(marked.length > 0, t).toBe(t !== 'asv')
      if (t === 'asv') continue
      expect(marked).toEqual(expect.arrayContaining(['Matt', 'Mark', 'Luke', 'John', 'Rev']))
      expect(marked.every((b) => BOOKS.find((x) => x.osis === b)!.testament === 'NT')).toBe(true)
    }
  })
})

describe('loader', () => {
  it('reads one chapter', async () => {
    const c = await readChapter(dir, 'bsb', 'John', 3)
    expect(c.verses).toHaveLength(36)
    expect(c.verses[15]).toMatchObject({ n: 16, text: expect.stringMatching(/^For God so loved/) })
    expect(c.verses[2].red).toBeTruthy()
  })
  it('refuses anything that is not a chapter', async () => {
    for (const [t, b, c] of [
      ['bsb', 'John', 22],
      ['bsb', 'John', 0],
      ['bsb', 'John', 1.5],
      ['bsb', '../../secrets', 1],
      ['bsb', 'toString', 1],
      ['../kjv', 'John', 1],
      ['niv', 'John', 1]
    ] as [TranslationId, string, number][])
      await expect(readChapter(dir, t, b, c)).rejects.toThrow()
  })
})

describe('search', () => {
  const file = path.join(os.tmpdir(), `vx-bible-${process.pid}.sqlite`)
  let db: BibleSearchDb
  beforeAll(async () => {
    db = new BibleSearchDb(file, dir, index)
    expect(db.search('kjv', 'love', 13, 0)).toEqual({ ready: false, progress: 0, total: 0, hits: [] })
    await db.build('bsb')
    await db.build('kjv')
  }, 120_000)
  afterAll(() => {
    db.close()
    fs.rmSync(file, { force: true })
  })
  const refs = (t: TranslationId, q: string, n = 13) => db.search(t, q, n, 0).hits.map((h) => `${h.book}.${h.chapter}.${h.verse}`)

  it('agrees with a plain scan of the text', () => {
    for (const [t, q] of [
      ['bsb', 'grace '],
      ['bsb', 'living water '],
      ['kjv', 'charity '],
      ['kjv', 'judaea '],
      ['bsb', '"the Lord is my shepherd"'],
      ['bsb', "God's love "],
      ['kjv', 'the ']
    ] as [TranslationId, string][]) {
      const terms = parseQuery(q)
      let n = 0
      for (const b of BOOKS) for (const c of texts[t][b.osis]) for (const v of c.v) if (v && terms.every((x) => findMarks(v, [x]).length)) n++
      expect(n, q).toBeGreaterThan(0)
      expect(db.search(t, q, 1, 0).total, q).toBe(n)
    }
  })
  it('finds phrases, and words in any order', () => {
    expect(refs('bsb', '"the Lord is my shepherd"')).toEqual(['Ps.23.1'])
    expect(refs('bsb', 'shepherd want ')).toContain('Ps.23.1')
  })
  it('treats the last word as unfinished', () => {
    expect(db.search('bsb', 'shepher', 13, 0).total).toBeGreaterThan(db.search('bsb', 'shepherd ', 13, 0).total)
    expect(db.search('bsb', 'sheph ', 13, 0).total).toBe(0)
  })
  it('pages without gaps or repeats', () => {
    const all = db.search('bsb', 'mercy ', 1000, 0)
    expect(all.hits).toHaveLength(all.total)
    const ids = [...db.search('bsb', 'mercy ', 13, 0).hits, ...db.search('bsb', 'mercy ', 21, 13).hits]
    expect(ids).toEqual(all.hits.slice(0, 34))
  })
  it('takes FTS syntax and SQL as plain words', () => {
    for (const q of ['a OR b', 'NEAR(god love)', 'text:love', '"', '""', '-love', "'; DROP TABLE built; --", '*', 'love*', '^love', '(', '+', '\0', '“love”', '😀'])
      expect(() => db.search('bsb', q, 13, 0), q).not.toThrow()
    expect(db.search('bsb', '', 13, 0).total).toBe(0)
    expect(db.isReady('bsb')).toBe(true)
  })
  it('marks every hit', () => {
    for (const h of db.search('kjv', 'judaea', 13, 0).hits) {
      expect(h.marks.length).toBeGreaterThan(0)
      expect(fold(h.text.slice(...h.marks[0]))).toMatch(/^judaea/)
    }
  })
  it('keeps a finished index, rebuilds an outdated one, replaces a damaged one', async () => {
    const f2 = file + '2'
    const a = new BibleSearchDb(f2, dir, index)
    await a.build('asv')
    a.close()
    const b = new BibleSearchDb(f2, dir, index)
    expect(b.isReady('asv')).toBe(true)
    b.close()
    const changed = structuredClone(index)
    changed.translations.asv.books.Gen.sha256 = '0'.repeat(64)
    const c = new BibleSearchDb(f2, dir, changed)
    expect(c.isReady('asv')).toBe(false)
    c.close()
    fs.writeFileSync(f2, 'this is not a database '.repeat(500))
    const d = new BibleSearchDb(f2, dir, index)
    expect(d.isReady('asv')).toBe(false)
    d.close()
    fs.rmSync(f2)
    expect(isDamaged(new Error('busy'))).toBe(false)
  }, 60_000)
  it('leaves nothing behind when a build fails', async () => {
    const f3 = file + '3'
    const a = new BibleSearchDb(f3, path.join(dir, 'nowhere'), index)
    await expect(a.build('web')).rejects.toThrow()
    expect(a.isReady('web')).toBe(false)
    expect(a.progress('web')).toBe(0)
    a.close()
    fs.rmSync(f3)
  })
})

describe('query', () => {
  it('parses words, phrases and the word being typed', () => {
    expect(parseQuery('love "only begotten" nei')).toEqual([
      { words: ['love'], prefix: false },
      { words: ['only', 'begotten'], prefix: false },
      { words: ['nei'], prefix: true }
    ])
    expect(ftsExpression(parseQuery("God's lov"))).toBe('"god s" AND "lov" *')
    expect(parseQuery('a')[0].prefix).toBe(false)
  })
  it('merges overlapping marks', () => {
    expect(findMarks('holy, holy, holy', parseQuery('holy "holy holy"'))).toEqual([[0, 16]])
  })
})
