import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ net: {}, protocol: {}, app: { getPath: () => '/tmp' } }))

const { safeJoin } = await import('../../src/main/protocol')

describe('vertex:// path safety', () => {
  const root = process.platform === 'win32' ? 'C:\\vx\\renderer' : '/vx/renderer'
  it('serves files inside the root', () => {
    expect(safeJoin(root, '/assets/app.js')).toMatch(/assets[\\/]app\.js$/)
  })
  it('blocks traversal', () => {
    for (const p of ['/../../Windows/win.ini', '/..%2f..%2fsecret', '/%2e%2e/%2e%2e/x', '/a/../../b', '/\0x']) {
      const r = safeJoin(root, p)
      if (r) expect(r.startsWith(root)).toBe(true)
    }
  })
})
