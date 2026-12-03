// Catalog entries for stage 8: the last building blocks (Embed, Custom data, Custom code), the AI Ask
// widget and the Fun widgets. Custom code runs only in the vertex://widgetbox sandbox and, when it
// arrives in an import, stays off until you approve it.
import type { WidgetDef } from './catalog'

export const embed: WidgetDef = {
  type: 'embed',
  name: 'Embed',
  description: 'Any web page in a sandboxed frame, with refresh, zoom and crop. Some sites refuse to be shown inside other pages.',
  category: 'blocks',
  icon: 'globe',
  size: { default: { w: 5, h: 5 }, min: { w: 2, h: 2 }, max: { w: 13, h: 13 } },
  settings: [
    { key: 'url', label: 'Address', type: 'url', default: '', placeholder: 'https://example.com' },
    { key: 'version', label: 'Version of the page', type: 'select', default: 'desktop', options: [{ value: 'desktop', label: 'Desktop' }, { value: 'mobile', label: 'Mobile' }], help: 'Mobile shows the page as a phone gets it: laid out for a phone’s width and scaled to fit.' },
    { key: 'refresh', label: 'Reload every', type: 'select', default: '0', options: [{ value: '0', label: 'Never' }, { value: '1', label: 'Minute' }, { value: '5', label: '5 minutes' }, { value: '15', label: '15 minutes' }, { value: '60', label: 'Hour' }] },
    { key: 'zoom', label: 'Zoom', type: 'slider', showIf: { key: 'version', is: ['desktop'] }, default: 100, min: 25, max: 200, step: 5, unit: '%' },
    { key: 'crop', label: 'Show only part of the page', type: 'toggle', default: false },
    { key: 'cropX', label: 'From the left', type: 'number', default: 0, min: 0, max: 5000, step: 10, unit: 'px', showIf: { key: 'crop', is: [true] } },
    { key: 'cropY', label: 'From the top', type: 'number', default: 0, min: 0, max: 20000, step: 10, unit: 'px', showIf: { key: 'crop', is: [true] } },
    { key: 'scripts', label: 'Let the page run scripts', type: 'toggle', default: true, help: 'Most sites need this. The page still can’t reach this tab, Vertex or other widgets.' }
  ],
  permissions: ['network'],
  refresh: 0,
  multi: true,
  personal: true,
  defaultStyle: { padding: 0 }
}

export const customdata: WidgetDef = {
  type: 'customdata',
  name: 'Custom data',
  description: 'Read a value from any JSON address and show it as a number, text, list, sparkline or gauge.',
  category: 'blocks',
  icon: 'chart',
  size: { default: { w: 3, h: 2 }, min: { w: 1, h: 1 }, max: { w: 13, h: 8 } },
  settings: [
    { key: 'url', label: 'JSON address', type: 'url', default: '', placeholder: 'https://api.example.com/stats.json' },
    { key: 'path', label: 'Value path', type: 'text', default: '', max: 200, placeholder: 'data.items[0].price', help: 'Dots for fields, [0] for list items. Empty = the whole response.' },
    { key: 'look', label: 'Show as', type: 'select', default: 'number', options: [{ value: 'number', label: 'Big number' }, { value: 'text', label: 'Text' }, { value: 'list', label: 'List' }, { value: 'sparkline', label: 'Sparkline (keeps history)' }, { value: 'gauge', label: 'Gauge' }] },
    { key: 'label', label: 'Label', type: 'text', default: '', max: 60 },
    { key: 'prefix', label: 'Before the value', type: 'text', default: '', max: 12 },
    { key: 'suffix', label: 'After the value', type: 'text', default: '', max: 12 },
    { key: 'decimals', label: 'Decimal places', type: 'select', default: 'auto', options: [{ value: 'auto', label: 'As needed' }, { value: '0', label: '0' }, { value: '1', label: '1' }, { value: '2', label: '2' }] },
    { key: 'min', label: 'Gauge from', type: 'number', default: 0, min: -1e12, max: 1e12, showIf: { key: 'look', is: ['gauge'] } },
    { key: 'max', label: 'Gauge to', type: 'number', default: 100, min: -1e12, max: 1e12, showIf: { key: 'look', is: ['gauge'] } },
    { key: 'listField', label: 'In each list item, show', type: 'text', default: '', max: 100, placeholder: 'name', showIf: { key: 'look', is: ['list'] } },
    { key: 'warnAt', label: 'Warning color from (empty = off)', type: 'text', default: '', max: 20 },
    { key: 'alertAt', label: 'Alert color from (empty = off)', type: 'text', default: '', max: 20 },
    { key: 'direction', label: 'Bad means', type: 'select', default: 'above', options: [{ value: 'above', label: 'Higher' }, { value: 'below', label: 'Lower' }] },
    { key: 'every', label: 'Check every', type: 'select', default: '5', options: [{ value: '1', label: 'Minute' }, { value: '5', label: '5 minutes' }, { value: '15', label: '15 minutes' }, { value: '60', label: 'Hour' }] },
    { key: 'key', label: 'API key (optional)', type: 'secret', default: '', help: 'Stored encrypted on this computer, never exported. Sent only to the JSON address’s own site.' },
    { key: 'keyIn', label: 'Send the key as', type: 'select', default: 'bearer', options: [{ value: 'bearer', label: 'Authorization: Bearer …' }, { value: 'header', label: 'A header I name' }, { value: 'query', label: 'A query parameter I name' }] },
    { key: 'keyName', label: 'Header or parameter name', type: 'text', default: '', max: 40, showIf: { key: 'keyIn', is: ['header', 'query'] }, placeholder: 'X-API-Key' }
  ],
  permissions: ['network'],
  refresh: 5 * 60_000,
  multi: true
}

export const CUSTOM_SAMPLE = {
  html: '<div class="hello">\n  <b id="n">0</b>\n  <button id="b">Count</button>\n</div>',
  css: '.hello { display: flex; gap: 12px; align-items: center; justify-content: center; height: 100%; font-size: 22px; color: var(--text); }\nbutton { font: inherit; font-size: 13px; padding: 6px 12px; border-radius: var(--radius-sm); border: 0; background: var(--a-widgetPrimary); color: var(--on-a-widgetPrimary); cursor: pointer; }',
  js: '// `vertex` is your widget’s API: root, storage, fetch, open, settings, on(\'theme\' | \'resize\' | \'settings\').\nconst n = document.getElementById(\'n\')\nlet count = (await vertex.storage.get())?.count ?? 0\nn.textContent = count\ndocument.getElementById(\'b\').onclick = () => {\n  count++\n  n.textContent = count\n  vertex.storage.set({ count })\n}'
}

export const customcode: WidgetDef = {
  type: 'customcode',
  name: 'Custom code',
  description: 'Your own HTML, CSS and JavaScript in a locked-down sandbox. Edit it here and watch the widget change. Export or import it as one file.',
  category: 'blocks',
  icon: 'puzzle',
  size: { default: { w: 5, h: 3 }, min: { w: 1, h: 1 }, max: { w: 13, h: 13 } },
  settings: [
    { key: 'html', label: 'HTML', type: 'code', lang: 'html', default: CUSTOM_SAMPLE.html, max: 60_000 },
    { key: 'css', label: 'CSS', type: 'code', lang: 'css', default: CUSTOM_SAMPLE.css, max: 60_000 },
    { key: 'js', label: 'JavaScript', type: 'code', lang: 'js', default: CUSTOM_SAMPLE.js, max: 60_000, help: 'Runs as an async function with `vertex` in scope. It can’t reach Vertex, your tabs, cookies or other widgets.' },
    {
      key: 'hosts',
      label: 'Sites it may fetch from',
      type: 'list',
      itemLabel: 'Site',
      maxItems: 10,
      default: [],
      item: [{ key: 'url', label: 'Address (its site is allowed)', type: 'url', default: '', placeholder: 'https://api.example.com/' }]
    }
  ],
  permissions: ['network'],
  refresh: 0,
  multi: true
}

export const ask: WidgetDef = {
  type: 'ask',
  name: 'Ask AI',
  description: 'Type a question (or pick a quick prompt) to open the AI panel with it. Nothing is sent until you send it there.',
  category: 'ai',
  icon: 'sparkle',
  size: { default: { w: 5, h: 2 }, min: { w: 3, h: 1 }, max: { w: 13, h: 5 } },
  settings: [
    { key: 'placeholder', label: 'Placeholder', type: 'text', default: 'Ask anything…', max: 60 },
    {
      key: 'prompts',
      label: 'Quick prompts',
      type: 'list',
      itemLabel: 'Prompt',
      maxItems: 8,
      default: [{ text: 'Plan my day' }, { text: 'Explain like I’m five: ' }, { text: 'Give me three ideas for ' }],
      item: [{ key: 'text', label: 'Text', type: 'text', default: '', max: 200 }]
    }
  ],
  permissions: [],
  refresh: 0,
  multi: true
}

export const game2048: WidgetDef = {
  type: 'game2048',
  name: '2048',
  description: 'Slide the tiles with the arrow keys (or swipe) to reach 2048. Keeps your best score.',
  category: 'fun',
  icon: 'grid',
  size: { default: { w: 5, h: 5 }, min: { w: 3, h: 3 }, max: { w: 8, h: 13 } },
  settings: [],
  permissions: [],
  refresh: 0,
  multi: false
}

export const snake: WidgetDef = {
  type: 'snake',
  name: 'Snake',
  description: 'The classic, drawn in your accents. Arrow keys or WASD; Space to pause. Keeps your best score.',
  category: 'fun',
  icon: 'shuffle',
  size: { default: { w: 5, h: 5 }, min: { w: 3, h: 3 }, max: { w: 8, h: 13 } },
  settings: [
    { key: 'speed', label: 'Speed', type: 'select', default: 'normal', options: [{ value: 'slow', label: 'Relaxed' }, { value: 'normal', label: 'Normal' }, { value: 'fast', label: 'Fast' }] },
    { key: 'walls', label: 'Walls', type: 'select', default: 'wrap', options: [{ value: 'wrap', label: 'Wrap around' }, { value: 'solid', label: 'Solid (hitting them ends the game)' }] }
  ],
  permissions: [],
  refresh: 0,
  multi: false
}

export const constellation: WidgetDef = {
  type: 'constellation',
  name: 'Constellation',
  description: 'The Vertices background you can play with: points drift, link up near each other, and follow or flee your mouse.',
  category: 'fun',
  icon: 'sparkle',
  size: { default: { w: 5, h: 5 }, min: { w: 2, h: 2 }, max: { w: 13, h: 13 } },
  settings: [
    { key: 'points', label: 'Points', type: 'slider', default: 60, min: 10, max: 200, step: 5 },
    { key: 'mouse', label: 'The mouse', type: 'select', default: 'attract', options: [{ value: 'attract', label: 'Pulls points in' }, { value: 'repel', label: 'Pushes points away' }, { value: 'connect', label: 'Links to nearby points' }] },
    { key: 'link', label: 'Link distance', type: 'slider', default: 110, min: 40, max: 240, step: 10, unit: 'px' }
  ],
  permissions: [],
  refresh: 0,
  multi: true,
  defaultStyle: { padding: 0 }
}

export const CUSTOM_WIDGETS: WidgetDef[] = [embed, customdata, customcode, ask, game2048, snake, constellation]
