import { afterEach, describe, expect, it } from 'vitest'
import http from 'node:http'
import net from 'node:net'
import zlib from 'node:zlib'
import type { AddressInfo } from 'node:net'
import { checkUrl, cleanOptions } from '../../src/main/widgets/fetchcore'
import { requestOnce } from '../../src/main/widgets/transport'
import { isPrivateAddress } from '../../src/main/widgets/netguard'
import { exportBoards, importBoards } from '../../src/shared/widgets/collection'
import { cleanDoc, newBoard, newInstance, type Board } from '../../src/shared/widgets/model'
import { widgetDef } from '../../src/shared/widgets/catalog'

const copy = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T
const boardWith = (...list: [string, Record<string, unknown>][]): Board =>
  newBoard('B', list.map(([type, settings], i) => ({ ...newInstance(type, { x: 0, y: i * 4 }), settings })))

describe('imported boards load nothing from their own addresses until turned on', () => {
  const b = boardWith(['embed', { url: 'http://192.168.1.1/reboot' }], ['customdata', { url: 'https://track.example/x.json' }], ['clock', {}], ['customdata', {}])
  it('holds widgets that name addresses, and only those', () => {
    const held = importBoards(copy(exportBoards([b]))).boards[0].widgets.map((w) => !!w.held)
    expect(held).toEqual([true, true, false, false])
  })
  it('ignores a file that says it is not held, or is approved', () => {
    const evil = copy(exportBoards([b])) as unknown as { boards: { widgets: Record<string, unknown>[] }[] }
    for (const w of evil.boards[0].widgets) Object.assign(w, { held: false, approved: true })
    const ws = importBoards(evil).boards[0].widgets
    expect(ws[0].held).toBe(true)
    expect(ws.some((w) => w.approved)).toBe(false)
  })
  it('keeps your own decisions when you duplicate a board, and survives saving', () => {
    const src = { ...b, widgets: b.widgets.map((w, i) => (i === 0 ? { ...w, held: true } : w)) }
    const dup = importBoards(copy(exportBoards([src])), { hold: false }).boards[0]
    expect(dup.widgets.map((w) => !!w.held)).toEqual([true, false, false, false])
    expect(cleanDoc({ boards: [dup] })!.boards[0].widgets[0].held).toBe(true)
  })
  it('refuses a held widget’s requests', () => {
    const def = widgetDef('customdata')!
    const settings = { url: 'https://track.example/x.json' }
    expect(() => checkUrl(settings.url, { def, settings, localHosts: [], held: true })).toThrow(/imported/)
    expect(checkUrl(settings.url, { def, settings, localHosts: [] }).host).toBe('track.example')
  })
})

describe('keys', () => {
  it('can’t be sent as a header that changes the request', () => {
    for (const header of ['Host', 'cookie', 'Content-Length', 'Transfer-Encoding', 'proxy-authorization', 'sec-fetch-site']) expect(cleanOptions({ secret: { name: 'k', header } }).secret?.header).toBeUndefined()
    expect(cleanOptions({ secret: { name: 'k', header: 'X-API-Key' } }).secret?.header).toBe('X-API-Key')
  })
})

describe('addresses', () => {
  it('treats local-use NAT64 as private', () => {
    expect(isPrivateAddress('64:ff9b:1::808:808')).toBe(true)
    expect(isPrivateAddress('64:ff9b::808:808')).toBe(false)
  })
})

describe('requests always end', () => {
  const open: { close(): void }[] = []
  afterEach(() => {
    for (const s of open.splice(0)) s.close()
  })
  const opts = { method: 'GET' as const, headers: {}, timeoutMs: 200, maxBytes: 10_000, allowLocal: true }
  const serve = async (fn: http.RequestListener) => {
    const s = http.createServer(fn)
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', () => r()))
    open.push({ close: () => (s.closeAllConnections(), s.close()) })
    return new URL(`http://127.0.0.1:${(s.address() as AddressInfo).port}/`)
  }
  it('gives up on a server that drips bytes forever', async () => {
    const u = await serve((_q, res) => {
      const t = setInterval(() => res.write('x'), 50)
      res.on('close', () => clearInterval(t))
    })
    await expect(requestOnce(u, opts)).rejects.toMatchObject({ kind: 'timeout' })
  })
  it('gives up when a compressed answer is cut off', async () => {
    const gz = zlib.gzipSync('y'.repeat(5000))
    const s = net.createServer((c) => {
      c.on('error', () => undefined)
      c.once('data', () => {
        c.write(`HTTP/1.1 200 OK\r\ncontent-encoding: gzip\r\ncontent-length: ${gz.length}\r\n\r\n`)
        c.write(gz.subarray(0, 12))
        setTimeout(() => c.destroy(), 20)
      })
    })
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', () => r()))
    open.push(s)
    await expect(requestOnce(new URL(`http://127.0.0.1:${(s.address() as AddressInfo).port}/`), opts)).rejects.toMatchObject({ kind: 'offline' })
  })
})
