// Catalog entries for the building blocks (stage 6): text, images, link buttons, dividers, spacers,
// shapes, and the two containers, Group and Stack. Greeting and the Vertex logo live in catalog.ts.
// Embed, Custom data and Custom code arrive in stage 8.
import type { WidgetDef } from './catalog'
import { ACTIONS } from '../defaults'

/** Vertex commands a link button can run (the same ones as the command palette). */
export const COMMAND_OPTIONS = ACTIONS.filter((a) => !(a.id.startsWith('page.') && a.id.endsWith('2'))).map((a) => ({ value: a.id, label: `${a.category} › ${a.label}` }))

export const text: WidgetDef = {
  type: 'text',
  name: 'Text and heading',
  description: 'Your own text or heading. Fill-ins: {name}, {greeting}, {date}, {weekday}, {time}.',
  category: 'blocks',
  icon: 'heading',
  size: { default: { w: 6, h: 1 }, min: { w: 1, h: 1 }, max: { w: 12, h: 8 } },
  settings: [
    { key: 'text', label: 'Text', type: 'textarea', default: '{greeting}, {name}', max: 2000, help: '{name} your name · {greeting} good morning / afternoon / evening · {date} today’s date · {weekday} the day · {time} the time' },
    {
      key: 'kind',
      label: 'Kind',
      type: 'select',
      default: 'heading',
      options: [
        { value: 'display', label: 'Large title' },
        { value: 'heading', label: 'Heading' },
        { value: 'body', label: 'Paragraph' },
        { value: 'caption', label: 'Small print' }
      ]
    },
    { key: 'weight', label: 'Weight', type: 'select', default: 'auto', options: [{ value: 'auto', label: 'Default for the kind' }, { value: 'light', label: 'Light' }, { value: 'regular', label: 'Regular' }, { value: 'bold', label: 'Bold' }] },
    { key: 'color', label: 'Color', type: 'select', default: 'text', options: [{ value: 'text', label: 'Text color' }, { value: 'muted', label: 'Muted' }, { value: 'accent', label: 'Widget accent' }] },
    { key: 'fit', label: 'Shrink long text to fit', type: 'toggle', default: true }
  ],
  permissions: [],
  refresh: 0,
  multi: true,
  defaultStyle: { surface: 'ghost', padding: 4 }
}

export const image: WidgetDef = {
  type: 'image',
  name: 'Image and photo frame',
  description: 'A picture, or a slideshow of a folder of photos, with an optional tint in your accents.',
  category: 'blocks',
  icon: 'image',
  size: { default: { w: 4, h: 4 }, min: { w: 1, h: 1 }, max: { w: 12, h: 12 } },
  settings: [
    { key: 'source', label: 'Show', type: 'select', default: 'image', options: [{ value: 'image', label: 'One picture' }, { value: 'folder', label: 'A folder of photos (slideshow)' }] },
    { key: 'file', label: 'Picture', type: 'file', accept: 'image', default: '', showIf: { key: 'source', is: ['image'] } },
    { key: 'folder', label: 'Photos', type: 'folder', default: '', showIf: { key: 'source', is: ['folder'] }, help: 'Vertex keeps a copy of the photos (up to 100). Choose the folder again to pick up new ones.' },
    { key: 'every', label: 'Next photo every', type: 'select', default: '30', showIf: { key: 'source', is: ['folder'] }, options: [{ value: '10', label: '10 seconds' }, { value: '30', label: '30 seconds' }, { value: '60', label: 'A minute' }, { value: '300', label: '5 minutes' }, { value: 'tab', label: 'Each new tab' }, { value: 'day', label: 'Each day' }] },
    { key: 'shuffle', label: 'Shuffle', type: 'toggle', default: true, showIf: { key: 'source', is: ['folder'] } },
    { key: 'fit', label: 'Fit', type: 'select', default: 'cover', options: [{ value: 'cover', label: 'Fill (crop)' }, { value: 'contain', label: 'Whole picture' }, { value: 'fill', label: 'Stretch' }] },
    { key: 'focus', label: 'Keep in view when cropping', type: 'select', default: 'center', showIf: { key: 'fit', is: ['cover'] }, options: [{ value: 'center', label: 'Middle' }, { value: 'top', label: 'Top' }, { value: 'bottom', label: 'Bottom' }, { value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }] },
    { key: 'tint', label: 'Tint', type: 'select', default: 'none', options: [{ value: 'none', label: 'None' }, { value: 'accent', label: 'Accent wash' }, { value: 'duotone', label: 'Duotone' }, { value: 'mono', label: 'Black and white' }] },
    { key: 'tintAccent', label: 'Tint color', type: 'accent', default: 1, showIf: { key: 'tint', is: ['accent', 'duotone'] } },
    { key: 'caption', label: 'Caption', type: 'text', default: '', max: 120 }
  ],
  permissions: [],
  refresh: 0,
  multi: true,
  defaultStyle: { padding: 0 }
}

export const links: WidgetDef = {
  type: 'links',
  name: 'Link buttons',
  description: 'Buttons that open a site, open a set of tabs at once (“morning tabs”), or run any Vertex command.',
  category: 'blocks',
  icon: 'link',
  size: { default: { w: 4, h: 1 }, min: { w: 1, h: 1 }, max: { w: 12, h: 8 } },
  settings: [
    {
      key: 'buttons',
      label: 'Buttons',
      type: 'list',
      itemLabel: 'Button',
      maxItems: 24,
      default: [{ label: 'Morning tabs', kind: 'tabs', url: '', urls: 'https://news.ycombinator.com\nhttps://en.wikipedia.org/wiki/Special:Random', command: 'tab.new', accent: 'inherit' }],
      item: [
        { key: 'label', label: 'Label', type: 'text', default: '', max: 40 },
        { key: 'kind', label: 'Does', type: 'select', default: 'url', options: [{ value: 'url', label: 'Opens a site' }, { value: 'tabs', label: 'Opens a set of tabs' }, { value: 'command', label: 'Runs a Vertex command' }] },
        { key: 'url', label: 'Address', type: 'url', default: '', placeholder: 'https://example.com', showIf: { key: 'kind', is: ['url'] } },
        { key: 'urls', label: 'Addresses, one per line (up to 12)', type: 'textarea', default: '', max: 4000, showIf: { key: 'kind', is: ['tabs'] } },
        { key: 'command', label: 'Command', type: 'select', default: 'tab.new', options: COMMAND_OPTIONS, showIf: { key: 'kind', is: ['command'] } },
        { key: 'accent', label: 'Color', type: 'accent', default: 'inherit' }
      ]
    },
    { key: 'look', label: 'Look', type: 'select', default: 'filled', options: [{ value: 'filled', label: 'Filled' }, { value: 'soft', label: 'Soft' }, { value: 'outline', label: 'Outline' }, { value: 'text', label: 'Plain links' }] },
    { key: 'layout', label: 'Arrange', type: 'select', default: 'row', options: [{ value: 'row', label: 'In a row (wraps)' }, { value: 'column', label: 'In a column' }, { value: 'fill', label: 'Fill the widget' }] },
    { key: 'newTab', label: 'Open sites in a new tab', type: 'toggle', default: false }
  ],
  permissions: [],
  refresh: 0,
  multi: true,
  defaultStyle: { surface: 'ghost', padding: 4 }
}

export const divider: WidgetDef = {
  type: 'divider',
  name: 'Divider',
  description: 'A line or a row of dots to separate parts of the board.',
  category: 'blocks',
  icon: 'minus',
  size: { default: { w: 12, h: 1 }, min: { w: 1, h: 1 }, max: { w: 12, h: 12 } },
  settings: [
    { key: 'direction', label: 'Direction', type: 'select', default: 'auto', options: [{ value: 'auto', label: 'Follow the shape' }, { value: 'h', label: 'Across' }, { value: 'v', label: 'Down' }] },
    { key: 'line', label: 'Line', type: 'select', default: 'solid', options: [{ value: 'solid', label: 'Solid' }, { value: 'dashed', label: 'Dashed' }, { value: 'dotted', label: 'Dotted' }, { value: 'dots', label: 'Big dots' }, { value: 'fade', label: 'Fading' }] },
    { key: 'thickness', label: 'Thickness', type: 'slider', default: 2, min: 1, max: 12, step: 1, unit: 'px' },
    { key: 'color', label: 'Color', type: 'select', default: 'accent', options: [{ value: 'accent', label: 'Widget accent' }, { value: 'border', label: 'Subtle' }, { value: 'text', label: 'Text color' }] },
    { key: 'label', label: 'Label in the middle', type: 'text', default: '', max: 40 }
  ],
  permissions: [],
  refresh: 0,
  multi: true,
  defaultStyle: { surface: 'ghost', padding: 0 }
}

export const spacer: WidgetDef = {
  type: 'spacer',
  name: 'Spacer',
  description: 'Empty space that keeps other widgets apart. Only visible while editing.',
  category: 'blocks',
  icon: 'space',
  size: { default: { w: 2, h: 1 }, min: { w: 1, h: 1 }, max: { w: 12, h: 12 } },
  settings: [],
  permissions: [],
  refresh: 0,
  multi: true,
  defaultStyle: { surface: 'ghost', padding: 0, elevation: 0 }
}

export const shape: WidgetDef = {
  type: 'shape',
  name: 'Shapes',
  description: 'Geometric shapes in your accents, or the Vertex logo.',
  category: 'blocks',
  icon: 'shapes',
  size: { default: { w: 2, h: 2 }, min: { w: 1, h: 1 }, max: { w: 12, h: 12 } },
  settings: [
    {
      key: 'shape',
      label: 'Shape',
      type: 'select',
      default: 'circle',
      options: [
        { value: 'circle', label: 'Circle' },
        { value: 'ring', label: 'Ring' },
        { value: 'square', label: 'Square' },
        { value: 'triangle', label: 'Triangle' },
        { value: 'diamond', label: 'Diamond' },
        { value: 'hexagon', label: 'Hexagon' },
        { value: 'star', label: 'Star' },
        { value: 'blob', label: 'Blob' },
        { value: 'pill', label: 'Pill (fills the widget)' },
        { value: 'logo', label: 'Vertex logo' }
      ]
    },
    { key: 'fill', label: 'Color', type: 'accent', default: 1 },
    { key: 'second', label: 'Second color (gradient)', type: 'select', default: 'none', options: [{ value: 'none', label: 'None' }, { value: '1', label: 'Accent 1' }, { value: '2', label: 'Accent 2' }, { value: '3', label: 'Accent 3' }] },
    { key: 'outline', label: 'Outline only', type: 'toggle', default: false },
    { key: 'rotate', label: 'Rotation', type: 'slider', default: 0, min: 0, max: 359, step: 1, unit: '°' },
    { key: 'spin', label: 'Turn slowly', type: 'toggle', default: false, help: 'Off when Windows asks for less motion.' },
    { key: 'seed', label: 'Blob shape', type: 'slider', default: 3, min: 1, max: 40, step: 1, showIf: { key: 'shape', is: ['blob'] } }
  ],
  permissions: [],
  refresh: 0,
  multi: true,
  defaultStyle: { surface: 'ghost', padding: 4, elevation: 0 }
}

export const group: WidgetDef = {
  type: 'group',
  name: 'Group',
  description: 'Several widgets on one shared card. Select widgets while editing and choose Group, or add one and put widgets in from its settings.',
  category: 'blocks',
  icon: 'group',
  size: { default: { w: 6, h: 3 }, min: { w: 2, h: 1 }, max: { w: 12, h: 16 } },
  settings: [
    { key: 'direction', label: 'Arrange', type: 'select', default: 'auto', options: [{ value: 'auto', label: 'Fit the shape' }, { value: 'row', label: 'Side by side' }, { value: 'column', label: 'Top to bottom' }, { value: 'grid', label: 'In a grid' }] },
    { key: 'gap', label: 'Space between', type: 'slider', default: 8, min: 0, max: 32, step: 2, unit: 'px' },
    { key: 'lines', label: 'Lines between widgets', type: 'toggle', default: true }
  ],
  permissions: [],
  refresh: 0,
  multi: true
}

export const stack: WidgetDef = {
  type: 'stack',
  name: 'Stack',
  description: 'Several widgets in one spot: switch with tabs, dots or a swipe.',
  category: 'blocks',
  icon: 'stack',
  size: { default: { w: 4, h: 4 }, min: { w: 2, h: 2 }, max: { w: 12, h: 16 } },
  settings: [
    { key: 'switcher', label: 'Switch with', type: 'select', default: 'tabs', options: [{ value: 'tabs', label: 'Tabs' }, { value: 'dots', label: 'Dots' }] },
    { key: 'rotate', label: 'Go to the next one by itself', type: 'select', default: '0', options: [{ value: '0', label: 'Never' }, { value: '15', label: 'Every 15 seconds' }, { value: '60', label: 'Every minute' }, { value: '300', label: 'Every 5 minutes' }] },
    { key: 'remember', label: 'Open where I left off', type: 'toggle', default: true }
  ],
  permissions: [],
  refresh: 0,
  multi: true
}

export const BLOCK_WIDGETS: WidgetDef[] = [text, image, links, divider, spacer, shape, group, stack]
