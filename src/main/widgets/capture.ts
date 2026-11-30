// Quick capture: put a to-do, note or timer straight into a widget from the command palette. It goes to
// the first matching widget on the board this workspace last showed, then on its other boards; with none
// anywhere, one is added. Private windows record nothing, so capture is off there.
import { durationText, addNote, addTodo, startTimer, timerBusy, type Capture } from '@shared/widgets/capture'
import { boardsFor, pickBoard } from '@shared/widgets/collection'
import { newId, type WidgetInstance } from '@shared/widgets/model'
import { settings } from '../settings'
import type { BrowserWin } from '../window'
import { addWidget, boardsDoc, saveWidgetData, widgetData } from './boards'
import { hasPermission } from './permissions'
import { schedule } from './notify'

const TYPES = { todo: 'todo', note: 'notes', timer: 'timer' } as const

/** Do it; returns what to tell the user. */
export function runCapture(win: BrowserWin, c: Capture): string {
  if (win.isPrivate) return 'Private windows don’t save to your board.'
  const doc = boardsDoc()
  const first = pickBoard(doc, win.workspaceId)
  const boards = [first, ...boardsFor(doc, win.workspaceId).filter((b) => b.id !== first.id)]
  const type = TYPES[c.kind]
  const now = Date.now()
  const fits = (w: WidgetInstance) => w.type === type && (c.kind !== 'timer' || !timerBusy(widgetData(w.id), now))
  let id = boards.flatMap((b) => b.widgets).find(fits)?.id ?? null
  let added = false
  if (!id) {
    for (const b of boards) if ((id = addWidget(b.id, type))) break
    added = !!id
  }
  if (!id) return 'Your boards are locked. Unlock one to capture here.'
  const inst = boardsDoc().boards.flatMap((b) => b.widgets).find((w) => w.id === id)!
  const data = widgetData(id)
  const note = added ? ' (a widget was added for it)' : ''
  if (c.kind === 'todo') {
    saveWidgetData(id, addTodo(data, c.text, newId))
    return `Added to your to-dos${note}`
  }
  if (c.kind === 'note') {
    saveWidgetData(id, addNote(data, c.text, inst.settings.tabs !== false, newId))
    return `Added to your notes${note}`
  }
  saveWidgetData(id, startTimer(data, c.ms, now))
  const wants = inst.settings.notify !== false && settings.value.newTab.notify.timers
  const can = hasPermission('timer', 'notifications')
  if (wants && can) schedule({ key: `${id}:timer`, at: now + c.ms, title: 'Timer done', body: `${durationText(c.ms)} timer finished.` })
  return `${durationText(c.ms)} timer started${note}${wants && !can ? '. Start a timer on your board once to allow notifications.' : ''}`
}
