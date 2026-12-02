// Bible widgets (BIBLE-WIDGETS.md): scripture from the bundled translations, offline. Each one shows the
// kinds of your Bible data it uses (`bible`), so removing the last one asks about them.
// Sizes are Fibonacci cells: Small 1×1, Wide 2×1, Large 3×2, Hero 5×3.
import { TRANSLATIONS, TRANSLATION_IDS } from '../bible/types'
import type { Field } from './schema'
import type { WidgetDef } from './catalog'

/** Translation and scripture font, each defaulting to Settings › Bible. */
const READING: Field[] = [
  {
    key: 'translation',
    label: 'Translation',
    type: 'select',
    default: 'default',
    options: [
      { value: 'default', label: 'As in Settings › Bible' },
      ...TRANSLATION_IDS.map((t) => ({ value: t, label: TRANSLATIONS[t].name })),
      { value: 'esv', label: 'ESV (online, with your key)' },
      { value: 'api', label: 'Your API.Bible translation (online)' }
    ]
  },
  {
    key: 'font',
    label: 'Scripture font',
    type: 'select',
    default: 'default',
    options: [
      { value: 'default', label: 'As in Settings › Bible' },
      { value: 'mono', label: 'Plex Mono' },
      { value: 'serif', label: 'Plex Serif' }
    ]
  }
]

export const votd: WidgetDef = {
  type: 'votd',
  name: 'Verse of the Day',
  description: 'One verse a day from a list of 377, the same all day. Copy it, save it, or see another.',
  category: 'bible',
  icon: 'book',
  size: { default: { w: 3, h: 2 }, min: { w: 1, h: 1 }, max: { w: 5, h: 3 } },
  settings: [
    {
      key: 'source',
      label: 'Verses from',
      type: 'select',
      default: 'list',
      options: [
        { value: 'list', label: 'Vertex’s list of 377' },
        { value: 'saved', label: 'My saved verses, at random' }
      ]
    },
    ...READING
  ],
  permissions: [],
  refresh: 0,
  multi: true,
  personal: true,
  bible: ['saved']
}

export const biblesearch: WidgetDef = {
  type: 'biblesearch',
  name: 'Scripture Search',
  description:
    'Type a reference to go there, or words to search the whole Bible. Also “b ” in the address bar.',
  category: 'bible',
  icon: 'search',
  size: { default: { w: 3, h: 2 }, min: { w: 2, h: 1 }, max: { w: 5, h: 3 } },
  settings: READING,
  permissions: [],
  refresh: 0,
  multi: true
}

export const reader: WidgetDef = {
  type: 'reader',
  name: 'Passage Reader',
  description:
    'Read a chapter, side by side with a second translation if you like. Highlight, add notes, copy, save.',
  category: 'bible',
  icon: 'book',
  size: { default: { w: 5, h: 3 }, min: { w: 3, h: 2 }, max: { w: 13, h: 13 } },
  settings: READING,
  permissions: [],
  refresh: 0,
  multi: true,
  personal: true,
  bible: ['highlights', 'notes']
}

export const readingplan: WidgetDef = {
  type: 'readingplan',
  name: 'Reading Plan',
  description:
    'Today’s reading of a plan (Gospels in 21 days, the whole Bible in 377, or your own), with check-offs and a progress ring.',
  category: 'bible',
  icon: 'checklist',
  size: { default: { w: 3, h: 2 }, min: { w: 1, h: 1 }, max: { w: 5, h: 5 } },
  settings: [],
  permissions: [],
  refresh: 0,
  multi: true,
  personal: true,
  bible: ['plans']
}

export const memoryverse: WidgetDef = {
  type: 'memoryverse',
  name: 'Memory Verse',
  description:
    'Learn verses by heart: a card that turns between the reference and the text, back on Fibonacci days.',
  category: 'bible',
  icon: 'book',
  size: { default: { w: 2, h: 1 }, min: { w: 1, h: 1 }, max: { w: 5, h: 3 } },
  settings: [],
  permissions: [],
  refresh: 0,
  multi: true,
  personal: true,
  bible: ['memory']
}

export const prayerlist: WidgetDef = {
  type: 'prayerlist',
  name: 'Prayer List',
  description:
    'Your requests, who they’re for and a verse; answered ones kept with the date. Stays on this computer.',
  category: 'bible',
  icon: 'heart',
  size: { default: { w: 3, h: 2 }, min: { w: 1, h: 1 }, max: { w: 5, h: 8 } },
  settings: [{ key: 'rotation', label: 'Show three to pray for each day', type: 'toggle', default: true }],
  permissions: [],
  refresh: 0,
  multi: true,
  personal: true,
  bible: ['prayers']
}

export const myverses: WidgetDef = {
  type: 'myverses',
  name: 'My Verses',
  description:
    'Your saved verses and highlights, by book, color or tag. Click one to read it in the Passage Reader.',
  category: 'bible',
  icon: 'bookmark',
  size: { default: { w: 3, h: 2 }, min: { w: 2, h: 1 }, max: { w: 8, h: 8 } },
  settings: READING,
  permissions: [],
  refresh: 0,
  multi: true,
  personal: true,
  bible: ['saved', 'highlights']
}

export const BIBLE_WIDGETS: WidgetDef[] = [
  votd,
  reader,
  readingplan,
  memoryverse,
  prayerlist,
  myverses,
  biblesearch
]
