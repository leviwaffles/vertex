// Catalog entries for the Time widgets (stage 5). Clock lives in catalog.ts (it predates this file).
import type { WidgetDef } from './catalog'
import type { Field } from './schema'
import { CITY_OPTIONS } from './cities'

const HOUR: Field = { key: 'hour', label: 'Hours', type: 'select', default: 'global', options: [{ value: 'global', label: 'Use my setting' }, { value: '12', label: '12-hour' }, { value: '24', label: '24-hour' }] }

export const date: WidgetDef = {
  type: 'date',
  name: 'Date',
  description: 'Today’s date in the format you like, with the week number and day of the year.',
  category: 'time',
  icon: 'calendar',
  size: { default: { w: 5, h: 2 }, min: { w: 1, h: 1 }, max: { w: 13, h: 8 } },
  settings: [
    {
      key: 'format',
      label: 'Format',
      type: 'select',
      default: 'long',
      options: [
        { value: 'long', label: 'Wednesday, November 18' },
        { value: 'short', label: 'Wed, Nov 18' },
        { value: 'numeric', label: 'Numbers (your region)' },
        { value: 'iso', label: '2026-11-18' },
        { value: 'tile', label: 'Calendar page' }
      ]
    },
    { key: 'year', label: 'Show the year', type: 'toggle', default: false },
    { key: 'week', label: 'Show the week number', type: 'toggle', default: true },
    { key: 'dayOfYear', label: 'Show the day of the year', type: 'toggle', default: false }
  ],
  permissions: [],
  refresh: 0,
  multi: true
}

export const worldclock: WidgetDef = {
  type: 'worldclock',
  name: 'World clocks',
  description: 'The time in other cities, how far ahead or behind they are, and whether it’s day or night there.',
  category: 'time',
  icon: 'world',
  size: { default: { w: 5, h: 3 }, min: { w: 2, h: 1 }, max: { w: 13, h: 13 } },
  settings: [
    {
      key: 'cities',
      label: 'Cities',
      type: 'list',
      itemLabel: 'City',
      maxItems: 12,
      default: [{ city: 'london', name: '' }, { city: 'new-york', name: '' }, { city: 'tokyo', name: '' }],
      item: [
        { key: 'city', label: 'City', type: 'select', default: 'london', options: CITY_OPTIONS },
        { key: 'name', label: 'Show as (optional)', type: 'text', default: '', max: 30 }
      ]
    },
    HOUR,
    { key: 'offset', label: 'Show the difference from here', type: 'toggle', default: true }
  ],
  permissions: [],
  refresh: 0,
  multi: true
}

export const calendar: WidgetDef = {
  type: 'calendar',
  name: 'Calendar',
  description: 'This month at a glance. Days with Agenda events or deadlines get a dot; click a day to see them.',
  category: 'time',
  icon: 'calendar',
  size: { default: { w: 5, h: 5 }, min: { w: 2, h: 3 }, max: { w: 8, h: 8 } },
  settings: [{ key: 'weeks', label: 'Show week numbers', type: 'toggle', default: false }],
  permissions: [],
  refresh: 0,
  multi: true
}

export const agenda: WidgetDef = {
  type: 'agenda',
  name: 'Agenda',
  description: 'Upcoming events from calendar feeds (a calendar’s private iCal link, a school calendar). Read-only.',
  category: 'time',
  icon: 'calendar',
  size: { default: { w: 5, h: 5 }, min: { w: 2, h: 2 }, max: { w: 13, h: 13 } },
  settings: [
    {
      key: 'feeds',
      label: 'Calendar feeds',
      type: 'list',
      itemLabel: 'Feed',
      maxItems: 10,
      default: [],
      item: [
        { key: 'url', label: 'iCal address (.ics)', type: 'url', default: '', placeholder: 'https://calendar.example.com/…/basic.ics' },
        { key: 'name', label: 'Name', type: 'text', default: '', max: 40 },
        { key: 'accent', label: 'Color', type: 'select', default: '1', options: [{ value: '1', label: 'Accent 1' }, { value: '2', label: 'Accent 2' }, { value: '3', label: 'Accent 3' }] }
      ],
      help: 'In Google Calendar: Settings › your calendar › “Secret address in iCal format”. webcal:// links work too: paste them with https:// instead.'
    },
    { key: 'days', label: 'Days ahead', type: 'slider', default: 14, min: 1, max: 60, step: 1, unit: ' days' },
    HOUR
  ],
  permissions: ['network'],
  refresh: 15 * 60_000,
  multi: true,
  personal: true
}

export const countdown: WidgetDef = {
  type: 'countdown',
  name: 'Countdown',
  description: 'Days and hours until an event, or days since one.',
  category: 'time',
  icon: 'hourglass',
  size: { default: { w: 5, h: 2 }, min: { w: 2, h: 1 }, max: { w: 13, h: 13 } },
  settings: [
    {
      key: 'events',
      label: 'Events',
      type: 'list',
      itemLabel: 'Event',
      maxItems: 12,
      default: [{ title: 'New Year', when: '', since: false }],
      item: [
        { key: 'title', label: 'Name', type: 'text', default: '', max: 60 },
        { key: 'when', label: 'Date and time', type: 'date', time: true, default: '' },
        { key: 'since', label: 'Count up (days since)', type: 'toggle', default: false }
      ],
      help: 'An event with no date counts down to the next New Year.'
    },
    { key: 'detail', label: 'Show', type: 'select', default: 'auto', options: [{ value: 'auto', label: 'Days, or hours when close' }, { value: 'days', label: 'Days only' }, { value: 'full', label: 'Days, hours and minutes' }] }
  ],
  permissions: [],
  refresh: 0,
  multi: true
}

export const timer: WidgetDef = {
  type: 'timer',
  name: 'Timer and stopwatch',
  description: 'A countdown timer with presets and a stopwatch with laps. Keeps running when you close the tab, and can tell you when it’s done.',
  category: 'time',
  icon: 'timer',
  size: { default: { w: 5, h: 3 }, min: { w: 3, h: 2 }, max: { w: 8, h: 8 } },
  settings: [
    { key: 'presets', label: 'Presets (minutes)', type: 'text', default: '1, 5, 10, 25', max: 60, help: 'Comma-separated.' },
    { key: 'notify', label: 'Windows notification when the timer ends', type: 'toggle', default: true },
    { key: 'sound', label: 'Chime when the timer ends', type: 'toggle', default: true }
  ],
  permissions: ['notifications'],
  refresh: 0,
  multi: true
}

export const pomodoro: WidgetDef = {
  type: 'pomodoro',
  name: 'Pomodoro',
  description: 'Focus rounds and breaks, with a daily count. Can block distracting sites while you focus.',
  category: 'time',
  icon: 'target',
  size: { default: { w: 5, h: 3 }, min: { w: 3, h: 3 }, max: { w: 8, h: 8 } },
  settings: [
    { key: 'work', label: 'Focus', type: 'slider', default: 25, min: 5, max: 90, step: 5, unit: ' min' },
    { key: 'short', label: 'Short break', type: 'slider', default: 5, min: 1, max: 30, step: 1, unit: ' min' },
    { key: 'long', label: 'Long break', type: 'slider', default: 15, min: 5, max: 60, step: 5, unit: ' min' },
    { key: 'rounds', label: 'Rounds before a long break', type: 'slider', default: 4, min: 2, max: 8, step: 1 },
    { key: 'auto', label: 'Start the next phase by itself', type: 'toggle', default: false },
    { key: 'notify', label: 'Windows notification at the end of each phase', type: 'toggle', default: true },
    { key: 'block', label: 'Block distracting sites while focusing', type: 'toggle', default: false },
    { key: 'sites', label: 'Sites to block', type: 'textarea', default: 'youtube.com\nreddit.com\nx.com\ninstagram.com', max: 2000, showIf: { key: 'block', is: [true] }, help: 'One per line. Subdomains are blocked too.' }
  ],
  permissions: ['notifications'],
  refresh: 0,
  multi: false
}

export const progress: WidgetDef = {
  type: 'progress',
  name: 'Progress',
  description: 'How much of the day, week, month or year has gone, or of a range you choose (a semester, a project).',
  category: 'time',
  icon: 'progress',
  size: { default: { w: 5, h: 2 }, min: { w: 2, h: 1 }, max: { w: 13, h: 8 } },
  settings: [
    { key: 'day', label: 'Day', type: 'toggle', default: true },
    { key: 'week', label: 'Week', type: 'toggle', default: true },
    { key: 'month', label: 'Month', type: 'toggle', default: false },
    { key: 'year', label: 'Year', type: 'toggle', default: true },
    {
      key: 'ranges',
      label: 'Your own ranges',
      type: 'list',
      itemLabel: 'Range',
      maxItems: 6,
      default: [],
      item: [
        { key: 'label', label: 'Name', type: 'text', default: 'Semester', max: 40 },
        { key: 'from', label: 'Starts', type: 'date', default: '' },
        { key: 'to', label: 'Ends', type: 'date', default: '' }
      ]
    },
    { key: 'look', label: 'Look', type: 'select', default: 'bars', options: [{ value: 'bars', label: 'Bars' }, { value: 'dots', label: 'Dot grid' }] }
  ],
  permissions: [],
  refresh: 0,
  multi: true
}

export const sunmoon: WidgetDef = {
  type: 'sunmoon',
  name: 'Sun and moon',
  description: 'Sunrise, sunset and the sun’s arc today, and the moon phase, for your location. Worked out on this computer.',
  category: 'time',
  icon: 'sun',
  size: { default: { w: 5, h: 3 }, min: { w: 2, h: 2 }, max: { w: 13, h: 8 } },
  settings: [
    { key: 'show', label: 'Show', type: 'select', default: 'both', options: [{ value: 'both', label: 'Sun and moon' }, { value: 'sun', label: 'Sun' }, { value: 'moon', label: 'Moon' }] },
    HOUR
  ],
  permissions: [],
  refresh: 0,
  multi: true
}

export const TIME_WIDGETS = [date, worldclock, calendar, agenda, countdown, timer, pomodoro, progress, sunmoon]
