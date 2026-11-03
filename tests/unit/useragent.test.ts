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
