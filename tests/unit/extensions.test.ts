import { describe, expect, it } from 'vitest'
import { describeAccess, grantedAccess, hasHostAccess, isExtensionId, matchesPattern, newAccess } from '../../src/shared/extensions'

describe('match patterns', () => {
  it('matches like Chrome', () => {
    expect(matchesPattern('<all_urls>', 'https://example.com/a')).toBe(true)
    expect(matchesPattern('*://*/*', 'http://x.test/')).toBe(true)
    expect(matchesPattern('https://*.google.com/*', 'https://mail.google.com/mail')).toBe(true)
    expect(matchesPattern('https://*.google.com/*', 'https://google.com/')).toBe(true)
    expect(matchesPattern('https://*.google.com/*', 'https://google.com.evil.test/')).toBe(false)
    expect(matchesPattern('https://example.com/docs/*', 'https://example.com/blog')).toBe(false)
    expect(matchesPattern('http://example.com/*', 'https://example.com/')).toBe(false)
  })

  it('never matches Vertex pages, files or other schemes', () => {
    for (const url of ['vertex://settings/', 'vertex://chrome/', 'file:///C:/x.html', 'chrome-extension://abc/x.html', 'data:text/html,hi'])
      expect(matchesPattern('<all_urls>', url), url).toBe(false)
  })
})

describe('extension access', () => {
  const manifest = { permissions: ['storage', 'tabs', 'https://a.test/*'], host_permissions: ['https://b.test/*'], content_scripts: [{ matches: ['*://c.test/*'] }] }

  it('collects permissions, hosts and content-script sites', () => {
    expect(grantedAccess(manifest)).toEqual(['*://c.test/*', 'https://a.test/*', 'https://b.test/*', 'storage', 'tabs'])
    expect(hasHostAccess(grantedAccess(manifest), 'https://c.test/page')).toBe(true)
    expect(hasHostAccess(grantedAccess(manifest), 'https://d.test/')).toBe(false)
  })

  it('spots updates that ask for more', () => {
    expect(newAccess(['storage'], ['storage', '<all_urls>'])).toEqual(['<all_urls>'])
    expect(newAccess(['storage', 'tabs'], ['storage'])).toEqual([])
  })

  it('describes access in plain words', () => {
    expect(describeAccess(['<all_urls>', 'storage', 'nativeMessaging']).lines).toEqual([
      'Read and change everything on every website you visit',
      'Talk to programs installed on your computer (blocked in Vertex)'
    ])
    expect(describeAccess(['https://a.test/*']).lines[0]).toBe('Read and change your data on a.test')
    expect(describeAccess(['storage']).lines).toEqual([])
  })

  it('validates extension ids', () => {
    expect(isExtensionId('eimadpbcbfnmbkopoojfekhnkhdbieeh')).toBe(true)
    expect(isExtensionId('../../etc')).toBe(false)
  })
})

describe('extension URLs', () => {
  it('compares extensions by id, not by URL.origin (which is "null" for chrome-extension:)', async () => {
    const { extensionIdOf, sameExtension } = await import('../../src/shared/extensions')
    const a = 'chrome-extension://ijobgnihakpjgpmbfiakhmleeigldhib/options.html'
    const b = 'chrome-extension://eimadpbcbfnmbkopoojfekhnkhdbieeh/popup.html'
    expect(new URL(a).origin).toBe(new URL(b).origin) // the trap
    expect(extensionIdOf(a)).toBe('ijobgnihakpjgpmbfiakhmleeigldhib')
    expect(sameExtension(a, 'chrome-extension://ijobgnihakpjgpmbfiakhmleeigldhib/x')).toBe(true)
    expect(sameExtension(a, b)).toBe(false)
    expect(extensionIdOf('https://ijobgnihakpjgpmbfiakhmleeigldhib/')).toBeNull()
  })
})

describe('extension shortcuts', () => {
  it('reads declared commands and their Windows shortcuts', async () => {
    const { extensionCommands } = await import('../../src/shared/extensions')
    const cmds = extensionCommands({
      commands: {
        _execute_action: { suggested_key: { default: 'Alt+Shift+K' } },
        toggle: { description: 'Toggle current site', suggested_key: { default: 'Alt+Shift+D', windows: 'Ctrl+Shift+Comma' } },
        quiet: { description: 'No key' },
        '../bad': { description: 'x' }
      }
    })
    expect(cmds).toEqual([
      { name: '_execute_action', description: 'Open the extension', suggested: 'Alt+Shift+K' },
      { name: 'toggle', description: 'Toggle current site', suggested: 'Ctrl+Shift+,' },
      { name: 'quiet', description: 'No key', suggested: '' }
    ])
  })

  it('never binds a bare key', async () => {
    const { normalizeExtShortcut } = await import('../../src/shared/extensions')
    expect(normalizeExtShortcut('K')).toBe('')
    expect(normalizeExtShortcut('alt+shift+d')).toBe('Alt+Shift+D')
  })
})
