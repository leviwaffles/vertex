// The six starter boards. A starter is offered only once every widget it uses exists, so the list
// grows as widget stages land (Minimal and Launcher first; Student, Focus, Dashboard and Studio once
// their widgets are built). Type names here are the ones those stages use.
import { widgetDef } from './catalog'
import { fibBoard, newBoard, newInstance, type Board, type Rect, type WidgetStyle } from './model'

interface Piece {
  type: string
  at: Rect
  settings?: Record<string, unknown>
  style?: WidgetStyle
}

export interface Starter {
  id: string
  name: string
  description: string
  pieces: Piece[]
}

const bare: WidgetStyle = { surface: 'ghost', padding: 0 }

export const STARTERS: Starter[] = [
  {
    id: 'minimal',
    name: 'Minimal',
    description: 'A clock and a search bar on your background.',
    pieces: [
      { type: 'clock', at: { x: 3, y: 0, w: 6, h: 3 }, style: bare },
      { type: 'search', at: { x: 2, y: 3, w: 8, h: 1 }, style: bare }
    ]
  },
  {
    id: 'launcher',
    name: 'Launcher',
    description: 'Your pinned sites as a big grid under a search bar, like a phone home screen.',
    pieces: [
      { type: 'search', at: { x: 2, y: 0, w: 8, h: 1 }, style: bare },
      { type: 'pinned', at: { x: 1, y: 2, w: 10, h: 5 }, style: bare }
    ]
  },
  {
    id: 'student',
    name: 'Student',
    description: 'Timetable, deadlines, a countdown, to-dos and a pomodoro timer.',
    pieces: [
      { type: 'timetable', at: { x: 0, y: 0, w: 6, h: 4 } },
      { type: 'deadlines', at: { x: 6, y: 0, w: 6, h: 4 } },
      { type: 'countdown', at: { x: 0, y: 4, w: 4, h: 2 } },
      { type: 'todo', at: { x: 4, y: 4, w: 4, h: 4 } },
      { type: 'pomodoro', at: { x: 8, y: 4, w: 4, h: 3 } }
    ]
  },
  {
    id: 'focus',
    name: 'Focus',
    description: 'One line for today’s main thing, a pomodoro timer and ambient sound.',
    pieces: [
      { type: 'dailyfocus', at: { x: 2, y: 0, w: 8, h: 2 }, style: bare },
      { type: 'pomodoro', at: { x: 2, y: 2, w: 4, h: 3 } },
      { type: 'ambient', at: { x: 6, y: 2, w: 4, h: 3 } }
    ]
  },
  {
    id: 'dashboard',
    name: 'Dashboard',
    description: 'Weather, your agenda, feeds and system stats.',
    pieces: [
      { type: 'weather', at: { x: 0, y: 0, w: 4, h: 3 } },
      { type: 'agenda', at: { x: 4, y: 0, w: 4, h: 4 } },
      { type: 'sysmon', at: { x: 8, y: 0, w: 4, h: 3 } },
      { type: 'feed', at: { x: 0, y: 4, w: 12, h: 4 } }
    ]
  },
  {
    id: 'studio',
    name: 'Studio',
    description: 'Metronome, tuner and notes for practice.',
    pieces: [
      { type: 'metronome', at: { x: 0, y: 0, w: 4, h: 3 } },
      { type: 'tuner', at: { x: 4, y: 0, w: 4, h: 3 } },
      { type: 'notes', at: { x: 8, y: 0, w: 4, h: 4 } }
    ]
  }
]

/** Starters whose widgets all exist (optionally also requiring their code, via `hasCode`). */
export function availableStarters(hasCode: (type: string) => boolean = () => true): Starter[] {
  return STARTERS.filter((s) => s.pieces.every((p) => widgetDef(p.type) && hasCode(p.type)))
}

/** A new board from a starter (fresh ids; settings start from each widget's defaults). */
export function starterBoard(id: string, name?: string): Board | null {
  const s = STARTERS.find((x) => x.id === id)
  if (!s || !s.pieces.every((p) => widgetDef(p.type))) return null
  const widgets = s.pieces.map((p) => {
    const inst = newInstance(p.type, { x: p.at.x, y: p.at.y }, { style: { ...(p.style ?? {}) } })
    const def = widgetDef(p.type)!
    inst.rect = { x: p.at.x, y: p.at.y, w: Math.min(def.size.max.w, Math.max(def.size.min.w, p.at.w)), h: Math.min(def.size.max.h, Math.max(def.size.min.h, p.at.h)) }
    if (p.settings) inst.settings = { ...inst.settings, ...p.settings }
    return inst
  })
  // The pieces are laid out on 12 columns; the board gets their Fibonacci version.
  return fibBoard({ ...newBoard(name ?? s.name, widgets), grid: { cols: 12, row: 60, gap: 12 } })
}
