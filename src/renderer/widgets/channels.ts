// Bus channels shared between the board and widgets, with their payload types. Add a channel here
// when a widget starts publishing something other widgets can use.
import type { NewTabData } from '@shared/ipc'
import type { Settings } from '@shared/types'
import type { Globals } from './api'

/** Vertex settings changed (pinned sites, search engine, icons…). Payload: Settings. */
export const CH_SETTINGS = 'board:settings'
export type SettingsPayload = Settings

/** Favicons and recently closed tabs were refreshed (new tab shown again). Payload: NewTabData. */
export const CH_APPDATA = 'board:appdata'
export type AppDataPayload = NewTabData

/** Widget globals changed (name, location, units, 24h, week start). Payload: Globals. */
export const CH_GLOBALS = 'board:globals'
export type GlobalsPayload = Globals

/** The Agenda widget's upcoming events (all its feeds). Calendar shows them as dots. */
export const CH_AGENDA = 'agenda:events'
export interface AgendaPayload {
  events: { title: string; start: number; end: number; allDay: boolean; accent: 1 | 2 | 3 }[]
}

/** Deadlines (stage 6 widget) by due time. Calendar shows them as dots. */
export const CH_DEADLINES = 'deadlines:changed'
export interface DeadlinesPayload {
  items: { title: string; due: number; tag?: string }[]
}

/** "b john 3:16" from the address bar, for Scripture Search. `at` tells a new query from the replayed last one. */
export const CH_BIBLE_QUERY = 'bible:query'
export interface BibleQueryPayload {
  q: string
  at: number
}
