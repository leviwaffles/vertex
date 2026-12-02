import { describe, expect, it } from 'vitest'
import { cleanSites, normalizeSettings } from '../../src/shared/settings'

describe('site settings', () => {
  it('are kept when settings are saved (they used to be dropped)', () => {
    const s = normalizeSettings({ sites: { 'Example.com': { zoom: 1.5, forceDark: true, adblock: false, css: 'a{}', permissions: { geolocation: 'allow', media: 'deny', notifications: 'ask' }, apps: ['roblox-player'] } } })
    expect(s.sites).toEqual({ 'example.com': { zoom: 1.5, forceDark: true, adblock: false, css: 'a{}', permissions: { geolocation: 'allow', media: 'deny' }, apps: ['roblox-player'] } })
    expect(normalizeSettings(JSON.parse(JSON.stringify(s))).sites).toEqual(s.sites)
  })
  it('drop junk', () => {
    expect(cleanSites({ 'bad host!': { zoom: 2 }, 'a.com': { zoom: 99, blocked: 'yes', permissions: { usb: 'allow' }, apps: ['ok-app', 'Bad App', 3, 'javascript:'] }, 'b.com': 'nope', 'c.com': {} })).toEqual({ 'a.com': { apps: ['ok-app'] } })
    expect(cleanSites(null)).toEqual({})
  })
})
