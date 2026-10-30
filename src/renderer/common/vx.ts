// Typed access to the preload bridge.
import type { ApiArgs, ApiMethod, ApiResult, EventName, Events } from '@shared/ipc'

interface Bridge {
  invoke(method: string, ...args: unknown[]): Promise<unknown>
  on(name: string, fn: (data: unknown) => void): () => void
}

declare global {
  interface Window {
    vertex?: Bridge
  }
}

const bridge = (): Bridge => {
  if (!window.vertex) throw new Error('Vertex bridge unavailable')
  return window.vertex
}

export const vx = {
  invoke<M extends ApiMethod>(method: M, ...args: ApiArgs<M>): Promise<ApiResult<M>> {
    return bridge().invoke(method, ...args) as Promise<ApiResult<M>>
  },
  on<E extends EventName>(name: E, fn: (data: Events[E]) => void): () => void {
    return bridge().on(name, fn as (d: unknown) => void)
  }
}
