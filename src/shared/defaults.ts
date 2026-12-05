import type {
  AccentRole,
  BackgroundSettings,
  ColorTokens,
  Palette,
  Settings,
  Theme,
  WidgetLayout
} from './types'
import { BIBLE_DEFAULTS } from './bible/settings'
import { GLASS_DEFAULTS } from './glass'

export const SETTINGS_VERSION = 4

export const ACCENT_SWATCHES = [
  '#051436',
  '#C77398',
  '#6C8EBF',
  '#4F9A94',
  '#9A86C2',
  '#D9826B',
  '#B8923F',
  '#6B7A8F',
  '#8A4F7D',
  '#36454F',
  '#333333',
  '#2F4A3A'
]

const roles = (r: Partial<Record<AccentRole, 1 | 2 | 3>> = {}): Record<AccentRole, 1 | 2 | 3> => ({
  primaryButtons: 1,
  activeTab: 1,
  progress: 2,
  focus: 2,
  controls: 1,
  links: 2,
  badges: 3,
  commandPalette: 2,
  siteIcons: 1,
  widgetPrimary: 1,
  widgetData: 2,
  widgetHighlight: 3,
  aiPanel: 2,
  ...r
})

export const BUILTIN_PALETTES: Palette[] = [
  {
    id: 'vertex',
    name: 'Vertex',
    builtIn: true,
    accents: ['#051436', '#6C8EBF', '#D9826B'],
    mode: 'three',
    roles: roles(),
    bgMix: [0.5, 0.3, 0.2]
  },
  {
    id: 'orchard',
    name: 'Orchard',
    builtIn: true,
    accents: ['#2F4A3A', '#4F9A94', '#B8923F'],
    mode: 'three',
    roles: roles({ progress: 2, badges: 3, widgetPrimary: 1 }),
    bgMix: [0.4, 0.4, 0.2]
  },
  {
    id: 'dusk',
    name: 'Dusk',
    builtIn: true,
    accents: ['#8A4F7D', '#9A86C2', '#C77398'],
    mode: 'three',
    roles: roles({ links: 1, focus: 2 }),
    bgMix: [0.3, 0.4, 0.3]
  },
  {
    id: 'slate',
    name: 'Slate',
    builtIn: true,
    accents: ['#36454F', '#6B7A8F', '#B8923F'],
    mode: 'three',
    roles: roles({ progress: 3, badges: 3 }),
    bgMix: [0.45, 0.45, 0.1]
  }
]

const t = (background: string, surface: string, text: string, textSecondary: string, border: string): ColorTokens => ({
  background,
  surface,
  text,
  textSecondary,
  border
})

export const BUILTIN_THEMES: Theme[] = [
  {
    id: 'paper',
    name: 'Paper',
    builtIn: true,
    light: t('#FCFBF4', '#FFFFFF', '#000000', '#5F5E58', '#E7E4D8'),
    dark: t('#121210', '#1C1C19', '#EDEBE3', '#A3A097', '#2C2B27'),
    paletteId: 'vertex'
  },
  {
    id: 'ink',
    name: 'Ink',
    builtIn: true,
    light: t('#F4F3EC', '#FBFAF5', '#0A0A0A', '#55544E', '#DEDBCF'),
    dark: t('#0A0A09', '#151513', '#F2F0E8', '#9C998F', '#262522'),
    paletteId: 'vertex'
  },
  {
    id: 'linen',
    name: 'Linen',
    builtIn: true,
    light: t('#F8F3EA', '#FFFDF8', '#1E1A16', '#6B635A', '#E9E0D2'),
    dark: t('#17140F', '#211D17', '#EFE7DA', '#A89E90', '#332D25'),
    paletteId: 'vertex'
  },
  {
    id: 'graphite',
    name: 'Graphite',
    builtIn: true,
    light: t('#F3F4F5', '#FFFFFF', '#111315', '#5B6168', '#E1E4E7'),
    dark: t('#111315', '#1A1D20', '#E8EAED', '#9AA0A6', '#2A2E33'),
    paletteId: 'slate'
  },
  {
    id: 'grove',
    name: 'Grove',
    builtIn: true,
    light: t('#F4F6F0', '#FCFDF9', '#121A14', '#56615A', '#DDE3D6'),
    dark: t('#0F1411', '#171E19', '#E6ECE4', '#98A39A', '#26302A'),
    paletteId: 'orchard'
  },
  {
    id: 'dusk',
    name: 'Dusk',
    builtIn: true,
    light: t('#F6F3F7', '#FFFDFF', '#18141C', '#625A6A', '#E5DEEA'),
    dark: t('#141117', '#1D1921', '#ECE6F0', '#A398AB', '#2E2834'),
    paletteId: 'dusk'
  }
]

export const DEFAULT_BACKGROUND: BackgroundSettings = {
  kind: 'generated',
  style: 'vertices',
  seed: 1729,
  colorMode: 'accents',
  density: 0.5,
  sizeMin: 20,
  sizeMax: 60,
  rotation: 30,
  intensityMin: 0.12,
  intensityMax: 0.45,
  blur: 0,
  spacing: 0.5,
  connectDistance: 140,
  lineWidth: 1,
  animate: true,
  daily: false,
  imageFilter: 'tint',
  imageFilterStrength: 0.5,
  gradientStops: 3,
  solidColor: 'theme'
}

export const DEFAULT_WIDGETS: WidgetLayout[] = [
  { id: 'logo', enabled: true, x: 5, y: 0, w: 2, h: 1 },
  { id: 'greeting', enabled: false, x: 3, y: 1, w: 6, h: 1 },
  { id: 'clock', enabled: true, x: 3, y: 1, w: 6, h: 3 },
  { id: 'search', enabled: true, x: 2, y: 4, w: 8, h: 1 },
  { id: 'pinned', enabled: true, x: 2, y: 5, w: 8, h: 3 },
  { id: 'notes', enabled: false, x: 0, y: 5, w: 2, h: 3 },
  { id: 'recent', enabled: false, x: 10, y: 5, w: 2, h: 3 }
]

export interface ActionDef {
  id: string
  label: string
  shortcut: string
  category: 'Tabs' | 'Windows' | 'Navigation' | 'Page' | 'Browser' | 'View'
}

export const ACTIONS: ActionDef[] = [
  { id: 'tab.new', label: 'New tab', shortcut: 'Ctrl+T', category: 'Tabs' },
  { id: 'tab.close', label: 'Close tab', shortcut: 'Ctrl+W', category: 'Tabs' },
  { id: 'tab.reopen', label: 'Reopen closed tab', shortcut: 'Ctrl+Shift+T', category: 'Tabs' },
  { id: 'tab.next', label: 'Next tab', shortcut: 'Ctrl+Tab', category: 'Tabs' },
  { id: 'tab.prev', label: 'Previous tab', shortcut: 'Ctrl+Shift+Tab', category: 'Tabs' },
  { id: 'tab.duplicate', label: 'Duplicate tab', shortcut: 'Alt+Shift+D', category: 'Tabs' },
  { id: 'tab.pin', label: 'Pin / unpin tab', shortcut: 'Alt+Shift+P', category: 'Tabs' },
  { id: 'tab.mute', label: 'Mute / unmute tab', shortcut: 'Alt+Shift+M', category: 'Tabs' },
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({
    id: `tab.goto${n}`,
    label: `Go to tab ${n}`,
    shortcut: `Ctrl+${n}`,
    category: 'Tabs' as const
  })),
  { id: 'tab.last', label: 'Go to last tab', shortcut: 'Ctrl+9', category: 'Tabs' },
  { id: 'window.new', label: 'New window', shortcut: 'Ctrl+N', category: 'Windows' },
  { id: 'window.private', label: 'New private window', shortcut: 'Ctrl+Shift+N', category: 'Windows' },
  { id: 'window.close', label: 'Close window', shortcut: 'Ctrl+Shift+W', category: 'Windows' },
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({
    id: `workspace.goto${n}`,
    label: `Switch to workspace ${n}`,
    shortcut: `Ctrl+Alt+${n}`,
    category: 'Windows' as const
  })),
  { id: 'nav.back', label: 'Back', shortcut: 'Alt+Left', category: 'Navigation' },
  { id: 'nav.forward', label: 'Forward', shortcut: 'Alt+Right', category: 'Navigation' },
  { id: 'nav.reload', label: 'Reload', shortcut: 'Ctrl+R', category: 'Navigation' },
  { id: 'nav.reload2', label: 'Reload (F5)', shortcut: 'F5', category: 'Navigation' },
  { id: 'nav.hardReload', label: 'Hard reload', shortcut: 'Ctrl+Shift+R', category: 'Navigation' },
  { id: 'nav.home', label: 'Home', shortcut: 'Alt+Home', category: 'Navigation' },
  { id: 'nav.focusAddress', label: 'Focus address bar', shortcut: 'Ctrl+L', category: 'Navigation' },
  { id: 'nav.focusAddress2', label: 'Focus address bar (F6)', shortcut: 'F6', category: 'Navigation' },
  { id: 'palette.open', label: 'Command palette', shortcut: 'Ctrl+K', category: 'Browser' },
  { id: 'page.find', label: 'Find in page', shortcut: 'Ctrl+F', category: 'Page' },
  { id: 'page.zoomIn', label: 'Zoom in', shortcut: 'Ctrl+=', category: 'Page' },
  { id: 'page.zoomIn2', label: 'Zoom in (+)', shortcut: 'Ctrl+Shift+=', category: 'Page' },
  { id: 'page.zoomOut', label: 'Zoom out', shortcut: 'Ctrl+-', category: 'Page' },
  { id: 'page.zoomReset', label: 'Reset zoom', shortcut: 'Ctrl+0', category: 'Page' },
  { id: 'page.print', label: 'Print', shortcut: 'Ctrl+P', category: 'Page' },
  { id: 'page.devtools', label: 'Developer tools', shortcut: 'F12', category: 'Page' },
  { id: 'page.devtools2', label: 'Developer tools (Ctrl+Shift+I)', shortcut: 'Ctrl+Shift+I', category: 'Page' },
  { id: 'page.bookmark', label: 'Bookmark this page', shortcut: 'Ctrl+D', category: 'Page' },
  { id: 'page.readLater', label: 'Save to reading list', shortcut: '', category: 'Page' },
  { id: 'page.pip', label: 'Picture-in-picture', shortcut: 'Alt+Shift+V', category: 'Page' },
  { id: 'page.reader', label: 'Reader mode', shortcut: 'F9', category: 'Page' },
  { id: 'page.darkMode', label: 'Dark mode for this site', shortcut: 'Ctrl+Alt+D', category: 'Page' },
  { id: 'page.passwords', label: 'Passwords for this site', shortcut: 'Ctrl+Alt+K', category: 'Page' },
  { id: 'tab.search', label: 'Search tabs', shortcut: 'Ctrl+Shift+E', category: 'Tabs' },
  { id: 'view.board', label: 'Board on top of the page', shortcut: 'Ctrl+Shift+Y', category: 'View' },
  { id: 'board.edit', label: 'Customize board', shortcut: '', category: 'Browser' },
  { id: 'board.gallery', label: 'Add a widget…', shortcut: '', category: 'Browser' },
  { id: 'ai.panel', label: 'AI panel', shortcut: 'Ctrl+Shift+A', category: 'View' },
  { id: 'view.bookmarksBar', label: 'Toggle bookmarks bar', shortcut: 'Ctrl+Shift+B', category: 'View' },
  { id: 'view.fullscreen', label: 'Full screen', shortcut: 'F11', category: 'View' },
  { id: 'view.zen', label: 'Zen mode', shortcut: 'Ctrl+Alt+Z', category: 'View' },
  { id: 'view.split', label: 'Split view', shortcut: 'Ctrl+\\', category: 'View' },
  { id: 'view.sidebar', label: 'Toggle vertical tabs', shortcut: 'Ctrl+Shift+S', category: 'View' },
  { id: 'open.history', label: 'History', shortcut: 'Ctrl+H', category: 'Browser' },
  { id: 'open.downloads', label: 'Downloads', shortcut: 'Ctrl+J', category: 'Browser' },
  { id: 'open.bookmarks', label: 'Bookmarks manager', shortcut: 'Ctrl+Shift+O', category: 'Browser' },
  { id: 'open.settings', label: 'Settings', shortcut: 'Ctrl+,', category: 'Browser' },
  { id: 'open.passwords', label: 'Saved passwords', shortcut: '', category: 'Browser' },
  { id: 'open.ai', label: 'AI settings', shortcut: '', category: 'Browser' },
  { id: 'open.about', label: 'About Vertex', shortcut: '', category: 'Browser' }
]

/** Keys that can be held to peek at the background (KeyboardEvent.code values). */
export const PEEK_KEYS = [
  { value: 'Backquote', label: 'The key above Tab ( ` )' },
  { value: 'Backslash', label: 'Backslash ( \\ )' },
  { value: 'KeyH', label: 'H' },
  { value: 'ControlRight', label: 'Right Ctrl' },
  { value: '', label: 'Off' }
]

export const DEFAULT_SHORTCUTS: Record<string, string> = Object.fromEntries(ACTIONS.map((a) => [a.id, a.shortcut]))

export const SEARCH_ENGINES: Record<string, { name: string; url: string; suggest?: string }> = {
  google: {
    name: 'Google',
    url: 'https://www.google.com/search?q=%s',
    suggest: 'https://suggestqueries.google.com/complete/search?client=firefox&q=%s'
  },
  duckduckgo: { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=%s', suggest: 'https://duckduckgo.com/ac/?type=list&q=%s' },
  bing: { name: 'Bing', url: 'https://www.bing.com/search?q=%s', suggest: 'https://api.bing.com/osjson.aspx?query=%s' },
  brave: { name: 'Brave', url: 'https://search.brave.com/search?q=%s', suggest: 'https://search.brave.com/api/suggest?q=%s' }
}

/**
 * Gemini models offered in Settings → AI (from Google's model list, Oct 2026). Any other model id can
 * be typed in too, so a newer model doesn't need a Vertex update.
 */
export const AI_MODELS: { id: string; label: string }[] = [
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash (recommended)' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (fastest, cheapest)' },
  { id: 'gemini-4-argon', label: 'Gemini 4 Argon (most capable, slower)' }
]
export const DEFAULT_AI_MODEL = 'gemini-3.8-flash'

/**
 * Pages never sent to AI unless you remove them. A pattern without "/" matches the host (a plain
 * domain also covers its subdomains); with "/" it matches host + path. `*` matches anything.
 */
export const DEFAULT_NEVER_SEND = [
  // Email and accounts
  'mail.google.com',
  'accounts.google.com',
  'outlook.live.com',
  'outlook.office.com',
  'outlook.office365.com',
  'login.live.com',
  'login.microsoftonline.com',
  'mail.yahoo.com',
  'login.yahoo.com',
  'mail.proton.me',
  'account.proton.me',
  'mail.aol.com',
  'icloud.com',
  'appleid.apple.com',
  // Banking and payments
  '*bank*',
  'chase.com',
  'wellsfargo.com',
  'citi.com',
  'capitalone.com',
  'americanexpress.com',
  'discover.com',
  'schwab.com',
  'fidelity.com',
  'vanguard.com',
  'paypal.com',
  'venmo.com',
  'wise.com',
  'revolut.com',
  // Sign-in pages anywhere
  '*/login*',
  '*/signin*',
  '*/sign-in*',
  '*/logon*',
  '*/auth/*',
  '*/oauth*'
]

export function defaultSettings(): Settings {
  return {
    version: SETTINGS_VERSION,
    appearance: {
      mode: 'auto',
      darkFrom: '20:00',
      lightFrom: '07:00',
      themeId: 'paper',
      uiScale: 1,
      fontWeight: 400,
      font: 'system',
      reduceMotion: 'system',
      titleBarButtons: 'native',
      customCss: ''
    },
    accents: { activePaletteId: 'vertex', adjustDarkContrast: true },
    palettes: [],
    themes: [],
    background: { ...DEFAULT_BACKGROUND },
    backgroundFavorites: [],
    layout: {
      tabPosition: 'top',
      addressBar: 'top',
      density: 'comfortable',
      radius: 8,
      elevation: 1,
      toolbar: ['back', 'forward', 'reload', 'address', 'adblock', 'downloads', 'split', 'ai', 'menu'],
      bookmarksBar: false,
      sidebarWidth: 240
    },
    workspaces: [
      {
        id: 'default',
        name: 'Personal',
        isolated: false,
        pinned: [
          { id: 'p1', title: 'Wikipedia', url: 'https://www.wikipedia.org' },
          { id: 'p2', title: 'GitHub', url: 'https://github.com' },
          { id: 'p3', title: 'YouTube', url: 'https://www.youtube.com' },
          { id: 'p4', title: 'DuckDuckGo', url: 'https://duckduckgo.com' }
        ]
      }
    ],
    activeWorkspaceId: 'default',
    newTab: {
      widgets: DEFAULT_WIDGETS.map((w) => ({ ...w })),
      clean: false,
      clockStyle: 'minimal',
      hour24: false,
      greeting: 'Hello',
      greetingByTime: true,
      notes: '',
      peekKey: 'Backquote',
      notify: { timers: true, pomodoro: true, deadlines: true },
      glass: { ...GLASS_DEFAULTS }
    },
    bible: { ...BIBLE_DEFAULTS },
    search: { engine: 'google', customUrl: '', suggestions: true },
    privacy: {
      adblock: true,
      doNotTrack: false,
      globalPrivacyControl: true,
      blockThirdPartyCookies: false,
      sessionRestore: 'last',
      tabSleepMinutes: 30,
      askWhereToSave: false,
      approveDownloads: false,
      safeBrowsing: true,
      passwords: true,
      siteTime: true
    },
    reader: { font: 'serif', size: 18, width: 'medium' },
    ai: {
      enabled: true,
      model: DEFAULT_AI_MODEL,
      defaultMode: 'text',
      speed: 'quick',
      allowPrivate: false,
      neverSend: [...DEFAULT_NEVER_SEND],
      panelOpen: false,
      panelWidth: 380
    },
    extensions: { enabled: true },
    widgetGlobals: { name: '', location: { label: '', lat: 0, lon: 0, timezone: '' }, units: 'metric', hour24: false, weekStart: 'monday' },
    shortcuts: { ...DEFAULT_SHORTCUTS },
    sites: {},
    icons: { themed: false },
    advanced: { spellcheckLanguages: ['en-US'], hoverPreviews: true, checkUpdates: true, homePage: 'vertex://newtab' }
  }
}
