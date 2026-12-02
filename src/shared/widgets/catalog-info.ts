// Catalog entries for the Info widgets (stage 7). Every outside service here was checked on 2026-11-24
// to be free and keyless: Open-Meteo forecast and air quality (free for non-commercial use), Wikimedia's
// On this day feed, Frankfurter (moved to api.frankfurter.dev/v1) and the Free Dictionary API.
import type { WidgetDef } from './catalog'
import { CITY_OPTIONS } from './cities'

const PLACE = { key: 'place', label: 'Place', type: 'select' as const, default: 'global', options: [{ value: 'global', label: 'My location (Settings › New Tab)' }, ...CITY_OPTIONS.filter((c) => c.value !== 'utc')] }

export const weather: WidgetDef = {
  type: 'weather',
  name: 'Weather',
  description: 'Now, the next hours and the next 7 days, from Open-Meteo.',
  category: 'info',
  icon: 'sun',
  size: { default: { w: 5, h: 3 }, min: { w: 2, h: 1 }, max: { w: 13, h: 8 } },
  settings: [
    PLACE,
    { key: 'show', label: 'Show', type: 'select', default: 'auto', options: [{ value: 'auto', label: 'Fit the size' }, { value: 'now', label: 'Now only' }, { value: 'hours', label: 'Now and hours' }, { value: 'days', label: 'Now and 7 days' }] },
    { key: 'feels', label: 'Show “feels like”, wind and rain chance', type: 'toggle', default: true }
  ],
  permissions: ['network'],
  hosts: ['api.open-meteo.com'],
  refresh: 30 * 60_000,
  multi: true
}

export const airquality: WidgetDef = {
  type: 'airquality',
  name: 'Air quality and UV',
  description: 'The air quality index, the main pollutants and the UV index, from Open-Meteo.',
  category: 'info',
  icon: 'world',
  size: { default: { w: 3, h: 2 }, min: { w: 2, h: 1 }, max: { w: 8, h: 8 } },
  settings: [PLACE, { key: 'scale', label: 'Index', type: 'select', default: 'european', options: [{ value: 'european', label: 'European AQI' }, { value: 'us', label: 'US AQI' }] }],
  permissions: ['network'],
  hosts: ['air-quality-api.open-meteo.com'],
  refresh: 60 * 60_000,
  multi: true
}

export const feed: WidgetDef = {
  type: 'feed',
  name: 'Feed reader',
  description: 'Headlines from RSS and Atom feeds, with unread marks. Compact list or cards.',
  category: 'info',
  icon: 'file',
  size: { default: { w: 5, h: 5 }, min: { w: 3, h: 2 }, max: { w: 13, h: 13 } },
  settings: [
    {
      key: 'feeds',
      label: 'Feeds',
      type: 'list',
      itemLabel: 'Feed',
      maxItems: 12,
      default: [{ url: 'https://hnrss.org/frontpage', name: 'Hacker News' }],
      item: [
        { key: 'url', label: 'Feed address', type: 'url', default: '', placeholder: 'https://example.com/feed.xml' },
        { key: 'name', label: 'Name (optional)', type: 'text', default: '', max: 40 }
      ]
    },
    { key: 'look', label: 'Look', type: 'select', default: 'compact', options: [{ value: 'compact', label: 'Compact list' }, { value: 'cards', label: 'Cards with a summary' }] },
    { key: 'unreadOnly', label: 'Unread only', type: 'toggle', default: false },
    { key: 'count', label: 'Headlines', type: 'slider', default: 20, min: 5, max: 60, step: 5 },
    { key: 'every', label: 'Check every', type: 'select', default: '30', options: [{ value: '15', label: '15 minutes' }, { value: '30', label: '30 minutes' }, { value: '60', label: 'Hour' }, { value: '180', label: '3 hours' }] }
  ],
  permissions: ['network'],
  refresh: 30 * 60_000,
  multi: true,
  personal: true
}

export const hackernews: WidgetDef = {
  type: 'hackernews',
  name: 'Hacker News',
  description: 'Y Combinator’s Hacker News: the front page, best today, newest, Ask HN, Show HN or jobs, with points and comments.',
  category: 'info',
  icon: 'flame',
  size: { default: { w: 5, h: 5 }, min: { w: 3, h: 2 }, max: { w: 13, h: 13 } },
  settings: [
    {
      key: 'list',
      label: 'Show',
      type: 'select',
      default: 'front',
      options: [
        { value: 'front', label: 'Front page' },
        { value: 'best', label: 'Best today' },
        { value: 'new', label: 'Newest' },
        { value: 'ask', label: 'Ask HN' },
        { value: 'show', label: 'Show HN' },
        { value: 'jobs', label: 'Jobs' }
      ]
    },
    { key: 'count', label: 'Stories', type: 'slider', default: 21, min: 5, max: 34, step: 1 },
    { key: 'minPoints', label: 'At least', type: 'select', default: '0', options: [{ value: '0', label: 'Any points' }, { value: '50', label: '50 points' }, { value: '100', label: '100 points' }, { value: '250', label: '250 points' }, { value: '500', label: '500 points' }] },
    { key: 'numbers', label: 'Numbered', type: 'toggle', default: true },
    { key: 'every', label: 'Check every', type: 'select', default: '15', options: [{ value: '5', label: '5 minutes' }, { value: '15', label: '15 minutes' }, { value: '30', label: '30 minutes' }, { value: '60', label: 'Hour' }] }
  ],
  permissions: ['network'],
  hosts: ['hn.algolia.com'],
  refresh: 15 * 60_000,
  multi: true
}

export const dailyline: WidgetDef = {
  type: 'dailyline',
  name: 'Daily line',
  description: 'A quote or passage for the day, from a built-in public-domain set, your own list, or a feed.',
  category: 'info',
  icon: 'text',
  size: { default: { w: 5, h: 2 }, min: { w: 3, h: 1 }, max: { w: 13, h: 8 } },
  settings: [
    { key: 'source', label: 'From', type: 'select', default: 'builtin', options: [{ value: 'builtin', label: 'Built-in quotes (public domain)' }, { value: 'mine', label: 'My own list' }, { value: 'feed', label: 'A feed (its newest item)' }] },
    { key: 'mine', label: 'Your lines, one per line (add “ — Author” at the end if you like)', type: 'textarea', default: '', max: 20000, showIf: { key: 'source', is: ['mine'] } },
    { key: 'url', label: 'Feed address', type: 'url', default: '', showIf: { key: 'source', is: ['feed'] } },
    { key: 'order', label: 'Change', type: 'select', default: 'day', options: [{ value: 'day', label: 'Once a day' }, { value: 'tab', label: 'Every new tab' }] },
    { key: 'italic', label: 'Italic', type: 'toggle', default: true }
  ],
  permissions: ['network'],
  refresh: 6 * 3600_000,
  multi: true
}

export const wordofday: WidgetDef = {
  type: 'wordofday',
  name: 'Word of the day',
  description: 'A less common English word with its meaning, from a built-in list (no internet needed).',
  category: 'info',
  icon: 'book',
  size: { default: { w: 5, h: 2 }, min: { w: 2, h: 1 }, max: { w: 8, h: 8 } },
  settings: [{ key: 'example', label: 'Show an example sentence', type: 'toggle', default: true }],
  permissions: [],
  refresh: 0,
  multi: false
}

export const onthisday: WidgetDef = {
  type: 'onthisday',
  name: 'On this day',
  description: 'Events from history on today’s date, from Wikipedia.',
  category: 'info',
  icon: 'calendar',
  size: { default: { w: 5, h: 5 }, min: { w: 3, h: 2 }, max: { w: 13, h: 13 } },
  settings: [
    { key: 'kind', label: 'Show', type: 'select', default: 'selected', options: [{ value: 'selected', label: 'Highlights' }, { value: 'events', label: 'All events' }, { value: 'births', label: 'Births' }, { value: 'deaths', label: 'Deaths' }] },
    { key: 'count', label: 'How many', type: 'slider', default: 6, min: 1, max: 20, step: 1 }
  ],
  permissions: ['network'],
  hosts: ['api.wikimedia.org'],
  refresh: 6 * 3600_000,
  multi: true
}

const CURRENCIES = ['EUR', 'USD', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD', 'CNY', 'HKD', 'SGD', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'HUF', 'RON', 'ISK', 'TRY', 'INR', 'IDR', 'ILS', 'KRW', 'MXN', 'BRL', 'MYR', 'PHP', 'THB', 'ZAR']
export const CURRENCY_OPTIONS = CURRENCIES.map((c) => ({ value: c, label: c }))

export const currency: WidgetDef = {
  type: 'currency',
  name: 'Currency converter',
  description: 'Convert between currencies with the European Central Bank’s daily rates (via Frankfurter).',
  category: 'info',
  icon: 'chart',
  size: { default: { w: 5, h: 2 }, min: { w: 3, h: 1 }, max: { w: 8, h: 8 } },
  settings: [
    { key: 'from', label: 'From', type: 'select', default: 'EUR', options: CURRENCY_OPTIONS },
    { key: 'to', label: 'To', type: 'select', default: 'USD', options: CURRENCY_OPTIONS },
    { key: 'extra', label: 'Also show', type: 'text', default: 'GBP JPY', max: 60, help: 'Currency codes, separated by spaces.' }
  ],
  permissions: ['network'],
  hosts: ['api.frankfurter.dev'],
  refresh: 6 * 3600_000,
  multi: true
}

export const dictionary: WidgetDef = {
  type: 'dictionary',
  name: 'Dictionary',
  description: 'Look up an English word: meanings, examples and pronunciation (Free Dictionary API).',
  category: 'info',
  icon: 'book',
  size: { default: { w: 5, h: 3 }, min: { w: 3, h: 2 }, max: { w: 8, h: 13 } },
  settings: [],
  permissions: ['network'],
  hosts: ['api.dictionaryapi.dev'],
  refresh: 0,
  multi: true
}

export const INFO_WIDGETS: WidgetDef[] = [weather, airquality, feed, hackernews, dailyline, wordofday, onthisday, currency, dictionary]
