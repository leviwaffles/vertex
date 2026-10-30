// Shared bridge used by both preloads: exposes a typed invoke() and on() — nothing else.
import { contextBridge, ipcRenderer } from 'electron'
import { EVENT_CHANNEL, INVOKE_CHANNEL, PERMISSIONS, type ApiMethod } from '@shared/ipc'

export function exposeBridge(): void {
  const listeners = new Map<string, Set<(data: unknown) => void>>()
  ipcRenderer.on(EVENT_CHANNEL, (_e, name: string, data: unknown) => {
    listeners.get(name)?.forEach((fn) => {
      try {
        fn(data)
      } catch (err) {
        console.error(err)
      }
    })
  })

  contextBridge.exposeInMainWorld('vertex', {
    invoke: (method: string, ...args: unknown[]) => {
      if (typeof method !== 'string' || !(method in PERMISSIONS)) return Promise.reject(new Error('Unknown method'))
      return ipcRenderer.invoke(INVOKE_CHANNEL, method as ApiMethod, args)
    },
    on: (name: string, fn: (data: unknown) => void) => {
      if (typeof fn !== 'function') return () => {}
      if (!listeners.has(name)) listeners.set(name, new Set())
      listeners.get(name)!.add(fn)
      return () => listeners.get(name)?.delete(fn)
    }
  })
}
