// Core data types shared by main, preloads and renderers.

export type AccentIndex = 1 | 2 | 3

export const ACCENT_ROLES = [
  'primaryButtons',
  'activeTab',
  'progress',
  'focus',
  'controls',
  'links',
  'badges',
  'commandPalette',
  'siteIcons',
  'widgetPrimary',
  'widgetData',
  'widgetHighlight',
  'aiPanel'
] as const
export type AccentRole = (typeof ACCENT_ROLES)[number]

export const ROLE_LABELS: Record<AccentRole, string> = {
  primaryButtons: 'Primary buttons',
  activeTab: 'Active tab indicator',
  progress: 'Loading / progress bar',
  focus: 'Focus rings and text selection',
  controls: 'Toggles, sliders and checkboxes',
  links: 'Links and highlights',
  badges: 'Badges and counters',
  commandPalette: 'Command palette highlight',
  siteIcons: 'Themed site icons',
  widgetPrimary: 'Widget primary (clocks, icons, main text)',
  widgetData: 'Widget data and charts',
  widgetHighlight: 'Widget highlights (today, now, urgent)',
  aiPanel: 'AI panel'
}

export interface Palette {
  id: string
  name: string
  builtIn?: boolean
  accents: [string, string, string]
  mode: 'single' | 'three'
  roles: Record<AccentRole, AccentIndex>
  /** Weight of each accent in geometric background shapes (0..1 each). */
  bgMix: [number, number, number]
}

export interface ColorTokens {
  background: string
  surface: string
  text: string
  textSecondary: string
  border: string
}

export type ShapeStyle =
  | 'vertices'
  | 'circles'
  | 'triangles'
  | 'hexagons'
  | 'squares'
  | 'lines'
  | 'arcs'
  | 'blobs'
  | 'dots'
  | 'topo'
  | 'mixed'

export interface BackgroundSettings {
  kind: 'generated' | 'image' | 'gradient' | 'solid'
  style: ShapeStyle
  seed: number
  colorMode: 'accents' | 'white'
  density: number // 0..1
  sizeMin: number // px
  sizeMax: number // px
  rotation: number // 0..180 degrees of random rotation
  intensityMin: number // 0.05..1
  intensityMax: number
  blur: number // px
  spacing: number // 0..1
  connectDistance: number // px (vertices)
  lineWidth: number // px (vertices / lines)
  animate: boolean
  daily: boolean
  imagePath?: string // file name inside userData/backgrounds
  imageFilter: 'none' | 'tint' | 'duotone'
  imageFilterStrength: number
  /** How many accent colors drift in the gradient. */
  gradientStops: 2 | 3
  /** 'theme', 'accent1' to 'accent3', or a hex color. */
  solidColor: string
}

export interface Theme {
  id: string
  name: string
  builtIn?: boolean
  light: ColorTokens
  dark: ColorTokens
  paletteId?: string
  background?: Partial<BackgroundSettings>
  /** Optional new tab board that comes with the theme (added to your boards on request). */
  board?: import('./widgets/model').Board
  /** Optional widget style defaults used while the theme is active (over your own defaults). */
  widgetStyle?: import('./widgets/model').WidgetStyle
}

export type WidgetId = 'search' | 'pinned' | 'clock' | 'notes' | 'recent' | 'greeting' | 'logo'

export interface WidgetLayout {
  id: WidgetId
  enabled: boolean
  x: number // grid columns (0..11)
  y: number // grid rows
  w: number
  h: number
}

export interface PinnedSite {
  id: string
  title: string
  url: string
}

export interface Workspace {
  id: string
  name: string
  paletteId?: string // overrides active palette
  background?: Partial<BackgroundSettings>
  pinned: PinnedSite[]
  isolated: boolean
}

export interface SiteSettings {
  zoom?: number
  forceDark?: boolean
  css?: string
  blocked?: boolean
  adblock?: boolean
  originalIcon?: boolean
  permissions?: Partial<Record<PermissionKind, 'allow' | 'deny' | 'ask'>>
  /** App links this site may open without asking (schemes like roblox-player, zoommtg). */
  apps?: string[]
}

export type ThreatKind = 'phishing' | 'malware'

export type PermissionKind = 'media' | 'geolocation' | 'notifications' | 'clipboard-read' | 'display-capture'

export type SearchEngineId = 'google' | 'duckduckgo' | 'bing' | 'brave' | 'custom'

export type ToolbarButton =
  | 'back'
  | 'forward'
  | 'reload'
  | 'home'
  | 'address'
  | 'bookmark'
  | 'downloads'
  | 'adblock'
  | 'split'
  | 'workspaces'
  | 'zen'
  | 'settings'
  | 'menu'
  | 'ai'

/** What the AI panel sends with a message: the page's text, a screenshot of it, or both. */
export type AiMode = 'text' | 'visual' | 'both'

export interface Settings {
  version: number
  appearance: {
    mode: 'light' | 'dark' | 'auto' | 'scheduled'
    darkFrom: string // "HH:MM"
    lightFrom: string
    themeId: string
    uiScale: number // 0.8..1.5
    fontWeight: 300 | 400 | 500
    /** The interface typeface: the system's (Segoe UI on Windows) or IBM Plex Mono. Clocks and code stay Plex Mono. */
    font: 'system' | 'plex'
    reduceMotion: 'system' | 'on' | 'off'
    titleBarButtons: 'native' | 'custom'
    customCss: string
  }
  accents: {
    activePaletteId: string
    adjustDarkContrast: boolean
  }
  palettes: Palette[] // custom palettes (built-ins come from defaults)
  themes: Theme[] // custom themes
  background: BackgroundSettings
  backgroundFavorites: { id: string; name: string; settings: BackgroundSettings }[]
  layout: {
    tabPosition: 'top' | 'left' | 'right' | 'hidden'
    addressBar: 'top' | 'bottom' | 'merged'
    density: 'compact' | 'comfortable' | 'spacious'
    radius: number
    elevation: number // 0..4
    toolbar: ToolbarButton[]
    bookmarksBar: boolean
    sidebarWidth: number
  }
  workspaces: Workspace[]
  activeWorkspaceId: string
  newTab: {
    widgets: WidgetLayout[]
    clean: boolean
    clockStyle: 'minimal' | 'stacked' | 'analog'
    hour24: boolean
    greeting: string
    greetingByTime: boolean
    notes: string
    /** Hold this key on the new tab to see only the background (a KeyboardEvent.code; '' = off). */
    peekKey: string
    /** Windows notifications from widgets, by kind. */
    notify: { timers: boolean; pomodoro: boolean; deadlines: boolean }
    /** Liquid Glass: the page's settings. Widgets may override the look (WidgetInstance.glass). */
    glass: import('./glass').GlassSettings
  }
  /** Settings › Bible. */
  bible: import('./bible/settings').BibleSettings
  search: {
    engine: SearchEngineId
    customUrl: string
    suggestions: boolean
  }
  privacy: {
    adblock: boolean
    doNotTrack: boolean
    globalPrivacyControl: boolean
    blockThirdPartyCookies: boolean
    sessionRestore: 'off' | 'last' | 'ask'
    tabSleepMinutes: number // 0 = never
    askWhereToSave: boolean
    approveDownloads: boolean // show details and ask before any download starts saving
    safeBrowsing: boolean // block known phishing and malware sites (lists checked locally)
    passwords: boolean // offer to save and fill sign-ins
    /** Record time spent on sites for the Browsing receipt / Usage widgets (only once one is allowed to). */
    siteTime: boolean
  }
  reader: {
    font: 'mono' | 'serif' | 'sans'
    size: number // px, 14..26
    width: 'narrow' | 'medium' | 'wide'
  }
  /** Gemini side panel. The API key is NOT here: it's stored encrypted in its own file (main/ai.ts). */
  ai: {
    enabled: boolean // master switch for every AI feature
    model: string
    defaultMode: AiMode
    /** Quick: the model thinks less before it answers (faster); thorough: its own default. */
    speed: 'quick' | 'thorough'
    allowPrivate: boolean // allow the panel in private windows
    neverSend: string[] // host or host/path patterns, `*` wildcard
    panelOpen: boolean
    panelWidth: number
  }
  extensions: {
    enabled: boolean // master switch; extensions only ever run in the main browser session
  }
  /** Set once, used by every new tab widget (clocks, weather, greetings, calendars). */
  widgetGlobals: {
    name: string
    /** Chosen by city search (Open-Meteo geocoding); label "" means not set. */
    location: { label: string; lat: number; lon: number; timezone: string }
    units: 'metric' | 'imperial'
    hour24: boolean
    weekStart: 'monday' | 'sunday'
  }
  shortcuts: Record<string, string>
  sites: Record<string, SiteSettings>
  icons: { themed: boolean }
  advanced: {
    spellcheckLanguages: string[]
    hoverPreviews: boolean
    checkUpdates: boolean
    homePage: string
  }
}

export type SettingsSection = keyof Omit<Settings, 'version'>

// ---- Runtime state shared with the chrome UI ----

export interface TabState {
  id: number
  title: string
  url: string
  favicon?: string
  loading: boolean
  progress: number // 0..1
  canGoBack: boolean
  canGoForward: boolean
  pinned: boolean
  muted: boolean
  audible: boolean
  sleeping: boolean
  groupId?: string
  blocked: number
  zoom: number
  secure: 'secure' | 'insecure' | 'internal' | 'file'
  error?: string
  crashed?: boolean
  workspaceId: string
  /** Sign-in help for this page: a password field was found, and how many logins are saved for it. */
  login?: { form: boolean; saved: number }
}

/** A saved sign-in, without its password. */
export interface LoginSummary {
  id: string
  origin: string
  username: string
  createdAt: number
  lastUsed?: number
}

/** An article pulled out of a page for reader mode. */
export interface ReaderArticle {
  title: string
  byline?: string
  siteName?: string
  url: string
  html: string // sanitized again in the reader page and shown in a sandboxed frame
  minutes: number
}

export interface TabSearchItem {
  id: number
  title: string
  url: string
  favicon?: string
  active: boolean
  windowLabel: string
  workspace?: string
  audible: boolean
  sleeping: boolean
}

export interface TabGroup {
  id: string
  name: string
  accent: AccentIndex
  collapsed: boolean
}

export interface WindowState {
  windowId: number
  private: boolean
  tabs: TabState[]
  groups: TabGroup[]
  activeTabId: number | null
  split: { leftId: number; rightId: number; ratio: number } | null
  zen: boolean
  maximized: boolean
  fullscreen: boolean
  findOpen: boolean
  /** AI panel: open in this window, allowed here at all, and which side it docks on. */
  ai?: { open: boolean; available: boolean; side: 'left' | 'right' }
}

// ---- AI panel ----

/** A chat message as the panel shows it (the full request history stays in main). */
export interface AiMessage {
  id: string
  role: 'user' | 'model'
  text: string
  /** What was sent with a user message. */
  sent?: { mode: AiMode; words?: number; truncated?: boolean; thumb?: string; title?: string; url?: string }
  streaming?: boolean
  stopped?: boolean
  error?: AiError
  /** How long it took: to the first words and to the end, ms. */
  timing?: { first: number; total: number }
}

export type AiErrorCode = 'nokey' | 'badkey' | 'ratelimit' | 'network' | 'blocked' | 'model' | 'toolarge' | 'slow' | 'other'
export interface AiError {
  code: AiErrorCode
  message: string
}

/** Everything the panel needs to draw itself for the active tab. */
export interface AiContext {
  enabled: boolean
  /** Why the panel can't be used in this window at all (AI off, private window), if so. */
  unavailable?: string
  hasKey: boolean
  /** Saved keys (names only), to switch between in the panel. */
  keys: { id: string; name: string }[]
  activeKey: string | null
  model: string
  defaultMode: AiMode
  tabId: number | null
  title: string
  url: string
  /** Why this page can't be captured (internal page, blank tab, PDF, error), if so. */
  noCapture?: string
  /** The never-send pattern this page matches, if any. */
  blockedBy?: string
  /** True when the match is just this site's own entry (so the panel's toggle can remove it). */
  blockedByHost?: boolean
  host: string
  messages: AiMessage[]
  busy: boolean
}

/** A capture of the active page, made locally and shown in the attachment chips before anything is sent. */
export interface AiCapture {
  tabId: number
  url: string
  title: string
  text?: { content: string; words: number; truncated: boolean }
  /** JPEG, base64 without the data: prefix. */
  image?: { data: string; width: number; height: number }
  /** Parts that couldn't be captured, with a friendly reason. */
  textError?: string
  imageError?: string
}

export type AiEvent =
  | { type: 'context'; ctx: AiContext }
  | { type: 'delta'; tabId: number; id: string; text: string }
  | { type: 'done'; tabId: number; id: string; stopped?: boolean; timing?: { first: number; total: number } }
  | { type: 'error'; tabId: number; id: string; error: AiError }
  | { type: 'focus' }
  /** A question from the new tab's Ask widget: fill the box, don't send. */
  | { type: 'ask'; text: string }

export interface HistoryEntry {
  id: number
  url: string
  title: string
  visitedAt: number
}

export interface BookmarkNode {
  id: string
  type: 'folder' | 'bookmark'
  title: string
  url?: string
  children?: BookmarkNode[]
  createdAt: number
}

export interface DownloadItemState {
  id: string
  filename: string
  path: string
  url: string
  totalBytes: number
  receivedBytes: number
  state: 'progressing' | 'paused' | 'completed' | 'cancelled' | 'interrupted'
  startedAt: number
}

export interface Suggestion {
  kind: 'history' | 'bookmark' | 'tab' | 'search' | 'url'
  title: string
  url: string
  tabId?: number
}

export interface ClosedTab {
  url: string
  title: string
  closedAt: number
  favicon?: string
}

/** An installed extension as Settings and the toolbar menu show it. */
export interface ExtensionInfo {
  id: string
  name: string
  version: string
  description: string
  enabled: boolean
  loaded: boolean
  /** What it can access, in plain words. */
  access: string[]
  /** New access an update (or a stray copy) asks for; it stays off until approved. */
  pending?: string[]
  hasOptions: boolean
  /** Its keyboard shortcuts (chrome.commands): your key or its suggested one, and any clash. */
  commands?: { name: string; description: string; shortcut: string; conflict?: string }[]
}
