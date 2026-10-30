import { describe, expect, it } from 'vitest'
import { generatePassword, lookupHost, parseHosts, siteOfHost } from '../../src/shared/safety'

describe('dangerous-site lists', () => {
  const sets = { phishing: new Set(['evil-login.example', 'scam.co.uk']), malware: new Set(['bad.files.example']) }

  it('reads hosts files and skips comments, IPs and localhost', () => {
    const text = '# header\n0.0.0.0 evil-login.example\n0.0.0.0 localhost\n127.0.0.1 1.2.3.4\n0.0.0.0 Bad.Files.Example. # trailing\n\n'
    expect(parseHosts(text)).toEqual(['evil-login.example', 'bad.files.example'])
  })

  it('matches a listed host and its subdomains', () => {
    expect(lookupHost('evil-login.example', sets)).toBe('phishing')
    expect(lookupHost('secure.evil-login.example', sets)).toBe('phishing')
    expect(lookupHost('cdn.bad.files.example', sets)).toBe('malware')
  })

  it('never climbs past the registrable domain', () => {
    expect(lookupHost('files.example', sets)).toBeNull() // parent of a listed host is fine
    expect(lookupHost('shop.co.uk', { phishing: new Set(['co.uk']), malware: new Set() })).toBeNull()
    expect(lookupHost('a.scam.co.uk', sets)).toBe('phishing')
  })

  it('ignores unlisted sites', () => {
    expect(lookupHost('example.com', sets)).toBeNull()
  })
})

describe('site (eTLD+1) for cookie blocking', () => {
  it('uses the public suffix list', () => {
    expect(siteOfHost('www.bbc.co.uk')).toBe('bbc.co.uk')
    expect(siteOfHost('a.b.example.com')).toBe('example.com')
    expect(siteOfHost('alice.github.io')).toBe('alice.github.io')
    expect(siteOfHost('alice.github.io')).not.toBe(siteOfHost('bob.github.io'))
    expect(siteOfHost('192.168.1.10')).toBe('192.168.1.10')
  })
})

describe('generatePassword', () => {
  it('is long, mixed and different each time', () => {
    const seen = new Set<string>()
    for (let i = 0; i < 50; i++) {
      const p = generatePassword()
      expect(p).toHaveLength(20)
      expect(p).toMatch(/[a-z]/)
      expect(p).toMatch(/[A-Z]/)
      expect(p).toMatch(/[2-9]/)
      expect(p).toMatch(/[!#$%&*+\-=?@^_]/)
      expect(p).not.toMatch(/[lIO01]/)
      seen.add(p)
    }
    expect(seen.size).toBe(50)
  })
})
