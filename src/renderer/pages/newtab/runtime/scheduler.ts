// One scheduler for the whole board: a single wall-clock-aligned timer and a single animation-frame
// loop drive every widget's clocks, timers and refreshes. Nothing runs while the page is hidden;
// a subscription whose widget is scrolled away is skipped until it comes back.

interface Sub {
  ms: number
  fn: (now: Date) => void
  next: number
  align?: 'second' | 'minute'
  active: () => boolean
  onError: (err: unknown) => void
}

interface FrameSub {
  fn: (t: number) => void
  active: () => boolean
  onError: (err: unknown) => void
}

const alignNext = (now: number, ms: number, align?: 'second' | 'minute'): number => {
  if (align === 'minute') return Math.floor(now / 60_000) * 60_000 + 60_000
  if (align === 'second') return Math.floor(now / 1000) * 1000 + Math.max(1000, Math.round(ms / 1000) * 1000)
  return now + ms
}

export class Scheduler {
  private subs = new Set<Sub>()
  private frames = new Set<FrameSub>()
  private timer: ReturnType<typeof setTimeout> | null = null
  private raf = 0

  constructor() {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.stop()
      else this.resume()
    })
  }

  every(ms: number, fn: (now: Date) => void, active: () => boolean, onError: (err: unknown) => void, opts: { align?: 'second' | 'minute'; immediate?: boolean } = {}): () => void {
    const sub: Sub = { ms: Math.max(250, ms), fn, align: opts.align, active, onError, next: alignNext(Date.now(), ms, opts.align) }
    this.subs.add(sub)
    if (opts.immediate !== false && active() && !document.hidden) this.run(sub, new Date())
    this.plan()
    return () => {
      this.subs.delete(sub)
      this.plan()
    }
  }

  frame(fn: (t: number) => void, active: () => boolean, onError: (err: unknown) => void): () => void {
    const sub = { fn, active, onError }
    this.frames.add(sub)
    this.loop()
    return () => this.frames.delete(sub)
  }

  /** A widget came back into view: run its subscriptions now instead of waiting for the next tick. */
  wake(active: () => boolean): void {
    if (document.hidden) return
    const now = new Date()
    for (const s of this.subs) if (s.active === active) this.run(s, now)
    this.loop()
  }

  private run(s: Sub, now: Date): void {
    try {
      s.fn(now)
    } catch (err) {
      s.onError(err)
    }
  }

  private plan(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    if (document.hidden || !this.subs.size) return
    let next = Infinity
    for (const s of this.subs) next = Math.min(next, s.next)
    this.timer = setTimeout(() => this.tick(), Math.max(0, next - Date.now() + 2))
  }

  private tick(): void {
    this.timer = null
    const t = Date.now()
    const now = new Date(t)
    for (const s of this.subs) {
      if (s.next > t) continue
      if (s.active()) this.run(s, now)
      s.next = alignNext(t, s.ms, s.align)
    }
    this.plan()
  }

  private loop(): void {
    if (this.raf || document.hidden || !this.frames.size) return
    const step = (t: number) => {
      this.raf = 0
      let any = false
      for (const f of this.frames) {
        if (!f.active()) continue
        any = true
        try {
          f.fn(t)
        } catch (err) {
          f.onError(err)
        }
      }
      if (any && !document.hidden) this.raf = requestAnimationFrame(step)
    }
    this.raf = requestAnimationFrame(step)
  }

  private stop(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    if (this.raf) cancelAnimationFrame(this.raf)
    this.raf = 0
  }

  private resume(): void {
    const now = new Date()
    for (const s of this.subs) {
      if (s.active()) this.run(s, now)
      s.next = alignNext(now.getTime(), s.ms, s.align)
    }
    this.plan()
    this.loop()
  }
}
