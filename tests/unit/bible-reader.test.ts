import { describe, expect, it } from 'vitest'
import path from 'node:path'
import { BOOKS } from '../../src/shared/bible/books'
import { TRANSLATION_IDS } from '../../src/shared/bible/types'
import { fromKjv, toKjv, verseKey } from '../../src/shared/bible/versemap'
import { cleanPos, stepChapter, START } from '../../src/shared/bible/position'
import { readIndex } from '../../src/main/bible/text'

describe('verse numbering', () => {
  it('maps the WEB’s Romans doxology to KJV numbering and back', () => {
    expect(toKjv('web', 'Rom', 14, 24)).toEqual({ chapter: 16, verse: 25 })
    expect(toKjv('web', 'Rom', 14, 26)).toEqual({ chapter: 16, verse: 27 })
    expect(toKjv('web', 'Rom', 14, 23)).toEqual({ chapter: 14, verse: 23 })
    expect(toKjv('web', 'Rom', 16, 25)).toBeNull()
    expect(toKjv('web', 'Rom', 16, 24)).toEqual({ chapter: 16, verse: 24 })
    expect(fromKjv('web', 'Rom', 16, 27)).toEqual({ chapter: 14, verse: 26 })
    expect(fromKjv('kjv', 'Rom', 16, 27)).toEqual({ chapter: 16, verse: 27 })
    expect(verseKey('web', 'Rom', 14, 25)).toBe('Rom.16.26')
    expect(verseKey('bsb', 'John', 3, 16)).toBe('John.3.16')
  })

  it('puts every verse of every translation on a different key, and back', async () => {
    const index = await readIndex(path.resolve('resources/bible'))
    for (const t of TRANSLATION_IDS) {
      const seen = new Set<string>()
      for (const b of BOOKS) {
        index.translations[t].books[b.osis].verses.forEach((count, i) => {
          for (let v = 1; v <= count; v++) {
            const k = toKjv(t, b.osis, i + 1, v)
            if (!k) continue
            const key = `${b.osis}.${k.chapter}.${k.verse}`
            expect(seen.has(key), `${t} ${key}`).toBe(false)
            seen.add(key)
            expect(fromKjv(t, b.osis, k.chapter, k.verse)).toEqual({ chapter: i + 1, verse: v })
          }
        })
      }
    }
  })
})

describe('reader position', () => {
  it('keeps a valid place and drops a damaged one', () => {
    expect(cleanPos({ book: 'Ps', chapter: 23, top: 4, t: 'kjv', t2: 'web', par: true, zoom: 2 })).toEqual({
      book: 'Ps',
      chapter: 23,
      top: 4,
      t: 'kjv',
      t2: 'web',
      par: true,
      zoom: 2
    })
    expect(cleanPos({ book: 'Ps', chapter: 151 })).toEqual({ book: 'Ps', chapter: 1, top: 1 })
    expect(cleanPos({ book: 'Nope', chapter: 1 })).toEqual(START)
    expect(cleanPos(null)).toEqual(START)
    expect(cleanPos({ book: 'John', chapter: 3, top: 0.5, t: 'niv', zoom: 7 })).toEqual({
      book: 'John',
      chapter: 3,
      top: 1
    })
  })

  it('steps across books and stops at the ends', () => {
    expect(stepChapter('John', 21, 1)).toEqual({ book: 'Acts', chapter: 1 })
    expect(stepChapter('Acts', 1, -1)).toEqual({ book: 'John', chapter: 21 })
    expect(stepChapter('Mal', 4, 1)).toEqual({ book: 'Matt', chapter: 1 })
    expect(stepChapter('Gen', 1, -1)).toBeNull()
    expect(stepChapter('Rev', 22, 1)).toBeNull()
    expect(stepChapter('Jude', 1, 1)).toEqual({ book: 'Rev', chapter: 1 })
  })
})
