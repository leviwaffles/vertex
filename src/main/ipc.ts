// IPC router: every call is checked against the sender's identity and the method's allowed senders.
import { ipcMain, webContents, type IpcMainInvokeEvent, type WebContents } from 'electron'
import { EVENT_CHANNEL, INVOKE_CHANNEL, PERMISSIONS, type Api, type ApiMethod, type EventName, type Events, type SenderKind } from '@shared/ipc'
import { INTERNAL_PAGES } from '@shared/url'

type UiKind = 'chrome' | 'overlay' | 'aipanel'
const uiKinds = new Map<number, UiKind>()

export function registerUi(wc: WebContents, kind: UiKind): void {
  uiKinds.set(wc.id, kind)
  wc.once('destroyed', () => uiKinds.delete(wc.id))
}

export function senderKind(e: IpcMainInvokeEvent): SenderKind | null {
  const frame = e.senderFrame
  if (!frame || frame !== e.sender.mainFrame) return null // never from subframes
  let url: URL
  try {
    url = new URL(frame.url)
  } catch {
    return null
  }
  if (url.protocol !== 'vertex:') return null
  const ui = uiKinds.get(e.sender.id)
  if (ui) return url.hostname === ui ? ui : null
  if ((INTERNAL_PAGES as readonly string[]).includes(url.hostname)) return url.hostname as SenderKind
  return null
}

export interface CallContext {
  sender: WebContents
  kind: SenderKind
}

type Handler<M extends ApiMethod> = (ctx: CallContext, ...args: Api[M][0]) => Api[M][1] | Promise<Api[M][1]>
const handlers = new Map<ApiMethod, Handler<ApiMethod>>()

export function handle<M extends ApiMethod>(method: M, fn: Handler<M>): void {
  handlers.set(method, fn as unknown as Handler<ApiMethod>)
}

export function initIpc(): void {
  ipcMain.handle(INVOKE_CHANNEL, async (e, method: unknown, args: unknown) => {
    if (typeof method !== 'string' || !(method in PERMISSIONS)) throw new Error('Unknown method')
    const kind = senderKind(e)
    if (!kind || !PERMISSIONS[method as ApiMethod].includes(kind)) throw new Error(`Not allowed: ${method}`)
    const fn = handlers.get(method as ApiMethod)
    if (!fn) throw new Error(`No handler: ${method}`)
    const list = Array.isArray(args) ? args : []
    return (fn as (ctx: CallContext, ...a: unknown[]) => unknown)({ sender: e.sender, kind }, ...list)
  })
}

export function send<E extends EventName>(wc: WebContents | null | undefined, name: E, data: Events[E]): void {
  if (wc && !wc.isDestroyed()) wc.send(EVENT_CHANNEL, name, data)
}

/** Send to every trusted surface (chrome, overlay, internal pages). */
export function broadcast<E extends EventName>(name: E, data: Events[E]): void {
  for (const wc of webContents.getAllWebContents()) {
    if (wc.isDestroyed()) continue
    const url = wc.getURL()
    if (url.startsWith('vertex://')) wc.send(EVENT_CHANNEL, name, data)
  }
}

// ---- tiny runtime validators ----
export const v = {
  str(x: unknown, max = 8192): string {
    if (typeof x !== 'string' || x.length > max) throw new Error('Expected string')
    return x
  },
  num(x: unknown): number {
    if (typeof x !== 'number' || !Number.isFinite(x)) throw new Error('Expected number')
    return x
  },
  int(x: unknown): number {
    if (!Number.isInteger(x)) throw new Error('Expected integer')
    return x as number
  },
  oneOf<T extends string>(x: unknown, list: readonly T[]): T {
    if (!list.includes(x as T)) throw new Error('Unexpected value')
    return x as T
  },
  obj(x: unknown): Record<string, unknown> {
    if (!x || typeof x !== 'object' || Array.isArray(x)) throw new Error('Expected object')
    return x as Record<string, unknown>
  },
  rect(x: unknown) {
    const o = v.obj(x)
    return { x: Math.round(v.num(o.x)), y: Math.round(v.num(o.y)), width: Math.max(0, Math.round(v.num(o.width))), height: Math.max(0, Math.round(v.num(o.height))) }
  }
}
