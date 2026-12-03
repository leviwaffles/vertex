import { describe, expect, it } from 'vitest'
import { mobileUserAgent } from '../../src/shared/useragent'
import { mobileFrameStyle, PHONE_WIDTH } from '../../src/renderer/widgets/embed'

describe('Embed: mobile version', () => {
  it('asks as Chrome on Android, same version', () => {
    expect(mobileUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36')).toBe('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Mobile Safari/537.36')
  })
  it('lays the page out at a phone’s width and scales it to the widget', () => {
    expect(mobileFrameStyle(780, 600, false, 0, 0)).toBe(`width:${PHONE_WIDTH}px;height:calc(300px + 0px);transform:scale(2) translate(0px, 0px);transform-origin:0 0`)
    expect(mobileFrameStyle(195, 300, true, 10, 40)).toContain('height:calc(600px + 40px);transform:scale(0.5) translate(-10px, -40px)')
  })
})
