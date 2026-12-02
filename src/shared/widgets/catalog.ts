// The widget catalog: metadata for every widget type. Data only (no rendering code), so main can
// enforce each type's permissions and network hosts, and the gallery can list widgets without
// loading their code. Each type's code lives in src/renderer/widgets/<type>.ts and is lazy-loaded.
import type { SettingsSchema } from './schema'
import { CITY_OPTIONS } from './cities'
import { TIME_WIDGETS } from './catalog-time'
import { BROWSER_WIDGETS } from './catalog-browser'
import { FOCUS_WIDGETS } from './catalog-focus'
import { BLOCK_WIDGETS } from './catalog-blocks'
import { INFO_WIDGETS } from './catalog-info'
import { TOOL_WIDGETS } from './catalog-tools'
import { CUSTOM_WIDGETS } from './catalog-custom'
import { BIBLE_WIDGETS } from './catalog-bible'
import type { WidgetStyle } from './model'
import type { BibleKind } from '../bible/userdata'

export type WidgetCategory = 'time' | 'focus' | 'browser' | 'info' | 'tools' | 'ai' | 'blocks' | 'fun' | 'bible'

export const CATEGORY_LABELS: Record<WidgetCategory, string> = {
  time: 'Time',
  focus: 'Focus and productivity',
  browser: 'Browser',
  info: 'Info',
  tools: 'Tools',
  ai: 'AI',
  blocks: 'Building blocks',
  fun: 'Fun',
  bible: 'Bible'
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
  /** Bible widgets: the kinds of your Bible data this type shows (removing the last one asks about them). */
  bible?: BibleKind[]
  /** Style a fresh instance starts with (e.g. dividers and shapes sit straight on the background). */
  defaultStyle?: WidgetStyle
}

const clock: WidgetDef = {
  type: 'clock',
  name: 'Clock',
  description: 'The time: digital, analog, in words or as a flip clock, here or in another city.',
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
        { value: 'flip', label: 'Flip' },
        { value: 'analog', label: 'Analog' },
        { value: 'analogMin', label: 'Minimal analog' },
        { value: 'words', label: 'In words' }
      ]
    },
    { key: 'seconds', label: 'Show seconds', type: 'toggle', default: false, showIf: { key: 'style', is: ['minimal', 'stacked', 'flip', 'analog', 'analogMin'] } },
    { key: 'zone', label: 'Time zone', type: 'select', default: 'local', options: [{ value: 'local', label: 'This computer' }, ...CITY_OPTIONS] },
    { key: 'hour', label: 'Hours', type: 'select', default: 'global', options: [{ value: 'global', label: 'Use my setting' }, { value: '12', label: '12-hour' }, { value: '24', label: '24-hour' }] },
    { key: 'showDate', label: 'Show the date', type: 'toggle', default: true },
    { key: 'showZone', label: 'Show the city name', type: 'toggle', default: true, showIf: { key: 'zone', is: CITY_OPTIONS.map((c) => c.value) } }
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
    { key: 'placeholder', label: 'Placeholder text', type: 'text', default: 'Search the web or type a URL', max: 80 },
    { key: 'switcher', label: 'Engine switcher', type: 'toggle', default: true, help: 'Click the engine name to search somewhere else this once.' },
    { key: 'suggest', label: 'Suggestions from your history, bookmarks and tabs', type: 'toggle', default: true },
    { key: 'remote', label: 'Suggestions from the search engine', type: 'toggle', default: false, help: 'Sends what you type to the engine as you type. Off by default.' },
    { key: 'keywords', label: 'Shortcuts like “yt cats”', type: 'toggle', default: true, help: 'yt YouTube, w Wikipedia, gh GitHub, m Maps, a Amazon, r Reddit, d DuckDuckGo, g Google, plus your own.' },
    {
      key: 'custom',
      label: 'Your own shortcuts',
      type: 'list',
      itemLabel: 'Shortcut',
      maxItems: 20,
      default: [],
      showIf: { key: 'keywords', is: [true] },
      item: [
        { key: 'key', label: 'Keyword', type: 'text', default: '', max: 12, placeholder: 'npm' },
        { key: 'url', label: 'Address, with %s for the search', type: 'text', default: '', max: 300, placeholder: 'https://www.npmjs.com/search?q=%s' }
      ]
    }
  ],
  permissions: ['network'],
  hosts: ['suggestqueries.google.com', 'duckduckgo.com', 'api.bing.com', 'search.brave.com'],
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
  settings: [
    { key: 'look', label: 'Look', type: 'select', default: 'grid', options: [{ value: 'grid', label: 'Grid' }, { value: 'list', label: 'List' }, { value: 'dock', label: 'Dock' }] },
    { key: 'labels', label: 'Show names', type: 'toggle', default: true },
    { key: 'source', label: 'Sites', type: 'select', default: 'workspace', options: [{ value: 'workspace', label: 'This workspace’s pinned sites' }, { value: 'own', label: 'This widget’s own list (with folders)' }], help: 'The workspace list is the same one Settings › New Tab edits.' }
  ],
  permissions: [],
  refresh: 0,
  multi: true
}

const notes: WidgetDef = {
  type: 'notes',
  name: 'Notes',
  description: 'Notes saved as you type, several as tabs. Write Markdown and see it formatted.',
  category: 'focus',
  icon: 'file',
  size: { default: { w: 4, h: 3 }, min: { w: 2, h: 2 }, max: { w: 12, h: 12 } },
  settings: [
    { key: 'placeholder', label: 'Placeholder text', type: 'text', default: 'Quick notes…', max: 80 },
    { key: 'markdown', label: 'Format Markdown', type: 'toggle', default: true, help: '# headings, **bold**, *italic*, - lists, [ ] checkboxes, `code` and links. Click the note to edit.' },
    { key: 'tabs', label: 'Several notes as tabs', type: 'toggle', default: true },
    { key: 'mono', label: 'Monospace text while editing', type: 'toggle', default: false }
  ],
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

export const CATALOG: WidgetDef[] = [clock, search, pinned, notes, recent, greeting, logo, ...TIME_WIDGETS, ...BROWSER_WIDGETS, ...FOCUS_WIDGETS, ...INFO_WIDGETS, ...TOOL_WIDGETS, ...BLOCK_WIDGETS, ...CUSTOM_WIDGETS, ...BIBLE_WIDGETS]

const byType = new Map(CATALOG.map((d) => [d.type, d]))
export const widgetDef = (type: string): WidgetDef | undefined => byType.get(type)

/** Off-screen tests only (main process): add a throwaway widget type to exercise the data layer. */
export function registerTestWidgetDef(d: WidgetDef): void {
  byType.set(d.type, d)
}
