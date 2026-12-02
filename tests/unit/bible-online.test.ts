import { describe, expect, it } from 'vitest'
import {
  apiAttribution,
  esvEvict,
  esvMayKeep,
  esvQuery,
  osisOfUsfm,
  parseApiBible,
  parseEsv,
  usfmOf
} from '../../src/shared/bible/online'
import { BOOKS } from '../../src/shared/bible/books'

// Placeholder words only: the shapes come from the providers' documentation, not real scripture.
describe('ESV replies', () => {
  const reply = (text: string, first = 43003001) => ({
    query: 'John 3',
    canonical: 'John 3',
    parsed: [[first, first + 2]],
    passages: [text]
  })

  it('splits verses on [n] and keeps paragraphs and poetry lines', () => {
    const c = parseEsv(
      reply('[1] Alpha beta gamma.\n\n[2] Delta epsilon\nzeta eta.\n  [3] Theta iota.'),
      'John',
      3
    )
    expect(c.verses.map((v) => v.text)).toEqual([
      'Alpha beta gamma.',
      'Delta epsilon zeta eta.',
      'Theta iota.'
    ])
    expect(c.verses[0].lines).toBeUndefined()
    expect(c.verses[1].lines).toEqual([
      [0, 0],
      [14, 1]
    ])
    expect(c.verses[2].lines).toEqual([[0, 1]])
    expect(c.translation).toBe('esv')
    expect(c.attribution?.short).toBe('ESV')
    expect(c.attribution?.links[0].url).toBe('https://www.esv.org/')
  })

  it('leaves out verses the reply doesn’t have, and refuses another passage', () => {
    const c = parseEsv(reply('[1] Alpha. [3] Gamma.'), 'John', 3)
    expect(c.verses.map((v) => v.text)).toEqual(['Alpha.', null, 'Gamma.'])
    expect(() => parseEsv(reply('[1] Alpha.', 1001001), 'John', 3)).toThrow()
    expect(() => parseEsv({ passages: [] }, 'John', 3)).toThrow()
    expect(() => parseEsv(reply('<b>[1] A</b>'), 'John', 3).verses[0].text).not.toThrow()
    expect(parseEsv(reply('[1] <b>Alpha</b>\u0007 beta'), 'John', 3).verses[0].text).toBe('Alpha beta')
  })

  it('asks for a chapter by its book name', () => {
    expect(esvQuery('Song', 2)).toBe('Song of Solomon 2')
    expect(esvQuery('1Sam', 3)).toBe('1 Samuel 3')
  })
})

describe('API.Bible replies', () => {
  const att = apiAttribution('TST', 'Test Translation', '<p>© Test Publisher</p>')
  const t = (text: string, verseId: string) => ({ type: 'text', text, attrs: { verseId } })
  const v = (n: number) => ({
    name: 'verse',
    type: 'tag',
    attrs: { number: String(n), style: 'v' },
    items: [{ type: 'text', text: String(n) }]
  })
  const content = [
    { name: 'para', type: 'tag', attrs: { style: 'd' }, items: [{ type: 'text', text: 'A title line' }] },
    { name: 'para', type: 'tag', attrs: { style: 's1' }, items: [{ type: 'text', text: 'Section One' }] },
    {
      name: 'para',
      type: 'tag',
      attrs: { style: 'p' },
      items: [
        v(1),
        t('Alpha beta ', 'PSA.23.1'),
        { name: 'char', type: 'tag', attrs: { style: 'wj' }, items: [t('gamma delta', 'PSA.23.1')] },
        t('.', 'PSA.23.1'),
        { name: 'note', type: 'tag', items: [t('a note', 'PSA.23.1')] }
      ]
    },
    { name: 'para', type: 'tag', attrs: { style: 'q1' }, items: [v(2), t('Epsilon zeta,', 'PSA.23.2')] },
    { name: 'para', type: 'tag', attrs: { style: 'q2' }, items: [t('eta theta.', 'PSA.23.2')] },
    { name: 'para', type: 'tag', attrs: { style: 'b' }, items: [] },
    {
      name: 'para',
      type: 'tag',
      attrs: { style: 'q1' },
      items: [v(3), t('Iota.', 'PSA.23.3'), t('Other chapter', 'PSA.24.1')]
    }
  ]

  it('reads verses, the title, headings, lines and words of Jesus', () => {
    const c = parseApiBible({ data: { id: 'PSA.23', content }, meta: {} }, 'Ps', 23, att)
    expect(c.title).toBe('A title line')
    expect(c.headings).toEqual([[1, 'Section One']])
    expect(c.verses.map((x) => x.text)).toEqual([
      'Alpha beta gamma delta.',
      'Epsilon zeta, eta theta.',
      'Iota.'
    ])
    expect(c.verses[0].red).toEqual([[11, 22]])
    expect(c.verses[0].lines).toEqual([[0, 0]])
    expect(c.verses[1].lines).toEqual([
      [0, 1],
      [14, 2]
    ])
    expect(c.verses[2].lines).toEqual([[0, 3]])
    expect(c.attribution?.notice).toBe('Test Translation (TST). © Test Publisher')
    expect(c.attribution?.links[0].url).toBe('https://api.bible')
  })

  it('refuses another chapter or an empty reply', () => {
    expect(() => parseApiBible({ data: { id: 'PSA.24', content } }, 'Ps', 23, att)).toThrow()
    expect(() => parseApiBible({ data: { id: 'PSA.23', content: [] } }, 'Ps', 23, att)).toThrow()
    expect(() => parseApiBible({}, 'Ps', 23, att)).toThrow()
  })

  it('has a USFM code for every book', () => {
    expect(BOOKS.every((b) => osisOfUsfm(usfmOf(b.osis)!) === b.osis)).toBe(true)
    expect(usfmOf('John')).toBe('JHN')
    expect(usfmOf('Song')).toBe('SNG')
  })
})

describe('the ESV storage limit', () => {
  it('keeps at most 500 verses and less than half of any book', () => {
    expect(esvMayKeep('Ps', 176)).toBe(true)
    // Jude has one chapter: storing it would be the whole book.
    expect(esvMayKeep('Jude', 25)).toBe(false)
    const list = [
      { book: 'Ps', chapter: 119, verses: 176, used: 5 },
      { book: 'Gen', chapter: 1, verses: 31, used: 4 },
      { book: 'Isa', chapter: 40, verses: 31, used: 3 },
      { book: 'Ps', chapter: 78, verses: 72, used: 2 },
      { book: 'Matt', chapter: 26, verses: 75, used: 6 },
      { book: 'Luke', chapter: 1, verses: 80, used: 7 },
      { book: 'Acts', chapter: 7, verses: 60, used: 1 }
    ]
    const drop = esvEvict(list)
    const kept = list.filter((c) => !drop.includes(c))
    expect(kept.reduce((n, c) => n + c.verses, 0)).toBeLessThanOrEqual(500)
    expect(drop.map((c) => `${c.book} ${c.chapter}`)).toEqual(['Acts 7'])
    // Ruth has 85 verses: two of its chapters (22 + 23) would be over half.
    const ruth = esvEvict([
      { book: 'Ruth', chapter: 1, verses: 22, used: 2 },
      { book: 'Ruth', chapter: 2, verses: 23, used: 1 }
    ])
    expect(ruth.map((c) => c.chapter)).toEqual([2])
  })
})
