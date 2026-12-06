import { describe, expect, it } from 'vitest'
import { GOOGLE_APPS, googleUrl, shownApps } from '../../src/shared/widgets/google-apps'
import { CATALOG } from '../../src/shared/widgets/catalog'

describe('Google apps widget', () => {
  it('has the office apps, every link on Google over https, and an account in each', () => {
    for (const n of ['Docs', 'Sheets', 'Slides', 'Forms', 'Drive', 'Gmail', 'Calendar']) expect(GOOGLE_APPS.some((a) => a.name === n)).toBe(true)
    for (const a of GOOGLE_APPS)
      for (const t of [a.url, a.create].filter(Boolean) as string[]) {
        expect(t).toContain('{u}')
        const u = new URL(googleUrl(t, 0))
        expect(u.protocol).toBe('https:')
        expect(/(^|\.)(google|youtube)\.com$/.test(u.hostname), u.hostname).toBe(true)
      }
    expect(new Set(GOOGLE_APPS.map((a) => a.id)).size).toBe(GOOGLE_APPS.length)
  })
  it('puts the account number in, and ignores odd ones', () => {
    expect(googleUrl('https://docs.google.com/document/u/{u}/', 2)).toBe('https://docs.google.com/document/u/2/')
    expect(googleUrl('https://x.google.com/?authuser={u}', -1)).toBe('https://x.google.com/?authuser=0')
    expect(googleUrl('https://x.google.com/?authuser={u}', 1.5)).toBe('https://x.google.com/?authuser=0')
  })
  it('shows all, the Workspace set, or the picked ones', () => {
    expect(shownApps('all', {})).toHaveLength(GOOGLE_APPS.length)
    expect(shownApps('work', {}).every((a) => a.work)).toBe(true)
    expect(shownApps('pick', { app_youtube: false }).some((a) => a.id === 'youtube')).toBe(false)
  })
  it('is in the widget catalog with a toggle for each app', () => {
    const def = CATALOG.find((d) => d.type === 'googleapps')!
    expect(def).toBeTruthy()
    for (const a of GOOGLE_APPS) expect(def.settings.some((f) => f.key === `app_${a.id}`)).toBe(true)
  })
})
