import { describe, expect, it } from 'vitest'
import { BOOKS, bookKey, findBook } from '../../src/shared/bible/books'
import { formatReference, osisReference, parseReference } from '../../src/shared/bible/reference'

const osis = (s: string) => {
  const r = parseReference(s)
  return r ? (r.spans.length ? osisReference(r) : r.book) : null
}

describe('reference parser', () => {
  // The prompt's own examples first.
  const good: [string, string][] = [
    ['John 3:16', 'John.3.16'],
    ['jn 3 16', 'John.3.16'],
    ['1 Cor 13:4-7', '1Cor.13.4-1Cor.13.7'],
    ['Ps 23', 'Ps.23'],
    ['Romans 8:28-39', 'Rom.8.28-Rom.8.39'],
    ['Gen 1:1–2:3', 'Gen.1.1-Gen.2.3'],
    ['Mt 5:3,5,7', 'Matt.5.3 Matt.5.5 Matt.5.7'],
    ['I John 1:9', '1John.1.9'],
    // Spacing, case, punctuation.
    ['  JOHN   3 : 16  ', 'John.3.16'],
    ['john3:16', 'John.3.16'],
    ['Jn. 3.16', 'John.3.16'],
    ['John 3v16', 'John.3.16'],
    ['John, 3:16.', 'John.3.16'],
    ['1cor13', '1Cor.13'],
    ['1Cor13:4', '1Cor.13.4'],
    ['1 cor. 13:4', '1Cor.13.4'],
    ['John 3:16 - 18', 'John.3.16-John.3.18'],
    ['John 3:16—18', 'John.3.16-John.3.18'],
    ['Ｊohn 3：16', 'John.3.16'],
    // Numbered books.
    ['II Timothy 3:16', '2Tim.3.16'],
    ['iii john 4', '3John.1.4'],
    ['1st Peter 5:7', '1Pet.5.7'],
    ['Second Corinthians 5:17', '2Cor.5.17'],
    ['First Kings 19:11-13', '1Kgs.19.11-1Kgs.19.13'],
    ['2 sam 7', '2Sam.7'],
    ['II Kings 2', '2Kgs.2'],
    // Words.
    ['John chapter 3 verse 16', 'John.3.16'],
    ['Psalm 119 verses 9 to 11', 'Ps.119.9-Ps.119.11'],
    ['Gospel of John 1:1', 'John.1.1'],
    ['Song of Songs 2:4', 'Song.2.4'],
    ['song of solomon 8:6-7', 'Song.8.6-Song.8.7'],
    ['Acts of the Apostles 2:38', 'Acts.2.38'],
    ['Rev 21 & 22', 'Rev.21 Rev.22'],
    // Ranges and lists.
    ['Ps 23-24', 'Ps.23-Ps.24'],
    ['Ps 1, 23, 150', 'Ps.1 Ps.23 Ps.150'],
    ['Matt 5:3-12, 14; 6:9-13', 'Matt.5.3-Matt.5.12 Matt.5.14 Matt.6.9-Matt.6.13'],
    ['Gen 1:1-2:3, 7', 'Gen.1.1-Gen.2.3 Gen.2.7'],
    ['Gen 1-2:3', 'Gen.1-Gen.2.3'],
    ['Rom 8:28f', 'Rom.8.28-Rom.8.29'],
    ['Rom 8:28ff', 'Rom.8.28-Rom.8'],
    ['Isa 53:4; 55', 'Isa.53.4 Isa.55'],
    // One-chapter books.
    ['Jude 5', 'Jude.1.5'],
    ['Jude 1', 'Jude.1'],
    ['Jude 1:24-25', 'Jude.1.24-Jude.1.25'],
    ['Philemon 4-7', 'Phlm.1.4-Phlm.1.7'],
    ['Obadiah 3, 5', 'Obad.1.3 Obad.1.5'],
    // Short and partial names.
    ['Is 53', 'Isa.53'],
    ['Php 4:13', 'Phil.4.13'],
    ['Phm 6', 'Phlm.1.6'],
    ['Habak 2:4', 'Hab.2.4'],
    ['Deuteron 6:4', 'Deut.6.4'],
    // Books alone.
    ['Mark', 'Mark'],
    ['1 John', '1John'],
    ['III John', '3John']
  ]
  it.each(good)('%s', (input, want) => {
    expect(osis(input)).toBe(want)
  })

  it.each([
    '', '   ', '3:16', 'love', 'love 3', 'I am the way', 'in the beginning', 'John loved', 'John 3:16 loved', 'Ps 151', 'Genesis 51', 'Jude 2:1',
    'John 0', 'John 3:0', 'John 3:16-3:12', 'John 5-3', 'John 3:-5', 'John 3,,5', 'John 3:16 18', 'Ph 1', 'Ju 1', '4 John 1', 'John 3:1234', 'Psalm 3:1-Psalm', 'for God so', 'is he',
    'x'.repeat(500)
  ])('not a reference: %s', (input) => {
    expect(parseReference(input)).toBeNull()
  })

  it('takes a half-typed verse as the chapter so far', () => {
    expect(osis('John 3:')).toBe('John.3')
  })

  it('stays fast on hostile input', () => {
    const t = performance.now()
    for (const s of ['1 '.repeat(100), 'a '.repeat(100), 'John ' + '1,'.repeat(97), 'i'.repeat(200), 'the book of '.repeat(16)]) parseReference(s)
    expect(performance.now() - t).toBeLessThan(150)
  })

  it('formats', () => {
    const f = (s: string, style?: 'short') => formatReference(parseReference(s)!, style)
    expect(f('jn 3 16')).toBe('John 3:16')
    expect(f('1co13:4-7', 'short')).toBe('1 Cor 13:4–7')
    expect(f('ps 23')).toBe('Psalm 23')
    expect(f('ps 23-24')).toBe('Psalms 23–24')
    expect(f('mt 5:3,5; 6:9')).toBe('Matthew 5:3, 5; 6:9')
    expect(f('gen 1:1-2:3')).toBe('Genesis 1:1–2:3')
    expect(f('gen 1-2:3')).toBe('Genesis 1:1–2:3')
    expect(f('rom 8:28ff')).toBe('Romans 8:28ff')
    expect(f('mark')).toBe('Mark')
  })

  it('reads back what it formats', () => {
    for (const [input] of good) {
      const r = parseReference(input)!
      if (osis(input)!.startsWith('Gen.1-Gen.2')) continue // "from chapter 1" is written as 1:1
      expect(parseReference(formatReference(r)), input).toEqual(r)
      expect(parseReference(formatReference(r, 'short')), input).toEqual(r)
    }
  })
})

describe('books table', () => {
  it('has 66 books and 1189 chapters in order', () => {
    expect(BOOKS).toHaveLength(66)
    expect(BOOKS.reduce((n, b) => n + b.chapters, 0)).toBe(1189)
    expect(BOOKS.filter((b) => b.testament === 'OT').reduce((n, b) => n + b.chapters, 0)).toBe(929)
    expect(BOOKS[0].osis).toBe('Gen')
    expect(BOOKS[65].osis).toBe('Rev')
  })
  it('has no abbreviation for two books', () => {
    const seen = new Map<string, string>()
    for (const b of BOOKS)
      for (const k of new Set([b.name, b.osis, ...b.abbr].map(bookKey))) {
        expect(seen.get(k) ?? b.osis, k).toBe(b.osis)
        seen.set(k, b.osis)
        expect(findBook(k)?.osis).toBe(b.osis)
      }
  })
})
