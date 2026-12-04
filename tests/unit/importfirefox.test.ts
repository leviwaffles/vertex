import { describe, expect, it } from 'vitest'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { firefoxBookmarks, firefoxProfiles, firefoxVisits } from '../../src/main/importfirefox'

const ini = `[Install4F96D1932A9F858E]
Default=abc.default-release

[Profile1]
Name=default
IsRelative=1
Path=xyz.default

[Profile0]
Name=default-release
IsRelative=1
Path=abc.default-release
Default=1

[Profile2]
Name=Work
IsRelative=0
Path=/data/ff-work

[General]
StartWithLastProfile=1
`

/** A small places.sqlite: the four roots, a folder, bookmarks (one not a web address) and visits. */
function places(): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  db.exec(`
    CREATE TABLE moz_places (id INTEGER PRIMARY KEY, url TEXT, title TEXT);
    CREATE TABLE moz_bookmarks (id INTEGER PRIMARY KEY, type INTEGER, fk INTEGER, parent INTEGER, position INTEGER, title TEXT, dateAdded INTEGER, guid TEXT);
    CREATE TABLE moz_historyvisits (id INTEGER PRIMARY KEY, place_id INTEGER, visit_date INTEGER);
    INSERT INTO moz_places VALUES (1, 'https://example.com/', 'Example'), (2, 'https://news.example/', 'News'), (3, 'place:sort=8', 'Recent'), (4, 'javascript:alert(1)', 'JS');
    INSERT INTO moz_bookmarks VALUES
      (1, 2, NULL, 0, 0, '', 0, 'root________'),
      (2, 2, NULL, 1, 0, 'menu', 0, 'menu________'),
      (3, 2, NULL, 1, 1, 'toolbar', 0, 'toolbar_____'),
      (5, 2, NULL, 1, 3, 'unfiled', 0, 'unfiled_____'),
      (6, 2, NULL, 1, 4, 'mobile', 0, 'mobile______'),
      (10, 1, 1, 3, 0, 'Example', 1700000000000000, 'a'),
      (11, 2, NULL, 3, 1, 'Reading', 1700000000000000, 'b'),
      (12, 1, 2, 11, 0, NULL, 1700000000000000, 'c'),
      (13, 1, 3, 2, 0, 'Recent', 0, 'd'),
      (14, 1, 4, 5, 0, 'JS', 0, 'e');
    INSERT INTO moz_historyvisits VALUES (1, 1, 1700000000000000), (2, 2, 1700000001000000), (3, 4, 1700000002000000);
  `)
  return db
}

describe('Firefox import', () => {
  it('lists the profiles in profiles.ini, relative and absolute', () => {
    const dir = path.join('home', '.mozilla', 'firefox')
    expect(firefoxProfiles(ini, dir)).toEqual([
      { name: 'default', path: path.join(dir, 'xyz.default') },
      { name: 'default-release', path: path.join(dir, 'abc.default-release') },
      { name: 'Work', path: '/data/ff-work' }
    ])
  })
  it('reads the toolbar with its folders; skips empty roots and addresses that aren’t web pages', () => {
    const tree = firefoxBookmarks(places())
    expect(tree.map((n) => n.title)).toEqual(['Bookmarks Toolbar'])
    const bar = tree[0]
    expect(bar.children?.map((n) => [n.type, n.title])).toEqual([
      ['bookmark', 'Example'],
      ['folder', 'Reading']
    ])
    const inner = bar.children![1].children![0]
    expect(inner).toMatchObject({ type: 'bookmark', title: 'https://news.example/', url: 'https://news.example/', createdAt: 1700000000000 })
  })
  it('reads visits oldest first, web addresses only, in milliseconds', () => {
    expect(firefoxVisits(places())).toEqual([
      { url: 'https://example.com/', title: 'Example', time: 1700000000000 },
      { url: 'https://news.example/', title: 'News', time: 1700000001000 }
    ])
  })
})
