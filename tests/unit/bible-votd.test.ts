import { beforeAll, describe, expect, it } from 'vitest'
import path from 'node:path'
import fs from 'node:fs'
import { TRANSLATION_IDS, type StoredChapter, type TranslationId } from '../../src/shared/bible/types'
import { readBook } from '../../src/main/bible/text'
import { VOTD_REFS, dayOfYear, savedIndex, votdIndex, votdRef } from '../../src/shared/bible/votd'

const dir = path.resolve('resources/bible')
const books = new Set(VOTD_REFS.map((r) => votdRef(r)?.book ?? ''))
const texts = {} as Record<TranslationId, Record<string, StoredChapter[]>>

beforeAll(async () => {
  for (const t of TRANSLATION_IDS) {
    texts[t] = {}
    for (const b of books) if (b) texts[t][b] = await readBook(dir, t, b)
  }
}, 60_000)

describe('Verse of the Day list', () => {
  it('has 377 entries, each one span of one chapter, none repeated or overlapping', () => {
    expect(VOTD_REFS.length).toBe(377)
    const seen = new Set<string>()
    for (const text of VOTD_REFS) {
      const r = votdRef(text)
      expect(r, text).not.toBeNull()
      expect(r!.end - r!.verse, text).toBeLessThanOrEqual(2)
      for (let v = r!.verse; v <= r!.end; v++) {
        const k = `${r!.book}.${r!.chapter}.${v}`
        expect(seen.has(k), k).toBe(false)
        seen.add(k)
      }
    }
  })

  it('is in all four bundled translations', () => {
    const report: string[] = []
    for (const text of VOTD_REFS) {
      const r = votdRef(text)!
      for (const t of TRANSLATION_IDS) {
        const c = texts[t][r.book][r.chapter - 1]
        for (let v = r.verse; v <= r.end; v++) expect(c?.v[v - 1], `${text} ${t}`).toBeTruthy()
      }
      if (process.env.VOTD_DUMP) {
        const c = texts.bsb[r.book][r.chapter - 1]
        const s = c.v.slice(r.verse - 1, r.end).join(' ')
        report.push(`${s.length}\t${text}\t${s}`)
      }
    }
    if (process.env.VOTD_DUMP) fs.writeFileSync(process.env.VOTD_DUMP, report.join('\n'))
  })

  it('picks by day of the year, with alternates', () => {
    expect(dayOfYear(new Date(2026, 0, 1))).toBe(1)
    expect(dayOfYear(new Date(2024, 11, 31))).toBe(366)
    expect(votdIndex(new Date(2026, 0, 1))).toBe(1)
    expect(votdIndex(new Date(2026, 0, 1), 376)).toBe(0)
    expect(votdIndex(new Date(2026, 0, 1, 23, 59))).toBe(votdIndex(new Date(2026, 0, 1, 0, 0)))
    expect(votdIndex(new Date(2026, 0, 2))).toBe(2)
  })

  it('picks from saved verses the same way all day', () => {
    const d = new Date(2026, 4, 5, 8)
    expect(savedIndex(d, 0, 7)).toBe(savedIndex(new Date(2026, 4, 5, 22), 0, 7))
    expect(savedIndex(d, 1, 7)).toBe((savedIndex(d, 0, 7) + 1) % 7)
    expect(savedIndex(d, 0, 0)).toBe(0)
  })
})
