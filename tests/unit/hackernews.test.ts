import { describe, expect, it } from 'vitest'
import { HN_ITEM, hnListUrl, parseHn } from '../../src/renderer/widgets/lib-hn'
import { checkUrl } from '../../src/main/widgets/fetchcore'
import { widgetDef } from '../../src/shared/widgets/catalog'

describe('Hacker News', () => {
  it('asks the right list, in one request, from the declared host', () => {
    const now = Date.UTC(2026, 11, 2)
    const q = (u: string) => new URL(u).searchParams
    expect(new URL(hnListUrl('front', 21)).pathname).toBe('/api/v1/search')
    expect(q(hnListUrl('front', 21)).get('tags')).toBe('front_page')
    expect(q(hnListUrl('front', 21)).get('hitsPerPage')).toBe('21')
    expect(new URL(hnListUrl('new', 5)).pathname).toBe('/api/v1/search_by_date')
    expect(q(hnListUrl('ask', 5)).get('tags')).toBe('ask_hn')
    expect(q(hnListUrl('show', 5)).get('tags')).toBe('show_hn')
    expect(q(hnListUrl('jobs', 5)).get('tags')).toBe('job')
    expect(q(hnListUrl('best', 5, 100, now)).get('numericFilters')).toBe(`points>=100,created_at_i>${now / 1000 - 86400}`)
    expect(q(hnListUrl('front', 999)).get('hitsPerPage')).toBe('50')
    const def = widgetDef('hackernews')!
    for (const list of ['front', 'best', 'new', 'ask', 'show', 'jobs'] as const) expect(checkUrl(hnListUrl(list, 10, 50), { def, settings: {}, localHosts: [] }).host).toBe('hn.algolia.com')
  })
  it('reads stories and keeps only safe links and text', () => {
    const out = parseHn(
      {
        hits: [
          { objectID: '42', title: '  A  story ', url: 'https://www.example.com/a', points: 12, num_comments: 3, author: 'pg', created_at_i: 1_700_000_000 },
          { objectID: '43', title: 'Ask HN: <b>hi</b>', url: null, points: 2, num_comments: 0, author: 'x', created_at_i: 1 },
          { objectID: '44', title: 'Bad link', url: 'javascript:alert(1)', points: -5 },
          { objectID: '../x', title: 'Bad id' },
          { objectID: '45' },
          null
        ]
      },
      'front'
    )
    expect(out.map((s) => s.id)).toEqual(['42', '43', '44'])
    expect(out[0]).toMatchObject({ title: 'A story', url: 'https://www.example.com/a', domain: 'example.com', points: 12, comments: 3, by: 'pg', time: 1_700_000_000_000 })
    expect(out[1]).toMatchObject({ title: 'Ask HN: <b>hi</b>', url: '', domain: '' })
    expect(out[2]).toMatchObject({ url: '', points: 0 })
    expect(HN_ITEM('42')).toBe('https://news.ycombinator.com/item?id=42')
    expect(() => parseHn({ nope: 1 }, 'front')).toThrow()
  })
  it('sorts best-of-day by points', () => {
    const out = parseHn({ hits: [{ objectID: '1', title: 'a', points: 5 }, { objectID: '2', title: 'b', points: 50 }] }, 'best')
    expect(out.map((s) => s.id)).toEqual(['2', '1'])
  })
})
