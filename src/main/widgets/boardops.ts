// Palette commands for the board: they run on a new tab, so one is found (the active tab) or opened,
// and the command waits here until that page asks for it (a page that's still loading asks at boot).
import type { BoardOp } from '@shared/ipc'
import { NEWTAB_URL } from '@shared/url'
import { widgetDef } from '@shared/widgets/catalog'
import type { WebContents } from 'electron'
import { handle, send } from '../ipc'
import { BrowserWin } from '../window'
import { boardsDoc } from './boards'

const waiting = new Map<number, BoardOp[]>()

function queue(wc: WebContents, op: BoardOp): void {
  if (!waiting.has(wc.id)) wc.once('destroyed', () => waiting.delete(wc.id))
  waiting.set(wc.id, [...(waiting.get(wc.id) ?? []), op].slice(-10))
  send(wc, 'boardOp', null)
}

export function boardOp(win: BrowserWin, op: BoardOp): void {
  if (op.op === 'add' && !widgetDef(op.type)) return
  if (op.op === 'switch' && !boardsDoc().boards.some((b) => b.id === op.id)) return
  const here = win.active?.url === NEWTAB_URL ? win.active : null
  const tab = here ?? win.newTab(NEWTAB_URL)
  if (!tab?.wc) return
  queue(tab.wc, op)
  tab.wc.focus()
}

export function initBoardOps(): void {
  handle('board.overlayClose', (c) => BrowserWin.fromWebContents(c.sender)?.hideBoard())
  handle('board.ops', (c) => {
    const ops = waiting.get(c.sender.id) ?? []
    waiting.delete(c.sender.id)
    return ops
  })
}
