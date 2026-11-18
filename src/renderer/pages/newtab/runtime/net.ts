// The page side of the widget data layer: ctx.fetch (through main's fetch service) and ctx.refresh
// (a polite refresh loop on the board's shared scheduler).
import type { WFetchOptions } from '@shared/ipc'
import { WidgetFetchError, type FetchResponse } from '../../../widgets/api'
import type { Scheduler } from './scheduler'
import { vx } from '../../../common/vx'

export async function widgetFetch(instanceId: string, preview: boolean, url: string, opts?: WFetchOptions): Promise<FetchResponse> {
  if (preview) throw new WidgetFetchError('blocked', 'Previews don’t connect to the internet')
  if (typeof url !== 'string' || url.length > 4096) throw new WidgetFetchError('blocked', 'That isn’t a web address')
  const r = await vx.invoke('wfetch', instanceId, url, opts)
  if (!r.ok) throw new WidgetFetchError(r.kind, r.message, r.status, r.retryAt)
  let parsed: { v: unknown } | null = null
  return {
    status: r.status,
    contentType: r.contentType,
    text: r.body,
    fetchedAt: r.fetchedAt,
    stale: r.stale,
    staleReason: r.staleReason,
    json<T>(): T {
      if (!parsed) {
        try {
          parsed = { v: JSON.parse(r.body) }
        } catch {
          throw new WidgetFetchError('type', 'The site didn’t send valid data')
        }
      }
      return parsed.v as T
    }
  }
}

const RETRY_BASE = 30_000

/**
 * Run `fn` now and every `ms` while the widget is active. Checks once a minute at most (or every `ms`
 * if shorter) whether a run is due, so a long interval doesn't keep a long timer. Skips while offline
 * and runs as soon as the computer is back online. Failures retry with backoff (or at the server's
 * retry time) instead of hammering the site.
 */
export function refreshLoop(
  scheduler: Scheduler,
  active: () => boolean,
  ms: number,
  fn: () => Promise<void> | void,
  onFail: (err: unknown, retry: () => void) => void,
  onError: (err: unknown) => void
): () => void {
  const every = Math.max(10_000, ms)
  let lastOk = -Infinity
  let failures = 0
  let retryAt = 0
  let running = false
  let cancelled = false
  const run = async (force = false) => {
    if (running || cancelled || !navigator.onLine) return
    const now = Date.now()
    if (!force && (failures ? now < retryAt : now - lastOk < every)) return
    running = true
    try {
      await fn()
      lastOk = Date.now()
      failures = 0
      retryAt = 0
    } catch (err) {
      failures++
      retryAt = err instanceof WidgetFetchError && err.retryAt > Date.now() ? err.retryAt : Date.now() + Math.min(every, RETRY_BASE * 2 ** (failures - 1))
      if (!cancelled) onFail(err, () => void run(true))
    } finally {
      running = false
    }
  }
  const tick = () => void run()
  const cancelTimer = scheduler.every(Math.min(every, 60_000), tick, active, onError, { immediate: true })
  const online = () => {
    if (active()) void run(true)
  }
  addEventListener('online', online)
  return () => {
    cancelled = true
    cancelTimer()
    removeEventListener('online', online)
  }
}
