// Catalog entries for the Tools widgets (stage 7). They all work offline: no tool reaches the network.
// System monitor and Media controls read from main through wsys; the Tuner asks for the microphone
// through Vertex's own widget permission prompt first.
import type { WidgetDef } from './catalog'

export const calculator: WidgetDef = {
  type: 'calculator',
  name: 'Calculator',
  description: 'Type or click. Keeps a history; switch on scientific for powers, roots and trigonometry.',
  category: 'tools',
  icon: 'grid',
  size: { default: { w: 3, h: 5 }, min: { w: 2, h: 2 }, max: { w: 8, h: 13 } },
  settings: [
    { key: 'scientific', label: 'Scientific keys', type: 'toggle', default: false },
    { key: 'angle', label: 'Angles in', type: 'select', default: 'deg', options: [{ value: 'deg', label: 'Degrees' }, { value: 'rad', label: 'Radians' }], showIf: { key: 'scientific', is: [true] } }
  ],
  permissions: [],
  refresh: 0,
  multi: true
}

export const units: WidgetDef = {
  type: 'units',
  name: 'Unit converter',
  description: 'Length, weight, temperature, volume, area, speed, time, data, energy and pressure.',
  category: 'tools',
  icon: 'shuffle',
  size: { default: { w: 5, h: 3 }, min: { w: 3, h: 3 }, max: { w: 8, h: 8 } },
  settings: [],
  permissions: [],
  refresh: 0,
  multi: true
}

export const colortool: WidgetDef = {
  type: 'colortool',
  name: 'Color tool',
  description: 'Pick a color, check text contrast, make a palette, and copy your current accents.',
  category: 'tools',
  icon: 'palette',
  size: { default: { w: 5, h: 5 }, min: { w: 3, h: 2 }, max: { w: 8, h: 13 } },
  settings: [{ key: 'format', label: 'Copy as', type: 'select', default: 'hex', options: [{ value: 'hex', label: 'Hex (#3366CC)' }, { value: 'rgb', label: 'rgb()' }, { value: 'hsl', label: 'hsl()' }] }],
  permissions: [],
  refresh: 0,
  multi: true
}

export const generators: WidgetDef = {
  type: 'generators',
  name: 'Generators',
  description: 'Passwords, UUIDs, QR codes, dice, a coin and random numbers. Made on this computer.',
  category: 'tools',
  icon: 'shuffle',
  size: { default: { w: 5, h: 5 }, min: { w: 3, h: 2 }, max: { w: 8, h: 13 } },
  settings: [
    { key: 'length', label: 'Password length', type: 'slider', default: 20, min: 8, max: 64, step: 1 },
    { key: 'symbols', label: 'Symbols in passwords', type: 'toggle', default: true },
    { key: 'words', label: 'Passphrase instead (words)', type: 'toggle', default: false }
  ],
  permissions: [],
  refresh: 0,
  multi: true
}

export const texttools: WidgetDef = {
  type: 'texttools',
  name: 'Text tools',
  description: 'Count words and characters, change case, tidy spaces. The text stays on this computer.',
  category: 'tools',
  icon: 'text',
  size: { default: { w: 5, h: 5 }, min: { w: 3, h: 2 }, max: { w: 13, h: 13 } },
  settings: [{ key: 'keep', label: 'Keep the text between visits', type: 'toggle', default: false }],
  permissions: [],
  refresh: 0,
  multi: true,
  personal: true
}

export const sysmon: WidgetDef = {
  type: 'sysmon',
  name: 'System monitor',
  description: 'CPU, memory, battery, disk and network, with small charts.',
  category: 'tools',
  icon: 'chart',
  size: { default: { w: 5, h: 3 }, min: { w: 2, h: 1 }, max: { w: 13, h: 8 } },
  settings: [
    { key: 'every', label: 'Update every', type: 'select', default: '2', options: [{ value: '1', label: 'Second' }, { value: '2', label: '2 seconds' }, { value: '5', label: '5 seconds' }] },
    { key: 'show', label: 'Show', type: 'select', default: 'all', options: [{ value: 'all', label: 'Everything' }, { value: 'cpu', label: 'CPU and memory' }] }
  ],
  permissions: ['system'],
  refresh: 0,
  multi: true
}

export const metronome: WidgetDef = {
  type: 'metronome',
  name: 'Metronome',
  description: 'Steady clicks scheduled ahead with Web Audio, an accented first beat, and tap tempo.',
  category: 'tools',
  icon: 'timer',
  size: { default: { w: 5, h: 3 }, min: { w: 3, h: 2 }, max: { w: 8, h: 8 } },
  settings: [
    { key: 'bpm', label: 'Tempo', type: 'slider', default: 100, min: 30, max: 260, step: 1, unit: ' bpm' },
    { key: 'beats', label: 'Beats per bar', type: 'slider', default: 4, min: 1, max: 12, step: 1 },
    { key: 'unit', label: 'Beat', type: 'select', default: '4', options: [{ value: '4', label: 'Quarter (x/4)' }, { value: '8', label: 'Eighth (x/8)' }, { value: '2', label: 'Half (x/2)' }] },
    { key: 'accent', label: 'Accent the first beat', type: 'toggle', default: true },
    { key: 'sound', label: 'Sound', type: 'select', default: 'click', options: [{ value: 'click', label: 'Click' }, { value: 'wood', label: 'Woodblock' }, { value: 'beep', label: 'Beep' }] },
    { key: 'volume', label: 'Volume', type: 'slider', default: 70, min: 0, max: 100, step: 5, unit: '%' }
  ],
  permissions: [],
  refresh: 0,
  multi: false
}

export const tuner: WidgetDef = {
  type: 'tuner',
  name: 'Tuner',
  description: 'Listens through your microphone and shows the note and how far off it is. Also plays a reference tone.',
  category: 'tools',
  icon: 'volume',
  size: { default: { w: 5, h: 3 }, min: { w: 3, h: 3 }, max: { w: 8, h: 8 } },
  settings: [
    { key: 'a4', label: 'Reference pitch (A4)', type: 'slider', default: 440, min: 415, max: 466, step: 1, unit: ' Hz' },
    { key: 'names', label: 'Note names', type: 'select', default: 'sharps', options: [{ value: 'sharps', label: 'C♯, D♯…' }, { value: 'flats', label: 'D♭, E♭…' }] }
  ],
  permissions: ['microphone'],
  refresh: 0,
  multi: false
}

export const ambient: WidgetDef = {
  type: 'ambient',
  name: 'Ambient sound',
  description: 'Rain, wind and white, pink or brown noise, made live with Web Audio. Mix them with sliders.',
  category: 'tools',
  icon: 'volume',
  size: { default: { w: 5, h: 3 }, min: { w: 2, h: 2 }, max: { w: 8, h: 8 } },
  settings: [{ key: 'timer', label: 'Fade out after', type: 'select', default: '0', options: [{ value: '0', label: 'Never' }, { value: '15', label: '15 minutes' }, { value: '30', label: '30 minutes' }, { value: '60', label: 'An hour' }] }],
  permissions: [],
  refresh: 0,
  multi: false
}

export const media: WidgetDef = {
  type: 'media',
  name: 'Media controls',
  description: 'What’s playing in your tabs: play, pause, skip back or forward, mute, or jump to the tab.',
  category: 'tools',
  icon: 'play',
  size: { default: { w: 5, h: 2 }, min: { w: 2, h: 1 }, max: { w: 8, h: 8 } },
  settings: [{ key: 'skip', label: 'Skip by', type: 'select', default: '10', options: [{ value: '5', label: '5 seconds' }, { value: '10', label: '10 seconds' }, { value: '30', label: '30 seconds' }] }],
  permissions: ['tabs'],
  refresh: 0,
  multi: false,
  personal: true
}

export const TOOL_WIDGETS: WidgetDef[] = [calculator, units, colortool, generators, texttools, sysmon, metronome, tuner, ambient, media]
