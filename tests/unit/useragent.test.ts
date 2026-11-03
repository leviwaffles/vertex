import { describe, expect, it } from 'vitest'
import { cleanUserAgent } from '../../src/shared/useragent'

describe('user-agent', () => {
  it('drops the Electron and app tokens and reduces the Chrome version', () => {
    const electron = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) vertex/0.1.0 Chrome/142.0.7444.59 Electron/45.1.0 Safari/537.36'
    expect(cleanUserAgent(electron)).toBe('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36')
  })

  it('leaves a standard Chrome user-agent alone', () => {
    const chrome = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36'
    expect(cleanUserAgent(chrome)).toBe(chrome)
  })
})

describe('Google sign-in identity', () => {
  it('applies only to https://accounts.google.com', async () => {
    const { isGoogleSignIn } = await import('../../src/shared/useragent')
    expect(isGoogleSignIn('https://accounts.google.com/v3/signin/identifier?x=1')).toBe(true)
    expect(isGoogleSignIn('http://accounts.google.com/')).toBe(false)
    expect(isGoogleSignIn('https://mail.google.com/')).toBe(false)
    expect(isGoogleSignIn('https://accounts.google.com.evil.example/')).toBe(false)
    expect(isGoogleSignIn('https://evil.example/accounts.google.com')).toBe(false)
  })

  it('reports a current, already-released Firefox version', async () => {
    const { firefoxUserAgent } = await import('../../src/shared/useragent')
    expect(firefoxUserAgent(Date.UTC(2026, 10, 3))).toBe('Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:158.0) Gecko/20100101 Firefox/158.0')
    expect(firefoxUserAgent(Date.UTC(2027, 10, 3))).toMatch(/Firefox\/17[01]\.0$/)
  })
})
