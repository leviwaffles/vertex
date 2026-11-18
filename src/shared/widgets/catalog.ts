// The widget catalog: metadata for every widget type. Data only (no rendering code), so main can
// enforce each type's permissions and network hosts, and the gallery can list widgets without
// loading their code. Each type's code lives in src/renderer/widgets/<type>.ts and is lazy-loaded.
import type { SettingsSchema } from './schema'

export type WidgetCategory = 'time' | 'focus' | 'browser' | 'info' | 'tools' | 'ai' | 'blocks' | 'fun'

export const CATEGORY_LABELS: Record<WidgetCategory, string> = {
  time: 'Time',
  focus: 'Focus and productivity',
  browser: 'Browser',
  info: 'Info',
  tools: 'Tools',
  ai: 'AI',
  blocks: 'Building blocks',
  fun: 'Fun'
}

/** What a widget type may use. Sensitive ones ask the first time (stage 4). */
export type WidgetPermission = 'network' | 'tabs' | 'history' | 'system' | 'microphone' | 'notifications' | 'tracking'

export const PERMISSION_LABELS: Record<WidgetPermission, string> = {
  network: 'Connects to the internet',
  tabs: 'Sees your open tabs',
  history: 'Reads your browsing history',
  system: 'Reads system info (CPU, memory, battery)',
  microphone: 'Uses your microphone',
  notifications: 'Shows Windows notifications',
  tracking: 'Records time spent on sites (on this device only)'
}

/** The same, as a request: "Weather widget wants to …". */
export const PERMISSION_ASKS: Record<WidgetPermission, string> = {
  network: 'connect to the internet',
  tabs: 'see your open tabs',
  history: 'read your browsing history',
  system: 'read system info (CPU, memory, battery)',
  microphone: 'use your microphone',
  notifications: 'show Windows notifications',
  tracking: 'record how long you spend on sites (kept on this device only)'
}

export interface Size {
  w: number
  h: number
}

export interface WidgetDef {
  type: string
  name: string
  description: string
  category: WidgetCategory
  /** Name of an icon in src/renderer/common/icons.ts. */
  icon: string
  size: { default: Size; min: Size; max: Size }
  settings: SettingsSchema
  permissions: WidgetPermission[]
  /** Fixed hosts this type may fetch from (user-typed URLs are allowed per instance instead). */
  hosts?: string[]
  /** Background refresh interval in ms (0 = none). */
  refresh: number
  /** Several instances allowed on one board. */
  multi: boolean
  /** Shows personal data: hidden by default in private windows. */
  personal?: boolean
}

const clock: WidgetDef = {
  type: 'clock',
  name: 'Clock',
  description: 'The time, digital or analog, with the date.',
  category: 'time',
  icon: 'clock',
  size: { default: { w: 6, h: 3 }, min: { w: 1, h: 1 }, max: { w: 12, h: 8 } },
  settings: [
    {
      key: 'style',
      label: 'Style',
      type: 'select',
      default: 'minimal',
      options: [
        { value: 'minimal', label: 'Digital' },
        { value: 'stacked', label: 'Stacked' },
        { value: 'analog', label: 'Analog' }
      ]
    },
    { key: 'hour', label: 'Hours', type: 'select', default: 'global', options: [{ value: 'global', label: 'Use my setting' }, { value: '12', label: '12-hour' }, { value: '24', label: '24-hour' }] },
    { key: 'showDate', label: 'Show the date', type: 'toggle', default: true }
  ],
  permissions: [],
  refresh: 0,
  multi: true
}

const search: WidgetDef = {
  type: 'search',
  name: 'Search',
  description: 'Search the web or go to an address.',
  category: 'browser',
  icon: 'search',
  size: { default: { w: 8, h: 1 }, min: { w: 3, h: 1 }, max: { w: 12, h: 2 } },
  settings: [
    {
      key: 'engine',
      label: 'Search engine',
      type: 'select',
      default: 'default',
      options: [
        { value: 'default', label: 'My default (Settings › Search)' },
        { value: 'google', label: 'Google' },
        { value: 'duckduckgo', label: 'DuckDuckGo' },
        { value: 'bing', label: 'Bing' },
        { value: 'brave', label: 'Brave' }
      ]
    },
    { key: 'placeholder', label: 'Placeholder text', type: 'text', default: 'Search the web or type a URL', max: 80 }
  ],
  permissions: [],
  refresh: 0,
  multi: true
}

const pinned: WidgetDef = {
  type: 'pinned',
  name: 'Pinned sites',
  description: 'Your favorite sites as a grid of icons.',
  category: 'browser',
  icon: 'pin',
  size: { default: { w: 8, h: 3 }, min: { w: 2, h: 1 }, max: { w: 12, h: 10 } },
  settings: [{ key: 'labels', label: 'Show names', type: 'toggle', default: true }],
  permissions: [],
  refresh: 0,
  multi: true
}

const notes: WidgetDef = {
  type: 'notes',
  name: 'Notes',
  description: 'Quick notes, saved as you type.',
  category: 'focus',
  icon: 'file',
  size: { default: { w: 4, h: 3 }, min: { w: 2, h: 2 }, max: { w: 12, h: 12 } },
  settings: [{ key: 'placeholder', label: 'Placeholder text', type: 'text', default: 'Quick notes…', max: 80 }],
  permissions: [],
  refresh: 0,
  multi: true,
  personal: true
}

const recent: WidgetDef = {
  type: 'recent',
  name: 'Recently closed',
  description: 'Tabs you closed recently. Click one to reopen it.',
  category: 'browser',
  icon: 'undo',
  size: { default: { w: 4, h: 3 }, min: { w: 2, h: 2 }, max: { w: 8, h: 10 } },
  settings: [{ key: 'count', label: 'How many', type: 'slider', default: 8, min: 3, max: 20, step: 1 }],
  permissions: ['history'],
  refresh: 0,
  multi: false,
  personal: true
}

const greeting: WidgetDef = {
  type: 'greeting',
  name: 'Greeting',
  description: 'A hello that follows the time of day.',
  category: 'blocks',
  icon: 'sun',
  size: { default: { w: 6, h: 1 }, min: { w: 2, h: 1 }, max: { w: 12, h: 3 } },
  settings: [
    { key: 'text', label: 'Text', type: 'text', default: 'Hello', max: 120, help: 'Use {name} for your name (Settings › New Tab).' },
    { key: 'byTime', label: 'Greet by time of day', type: 'toggle', default: true, help: '“Good morning”, “Good evening”… followed by your text.' }
  ],
  permissions: [],
  refresh: 0,
  multi: true
}

const logo: WidgetDef = {
  type: 'logo',
  name: 'Vertex logo',
  description: 'The Vertex mark, drawn in your accents.',
  category: 'blocks',
  icon: 'vertexPage',
  size: { default: { w: 2, h: 1 }, min: { w: 1, h: 1 }, max: { w: 6, h: 6 } },
  settings: [{ key: 'size', label: 'Size', type: 'slider', default: 40, min: 16, max: 160, step: 4, unit: 'px' }],
  permissions: [],
  refresh: 0,
  multi: true
}

export const CATALOG: WidgetDef[] = [clock, search, pinned, notes, recent, greeting, logo]

const byType = new Map(CATALOG.map((d) => [d.type, d]))
export const widgetDef = (type: string): WidgetDef | undefined => byType.get(type)

/** Off-screen tests only (main process): add a throwaway widget type to exercise the data layer. */
export function registerTestWidgetDef(d: WidgetDef): void {
  byType.set(d.type, d)
}
