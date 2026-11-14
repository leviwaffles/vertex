// A small typed pub/sub so widgets can share data (Calendar shows Deadlines and Agenda items; a
// Countdown can be made from a deadline). The last value on each channel is kept, so a widget that
// mounts later still sees it. Channels and their payload types are declared next to the widgets that
// publish them (see src/renderer/widgets/channels.ts).

type Listener = (value: unknown) => void

export class Bus {
  private listeners = new Map<string, Set<Listener>>()
  private last = new Map<string, unknown>()

  emit<T>(channel: string, value: T): void {
    this.last.set(channel, value)
    for (const fn of this.listeners.get(channel) ?? []) {
      try {
        fn(value)
      } catch (err) {
        console.error('[bus]', channel, err)
      }
    }
  }

  /** Subscribe; called right away with the last value if there is one. Returns unsubscribe. */
  on<T>(channel: string, fn: (value: T) => void): () => void {
    let set = this.listeners.get(channel)
    if (!set) this.listeners.set(channel, (set = new Set()))
    set.add(fn as Listener)
    if (this.last.has(channel)) (fn as Listener)(this.last.get(channel))
    return () => set!.delete(fn as Listener)
  }

  peek<T>(channel: string): T | undefined {
    return this.last.get(channel) as T | undefined
  }
}
