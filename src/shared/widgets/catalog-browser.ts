// Catalog entries for the Browser widgets (stage 5). Search, Pinned sites and Recently closed live in
// catalog.ts (they came over from the old new tab).
import type { WidgetDef } from './catalog'
import type { Field } from './schema'
import { GOOGLE_APPS } from './google-apps'

export const bookmarks: WidgetDef = {
  type: 'bookmarks',
  name: 'Bookmarks folder',
  description: 'Any bookmark folder as a list or a grid. Pick the folder in the widget.',
  category: 'browser',
  icon: 'star',
  size: { default: { w: 5, h: 5 }, min: { w: 2, h: 2 }, max: { w: 13, h: 13 } },
  settings: [{ key: 'look', label: 'Look', type: 'select', default: 'list', options: [{ value: 'list', label: 'List' }, { value: 'grid', label: 'Grid' }] }],
  permissions: [],
  refresh: 0,
  multi: true,
  personal: true
}

export const jumpback: WidgetDef = {
  type: 'jumpback',
  name: 'Jump back in',
  description: 'Your most visited and most recent pages, with thumbnails.',
  category: 'browser',
  icon: 'undo',
  size: { default: { w: 8, h: 3 }, min: { w: 2, h: 2 }, max: { w: 13, h: 13 } },
  settings: [
    { key: 'source', label: 'Show', type: 'select', default: 'top', options: [{ value: 'top', label: 'Most visited' }, { value: 'recent', label: 'Most recent' }] },
    { key: 'count', label: 'How many', type: 'slider', default: 8, min: 2, max: 16, step: 1 },
    { key: 'thumbs', label: 'Thumbnails', type: 'toggle', default: true }
  ],
  permissions: ['history'],
  refresh: 0,
  multi: true,
  personal: true
}

export const opentabs: WidgetDef = {
  type: 'opentabs',
  name: 'Open tabs',
  description: 'Every tab in every window and workspace, searchable. Click one to go to it.',
  category: 'browser',
  icon: 'tabs',
  size: { default: { w: 5, h: 5 }, min: { w: 2, h: 2 }, max: { w: 13, h: 13 } },
  settings: [{ key: 'group', label: 'Group by workspace', type: 'toggle', default: true }],
  permissions: ['tabs'],
  refresh: 0,
  multi: false,
  personal: true
}

export const workspaces: WidgetDef = {
  type: 'workspaces',
  name: 'Workspace switcher',
  description: 'Your workspaces, one click to switch.',
  category: 'browser',
  icon: 'layers',
  size: { default: { w: 5, h: 1 }, min: { w: 1, h: 1 }, max: { w: 13, h: 8 } },
  settings: [{ key: 'look', label: 'Look', type: 'select', default: 'row', options: [{ value: 'row', label: 'Row of buttons' }, { value: 'list', label: 'List' }] }],
  permissions: [],
  refresh: 0,
  multi: true
}

export const downloads: WidgetDef = {
  type: 'downloads',
  name: 'Downloads',
  description: 'Recent downloads with live progress. Click one to open it.',
  category: 'browser',
  icon: 'download',
  size: { default: { w: 5, h: 3 }, min: { w: 2, h: 2 }, max: { w: 13, h: 13 } },
  settings: [{ key: 'count', label: 'How many', type: 'slider', default: 6, min: 2, max: 20, step: 1 }],
  permissions: ['history'],
  refresh: 0,
  multi: false,
  personal: true
}

export const privacy: WidgetDef = {
  type: 'privacy',
  name: 'Privacy stats',
  description: 'Ads and trackers Vertex blocked today, this week and in total.',
  category: 'browser',
  icon: 'shield',
  size: { default: { w: 5, h: 2 }, min: { w: 2, h: 1 }, max: { w: 13, h: 8 } },
  settings: [{ key: 'spark', label: 'Two-week sparkline', type: 'toggle', default: true }],
  permissions: [],
  refresh: 0,
  multi: true
}

export const receipt: WidgetDef = {
  type: 'receipt',
  name: 'Browsing receipt',
  description: 'Today’s browsing printed like a store receipt: each site a line, time spent the price. Recorded only on this device.',
  category: 'browser',
  icon: 'receipt',
  size: { default: { w: 3, h: 5 }, min: { w: 2, h: 3 }, max: { w: 8, h: 13 } },
  settings: [{ key: 'lines', label: 'Lines', type: 'slider', default: 10, min: 3, max: 30, step: 1 }],
  permissions: ['tracking'],
  refresh: 0,
  multi: true,
  personal: true
}

export const usage: WidgetDef = {
  type: 'usage',
  name: 'Usage chart',
  description: 'Time spent browsing each day for the last week. Recorded only on this device.',
  category: 'browser',
  icon: 'chart',
  size: { default: { w: 5, h: 3 }, min: { w: 2, h: 2 }, max: { w: 13, h: 8 } },
  settings: [],
  permissions: ['tracking'],
  refresh: 0,
  multi: true,
  personal: true
}

export const themeswitch: WidgetDef = {
  type: 'themeswitch',
  name: 'Palette and theme',
  description: 'One-click swatches for your palettes and themes, and a dark mode switch.',
  category: 'browser',
  icon: 'palette',
  size: { default: { w: 5, h: 2 }, min: { w: 2, h: 1 }, max: { w: 13, h: 8 } },
  settings: [
    { key: 'palettes', label: 'Palettes', type: 'toggle', default: true },
    { key: 'themes', label: 'Themes', type: 'toggle', default: true },
    { key: 'mode', label: 'Light / dark switch', type: 'toggle', default: true }
  ],
  permissions: [],
  refresh: 0,
  multi: true
}

export const bgcontrols: WidgetDef = {
  type: 'bgcontrols',
  name: 'Background controls',
  description: 'Reshuffle the background, keep one you like, or change its shapes.',
  category: 'browser',
  icon: 'shuffle',
  size: { default: { w: 5, h: 2 }, min: { w: 2, h: 1 }, max: { w: 13, h: 8 } },
  settings: [{ key: 'favorites', label: 'Show saved backgrounds', type: 'toggle', default: true }],
  permissions: [],
  refresh: 0,
  multi: true
}

export const googleapps: WidgetDef = {
  type: 'googleapps',
  name: 'Google apps',
  description: 'Docs, Sheets, Slides, Forms, Drive, Gmail and the rest of Google in your theme colors, with a + to start a new one.',
  category: 'browser',
  icon: 'grid',
  size: { default: { w: 8, h: 5 }, min: { w: 1, h: 1 }, max: { w: 13, h: 13 } },
  settings: [
    { key: 'set', label: 'Apps', type: 'select', default: 'all', options: [{ value: 'all', label: 'All of them' }, { value: 'work', label: 'Workspace (mail, Drive and office apps)' }, { value: 'pick', label: 'Pick them' }] },
    ...GOOGLE_APPS.map((a): Field => ({ key: `app_${a.id}`, label: a.name, type: 'toggle', default: true, showIf: { key: 'set', is: ['pick'] } })),
    { key: 'look', label: 'Look', type: 'select', default: 'tiles', options: [{ value: 'tiles', label: 'Tiles with names' }, { value: 'icons', label: 'Icons only' }, { value: 'list', label: 'List' }] },
    { key: 'color', label: 'Colors', type: 'select', default: 'mix', options: [{ value: 'mix', label: 'All three accents' }, { value: 'one', label: 'Widget accent' }, { value: 'soft', label: 'Soft (tinted)' }, { value: 'plain', label: 'Plain' }] },
    { key: 'account', label: 'Google account', type: 'slider', default: 0, min: 0, max: 9, step: 1, help: 'If you are signed in to several: 0 is the first, 1 the second, and so on (the /u/ number in Google addresses).' },
    { key: 'quickNew', label: 'Show + to start a new doc, sheet, form…', type: 'toggle', default: true },
    { key: 'newTab', label: 'Open in a new tab', type: 'toggle', default: false }
  ],
  permissions: [],
  refresh: 0,
  multi: true
}

export const BROWSER_WIDGETS = [bookmarks, googleapps, jumpback, opentabs, workspaces, downloads, privacy, receipt, usage, themeswitch, bgcontrols]
