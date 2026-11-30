// Catalog entries for the Focus and productivity widgets (stage 6). Notes lives in catalog.ts (it
// predates this file). Lists, tasks and entries people make inside a widget are the widget's saved data;
// settings hold how it looks and behaves (and the timetable, which is set up once and rarely changes).
import type { WidgetDef } from './catalog'

const DAYS = [
  { value: 'mon', label: 'Monday' },
  { value: 'tue', label: 'Tuesday' },
  { value: 'wed', label: 'Wednesday' },
  { value: 'thu', label: 'Thursday' },
  { value: 'fri', label: 'Friday' },
  { value: 'sat', label: 'Saturday' },
  { value: 'sun', label: 'Sunday' }
]

export const todo: WidgetDef = {
  type: 'todo',
  name: 'To-do',
  description: 'Lists of things to do, with due dates, repeating tasks and a Done section. Drag to reorder.',
  category: 'focus',
  icon: 'checklist',
  size: { default: { w: 4, h: 4 }, min: { w: 2, h: 2 }, max: { w: 12, h: 12 } },
  settings: [
    { key: 'showDone', label: 'Show finished tasks', type: 'toggle', default: true },
    { key: 'sort', label: 'Order', type: 'select', default: 'manual', options: [{ value: 'manual', label: 'As I arrange them' }, { value: 'due', label: 'By due date' }] },
    { key: 'clearAfter', label: 'Clear finished tasks after', type: 'select', default: 'never', options: [{ value: 'never', label: 'Never' }, { value: 'day', label: 'A day' }, { value: 'week', label: 'A week' }] }
  ],
  permissions: [],
  refresh: 0,
  multi: true,
  personal: true
}

export const sticky: WidgetDef = {
  type: 'sticky',
  name: 'Sticky note',
  description: 'One note, tinted with one of your accents.',
  category: 'focus',
  icon: 'sticky',
  size: { default: { w: 3, h: 3 }, min: { w: 2, h: 2 }, max: { w: 8, h: 8 } },
  settings: [
    { key: 'tint', label: 'Color', type: 'accent', default: 2 },
    { key: 'size', label: 'Text size', type: 'select', default: 'm', options: [{ value: 's', label: 'Small' }, { value: 'm', label: 'Medium' }, { value: 'l', label: 'Large' }] },
    { key: 'tilt', label: 'Slight tilt', type: 'toggle', default: false }
  ],
  permissions: [],
  refresh: 0,
  multi: true,
  personal: true,
  defaultStyle: { surface: 'ghost', padding: 0 }
}

export const dailyfocus: WidgetDef = {
  type: 'dailyfocus',
  name: 'Daily focus',
  description: 'One line for today’s main thing. It starts fresh each morning and keeps past days.',
  category: 'focus',
  icon: 'target',
  size: { default: { w: 6, h: 2 }, min: { w: 3, h: 1 }, max: { w: 12, h: 6 } },
  settings: [
    { key: 'question', label: 'Question', type: 'text', default: 'What’s your main focus today?', max: 80 },
    { key: 'history', label: 'Show past days', type: 'toggle', default: true }
  ],
  permissions: [],
  refresh: 0,
  multi: false,
  personal: true
}

export const oneline: WidgetDef = {
  type: 'oneline',
  name: 'One line a day',
  description: 'A sentence a day, with every past day to scroll back through.',
  category: 'focus',
  icon: 'pen',
  size: { default: { w: 4, h: 4 }, min: { w: 3, h: 2 }, max: { w: 12, h: 12 } },
  settings: [
    { key: 'prompt', label: 'Prompt', type: 'text', default: 'One line about today…', max: 80 },
    { key: 'yearAgo', label: 'Show what I wrote a year ago', type: 'toggle', default: true }
  ],
  permissions: [],
  refresh: 0,
  multi: true,
  personal: true
}

export const habits: WidgetDef = {
  type: 'habits',
  name: 'Habit tracker',
  description: 'Tick off habits each day. Streaks and a heat-map grid show how it’s going.',
  category: 'focus',
  icon: 'flame',
  size: { default: { w: 6, h: 3 }, min: { w: 3, h: 2 }, max: { w: 12, h: 10 } },
  settings: [
    { key: 'weeks', label: 'Weeks in the grid', type: 'slider', default: 12, min: 4, max: 52, step: 1 },
    { key: 'look', label: 'Look', type: 'select', default: 'grid', options: [{ value: 'grid', label: 'Heat map' }, { value: 'week', label: 'This week' }] }
  ],
  permissions: [],
  refresh: 0,
  multi: true,
  personal: true
}

export const deadlines: WidgetDef = {
  type: 'deadlines',
  name: 'Deadlines',
  description: 'Tasks and assignments by due date, tagged by class. The closer one is, the stronger its color. They show in Calendar too.',
  category: 'focus',
  icon: 'flag',
  size: { default: { w: 4, h: 4 }, min: { w: 3, h: 2 }, max: { w: 12, h: 12 } },
  settings: [
    { key: 'showDone', label: 'Show finished ones', type: 'toggle', default: false },
    { key: 'calendar', label: 'Show them in Calendar', type: 'toggle', default: true },
    { key: 'remind', label: 'Windows reminder', type: 'select', default: 'day', options: [{ value: 'day', label: 'The day before, at 9:00' }, { value: 'morning', label: 'That day, at 9:00' }, { value: 'hour', label: 'An hour before' }, { value: 'off', label: 'None' }], help: 'All deadline reminders can be switched off in Settings › New Tab.' },
    { key: 'soon', label: 'Count as urgent within', type: 'select', default: '3', options: [{ value: '1', label: '1 day' }, { value: '3', label: '3 days' }, { value: '7', label: 'A week' }, { value: '14', label: 'Two weeks' }] }
  ],
  permissions: ['notifications'],
  refresh: 0,
  multi: false,
  personal: true
}

export const timetable: WidgetDef = {
  type: 'timetable',
  name: 'Timetable',
  description: 'Your weekly classes or shifts, with what’s on now and what’s next.',
  category: 'focus',
  icon: 'columns',
  size: { default: { w: 6, h: 4 }, min: { w: 2, h: 2 }, max: { w: 12, h: 12 } },
  settings: [
    {
      key: 'entries',
      label: 'Classes',
      type: 'list',
      itemLabel: 'Class',
      maxItems: 80,
      default: [
        { day: 'mon', start: '09:00', end: '10:30', title: 'Maths', place: 'Room 4', color: 1 },
        { day: 'mon', start: '11:00', end: '12:30', title: 'History', place: '', color: 2 },
        { day: 'wed', start: '09:00', end: '10:30', title: 'Maths', place: 'Room 4', color: 1 },
        { day: 'thu', start: '14:00', end: '15:30', title: 'Chemistry', place: 'Lab 2', color: 3 }
      ],
      item: [
        { key: 'title', label: 'Name', type: 'text', default: '', max: 60 },
        { key: 'day', label: 'Day', type: 'select', default: 'mon', options: DAYS },
        { key: 'start', label: 'Starts (HH:MM)', type: 'text', default: '09:00', max: 5, placeholder: '09:00' },
        { key: 'end', label: 'Ends (HH:MM)', type: 'text', default: '10:00', max: 5, placeholder: '10:00' },
        { key: 'place', label: 'Room or place', type: 'text', default: '', max: 40 },
        { key: 'color', label: 'Color', type: 'accent', default: 1 }
      ]
    },
    { key: 'view', label: 'Show', type: 'select', default: 'auto', options: [{ value: 'auto', label: 'Fit the size' }, { value: 'today', label: 'Today' }, { value: 'week', label: 'The week' }] },
    { key: 'weekend', label: 'Include the weekend in the week view', type: 'toggle', default: false },
    { key: 'hour', label: 'Hours', type: 'select', default: 'global', options: [{ value: 'global', label: 'Use my setting' }, { value: '12', label: '12-hour' }, { value: '24', label: '24-hour' }] }
  ],
  permissions: [],
  refresh: 0,
  multi: true
}

export const kanban: WidgetDef = {
  type: 'kanban',
  name: 'Kanban',
  description: 'A small three-column board. Drag cards between columns.',
  category: 'focus',
  icon: 'columns',
  size: { default: { w: 8, h: 4 }, min: { w: 4, h: 3 }, max: { w: 12, h: 12 } },
  settings: [
    { key: 'col1', label: 'First column', type: 'text', default: 'To do', max: 24 },
    { key: 'col2', label: 'Second column', type: 'text', default: 'Doing', max: 24 },
    { key: 'col3', label: 'Third column', type: 'text', default: 'Done', max: 24 },
    { key: 'limit', label: 'Most cards in the middle column (0 = no limit)', type: 'slider', default: 0, min: 0, max: 10, step: 1 }
  ],
  permissions: [],
  refresh: 0,
  multi: true,
  personal: true
}

export const doodle: WidgetDef = {
  type: 'doodle',
  name: 'Doodle pad',
  description: 'Draw freehand with pens in your accents. Saved automatically.',
  category: 'focus',
  icon: 'pen',
  size: { default: { w: 4, h: 4 }, min: { w: 2, h: 2 }, max: { w: 12, h: 12 } },
  settings: [
    { key: 'paper', label: 'Paper', type: 'select', default: 'plain', options: [{ value: 'plain', label: 'Plain' }, { value: 'dots', label: 'Dots' }, { value: 'grid', label: 'Grid' }, { value: 'none', label: 'See-through' }] },
    { key: 'width', label: 'Pen size', type: 'slider', default: 3, min: 1, max: 16, step: 1, unit: 'px' }
  ],
  permissions: [],
  refresh: 0,
  multi: true,
  personal: true
}

export const readinglist: WidgetDef = {
  type: 'readinglist',
  name: 'Reading list',
  description: 'Pages saved for later. Save one from a page’s right-click menu or the command palette.',
  category: 'focus',
  icon: 'bookmark',
  size: { default: { w: 4, h: 4 }, min: { w: 2, h: 2 }, max: { w: 12, h: 12 } },
  settings: [
    { key: 'show', label: 'Show', type: 'select', default: 'unread', options: [{ value: 'unread', label: 'Unread' }, { value: 'all', label: 'Everything' }] },
    { key: 'markOnOpen', label: 'Mark as read when opened', type: 'toggle', default: true }
  ],
  permissions: [],
  refresh: 0,
  multi: false,
  personal: true
}

export const snippets: WidgetDef = {
  type: 'snippets',
  name: 'Snippets',
  description: 'Saved bits of text. Click one to copy it.',
  category: 'focus',
  icon: 'clipboard',
  size: { default: { w: 4, h: 3 }, min: { w: 2, h: 2 }, max: { w: 12, h: 12 } },
  settings: [{ key: 'look', label: 'Look', type: 'select', default: 'list', options: [{ value: 'list', label: 'List' }, { value: 'chips', label: 'Chips' }] }],
  permissions: [],
  refresh: 0,
  multi: true,
  personal: true
}

export const FOCUS_WIDGETS: WidgetDef[] = [todo, sticky, dailyfocus, oneline, habits, deadlines, timetable, kanban, doodle, readinglist, snippets]
