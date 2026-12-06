// The typed IPC contract between main and every trusted surface.
// Each method lists which senders may call it; main rejects everything else.
import type { BibleChapter, BibleInfo, OnlineId, ReadingId } from './bible/types'
import type { BibleCounts, BibleKind } from './bible/userdata'
import type {
  AiCapture,
  AiContext,
  AiError,
  AiEvent,
  AiMode,
  ExtensionInfo,
  BookmarkNode,
  ClosedTab,
  DownloadItemState,
  HistoryEntry,
  LoginSummary,
  ReaderArticle,
  Settings,
  SettingsSection,
  SiteSettings,
  Suggestion,
  TabSearchItem,
  WindowState
} from './types'
import type { Board, BoardsDoc } from './widgets/model'
import type { WidgetPermission } from './widgets/catalog'

export type SenderKind = 'chrome' | 'overlay' | 'aipanel' | 'newtab' | 'settings' | 'history' | 'bookmarks' | 'downloads' | 'about' | 'reader'

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export type OverlayKind =
  | 'menu'
  | 'suggestions'
  | 'palette'
  | 'permission'
  | 'confirm'
  | 'siteinfo'
  | 'preview'
  | 'tabmenu'
  | 'workspaces'
  | 'downloads'
  | 'bookmark'
  | 'restore'
  | 'download'
  | 'threat'
  | 'tabsearch'
  | 'passwords'
  | 'notice'

export interface OverlayRequest {
  kind: OverlayKind
  anchor?: Rect // in window coordinates
  payload?: unknown
  id?: number
}

export interface MenuItem {
  id: string
  label: string
  shortcut?: string
  checked?: boolean
  disabled?: boolean
  danger?: boolean
  separator?: boolean
}

/** A palette command for a new tab. */
export type BoardOp = { op: 'edit' } | { op: 'gallery' } | { op: 'add'; type: string } | { op: 'switch'; id: string }

/** A page saved to the reading list. */
export interface ReadingItem {
  id: string
  url: string
  title: string
  addedAt: number
  readAt?: number
}

export interface PaletteItem {
  id: string
  group: string
  title: string
  subtitle?: string
  icon?: string
  /** What happens when picked; executed in main. */
  run: { type: 'action'; action: string; arg?: string } | { type: 'url'; url: string } | { type: 'tab'; tabId: number } | { type: 'setting'; section: string; key?: string }
}

export interface SystemInfo {
  systemDark: boolean
  reduceMotion: boolean
  /** Windows "Transparency effects" are off. */
  reduceTransparency?: boolean
  onBattery?: boolean
  appVersion: string
  versions: { electron: string; chrome: string; node: string; v8: string }
  platform: string
  userData: string
  isDefaultBrowser: boolean
  /** When this build was made (ms). Its Chromium is at least this old, so it's the reminder to update Electron. */
  builtAt: number
}

export interface ImportSource {
  browser: 'chrome' | 'edge' | 'brave' | 'chromium' | 'firefox'
  profile: string
  label: string
  path: string
}

export interface UpdateStatus {
  state: 'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'none' | 'error' | 'disabled'
  version?: string
  progress?: number
  message?: string
}

/** Result of importing boards (file or share code). */
export interface BoardImportSummary {
  ids: string[]
  names: string[]
  skipped: number
}

export interface NewTabData {
  recentlyClosed: ClosedTab[]
  favicons: Record<string, string>
}

export interface PermissionPrompt {
  host: string
  permission: string
  label: string
}

/** method name -> [args tuple, result] */
export interface Api {
  // settings & system
  'settings.get': [[], Settings]
  'settings.set': [[path: string, value: unknown], void]
  'settings.reset': [[section: SettingsSection | 'all'], void]
  'settings.export': [[], boolean]
  'settings.importPick': [[], { token: string; sections: string[] } | null]
  'settings.importApply': [[token: string], boolean]
  'system.info': [[], SystemInfo]
  'action.run': [[id: string, arg?: string], void]
  'tab.open': [[url: string, opts?: { background?: boolean; window?: 'new' | 'private' }], void]
  'site.set': [[host: string, value: SiteSettings | null], void]
  'file.saveJson': [[name: string, json: string], boolean]
  'file.openJson': [[], string | null]
  'shortcuts.capture': [[on: boolean], void]

  // window chrome
  'window.control': [[op: 'minimize' | 'maximize' | 'close'], void]
  'window.state': [[], WindowState]
  'layout.content': [[rect: Rect, chromeVisible: boolean, titleBarHeight: number, aiRect?: Rect | null], void]
  /** pageWidth: how wide pages would be without the AI panel (new tabs lay out for it). */
  'page.context': [[], { workspaceId: string; private: boolean; pageWidth?: number }]
  'tab.activate': [[id: number], void]
  'tab.close': [[id: number], void]
  'tab.move': [[id: number, toIndex: number], void]
  /** Links (and local pages) dropped on the tab strip from anywhere: new tabs at `index`. */
  'tab.drop': [[urls: string[], paths: string[], index: number], void]
  'tab.toNewWindow': [[id: number], void]
  'tab.navigate': [[id: number, input: string], void]
  'tab.nav': [[id: number, op: 'back' | 'forward' | 'reload' | 'stop' | 'hardReload'], void]
  'tab.set': [[id: number, patch: { pinned?: boolean; muted?: boolean; groupId?: string | null }], void]
  'tab.preview': [[id: number], string | null]
  'group.create': [[tabIds: number[]], string]
  'group.update': [[id: string, patch: { name?: string; accent?: 1 | 2 | 3; collapsed?: boolean }], void]
  'group.remove': [[id: string, closeTabs: boolean], void]
  'split.set': [[patch: { ratio?: number; swap?: boolean; close?: 'left' | 'right' }], void]
  'address.suggest': [[text: string], Suggestion[]]
  'find.run': [[text: string, opts: { forward?: boolean; findNext?: boolean }], void]
  'find.stop': [[], void]
  'icon.set': [[pngDataUrl: string], void]
  'overlay.open': [[req: OverlayRequest], void]

  // overlay
  'overlay.close': [[], void]
  'overlay.ready': [[], void]
  'overlay.shown': [[], void]
  'overlay.cleared': [[], void]
  'overlay.size': [[width: number, height: number], void]
  'overlay.resolve': [[id: number, value: unknown], void]
  'palette.query': [[text: string], PaletteItem[]]
  'palette.run': [[item: PaletteItem], void]
  'menu.pick': [[menu: string, itemId: string, context?: unknown], void]

  // internal pages
  'history.query': [[text: string, before?: number], HistoryEntry[]]
  'history.delete': [[ids: number[]], void]
  'history.clear': [[sinceMs: number], void]
  'bookmarks.tree': [[], BookmarkNode]
  'bookmarks.add': [[parentId: string, node: { title: string; url?: string; type: 'folder' | 'bookmark' }], string]
  'bookmarks.update': [[id: string, patch: { title?: string; url?: string }], void]
  'bookmarks.remove': [[id: string], void]
  'bookmarks.move': [[id: string, parentId: string, index: number], void]
  'bookmarks.isBookmarked': [[url: string], string | null]
  'downloads.list': [[], DownloadItemState[]]
  'downloads.act': [[id: string, op: 'pause' | 'resume' | 'cancel' | 'open' | 'show' | 'remove' | 'clear'], void]
  'newtab.data': [[], NewTabData]
  'background.pickImage': [[], string | null]
  'import.sources': [[], ImportSource[]]
  'import.run': [[source: ImportSource, what: { bookmarks: boolean; history: boolean }], { bookmarks: number; history: number }]
  /** Windows: opens Default Apps. Linux: makes Vertex the default, and says how it went. */
  'defaultBrowser.open': [[], { ok: boolean; message: string } | void]
  'updates.status': [[], UpdateStatus]
  'updates.check': [[], void]
  'updates.install': [[], void]
  'privacy.clear': [[kinds: ('history' | 'cookies' | 'cache' | 'downloads')[], sinceMs: number], void]
  'favicon.get': [[urls: string[]], Record<string, string>]

  // dangerous sites, tab search, reader, passwords
  'threats.status': [[], ThreatStatus]
  'threats.update': [[], boolean]
  'tabs.search': [[], TabSearchItem[]]
  'reader.get': [[id: string], ReaderArticle | null]
  'passwords.list': [[], LoginSummary[]]
  'passwords.remove': [[id: string | 'all'], void]
  'passwords.copy': [[id: string], boolean]
  'passwords.forTab': [[tabId: number], PageLogins]
  'passwords.fill': [[tabId: number, id: string], boolean]
  'passwords.save': [[tabId: number], { ok: boolean; message: string }]
  'passwords.generate': [[tabId: number], { ok: boolean; message: string }]

  // AI panel (all Gemini calls happen in main; the key never leaves main)
  'ai.context': [[], AiContext]
  /** Open the connection to Gemini ahead of a question (focus in the box). */
  'ai.warm': [[], void]
  'ai.capture': [[mode: AiMode], AiCapture | { error: string }]
  'ai.send': [[req: AiSendRequest], { ok: true; id: string } | { ok: false; error: AiError }]
  'ai.stop': [[tabId: number], void]
  'ai.regenerate': [[tabId: number, messageId: string], { ok: true; id: string } | { ok: false; error: AiError }]
  'ai.clear': [[tabId: number], void]
  'ai.site': [[tabId: number, neverSend: boolean], void]
  'ai.panel': [[op: 'close' | 'settings'], void]
  'ai.openLink': [[url: string], void]
  'ai.copy': [[text: string], void]

  // extensions (Chrome Web Store)
  'extensions.list': [[], ExtensionInfo[]]
  'extensions.setEnabled': [[id: string, on: boolean], void]
  'extensions.approve': [[id: string], void]
  'extensions.remove': [[id: string], void]
  'extensions.options': [[id: string], void]
  'extensions.openStore': [[], void]
  'extensions.menu': [[], MenuItem[]]
  'extensions.setShortcut': [[id: string, command: string, shortcut: string], void]

  // new tab widget boards
  'board.doc': [[], { doc: BoardsDoc; rev: number }]
  'board.put': [[board: Board], boolean]
  'wdata.get': [[instanceId: string], unknown]
  'wdata.set': [[instanceId: string, data: unknown], void]
  'wdata.copy': [[fromId: string, toId: string], boolean]
  'board.meta': [[patch: { styleDefaults?: unknown; stylePresets?: unknown; lastBoard?: unknown; openOn?: unknown }], boolean]
  'board.editing': [[on: boolean], void]
  'board.add': [[board: Board], string | null]
  'board.duplicate': [[boardId: string], string | null]
  'board.remove': [[boardId: string], boolean]
  'board.order': [[boardIds: string[]], boolean]
  'board.export': [[boardIds: string[] | null, withData: boolean], boolean]
  'board.import': [[], BoardImportSummary | null]
  'board.importRaw': [[raw: unknown], BoardImportSummary]
  /** The layout a board had before Fibonacci sizes, if it's still kept. */
  'board.oldLayout': [[boardId: string], { grid: Board['grid']; widgets: { id: string; rect: Board['widgets'][number]['rect']; layouts?: Board['widgets'][number]['layouts'] }[] } | null]
  // widget data layer
  wfetch: [[instanceId: string, url: string, opts?: WFetchOptions], WFetchResult]
  'wperm.has': [[instanceId: string, perm: WidgetPermission], boolean]
  'wperm.request': [[instanceId: string, perm: WidgetPermission, anchor?: { x: number; y: number; width: number; height: number }], boolean]
  'wperm.state': [[], WidgetPermState]
  'wperm.set': [[type: string, perm: WidgetPermission, grant: 'allow' | 'deny' | null], void]
  'wperm.reset': [[type: string | null], void]
  'wperm.localHosts': [[hosts: string[]], string[]]
  'wsecret.set': [[instanceId: string, name: string, value: string | null], void]
  'wsecret.names': [[instanceId: string], { names: string[]; encryption: boolean }]
  wsys: [[instanceId: string, op: WsysOp, args?: unknown[]], unknown]
  'geo.search': [[query: string], GeoPlace[]]
  // Bible: texts and settings page; your own data (null / refused in private windows)
  'bible.info': [[], BibleInfo]
  'bible.chapter': [[translation: ReadingId, book: string, chapter: number], BibleChapter]
  'bible.counts': [[], BibleCounts | null]
  'bible.export': [[], boolean]
  'bible.importPick': [[], { token: string; counts: BibleCounts; skipped: number } | null]
  'bible.importApply': [[token: string, how: 'merge' | 'replace'], string]
  'bible.leaving': [[instanceIds: string[]], string]
  'bible.dropWith': [[instanceIds: string[]], void]
  'bible.onlineStatus': [[], { esv: boolean; api: boolean; encryption: boolean; apiCopyright: string }]
  'bible.keySave': [[provider: OnlineId, key: string], { ok: boolean; message: string }]
  'bible.keyRemove': [[provider: OnlineId], void]
  'bible.apiBibles': [[], { id: string; short: string; name: string }[]]
  'bible.apiPick': [[id: string | null], void]
  'reading.list': [[], ReadingItem[]]
  'reading.add': [[url: string, title: string], ReadingItem | null]
  'reading.remove': [[id: string], void]
  'reading.mark': [[id: string, read: boolean], void]
  'wimage.pickFolder': [[], { set: string; count: number } | null]
  'wimage.list': [[set: string], string[]]
  'board.approve': [[instanceId: string], boolean]
  'board.ops': [[], BoardOp[]]
  'board.overlayClose': [[], void]
  'wcode.export': [[instanceId: string], boolean]
  'wcode.import': [[instanceId: string], { ok: boolean; error?: string }]
  'embed.check': [[url: string], { ok: boolean; reason?: string }]
  'ai.ask': [[text: string], { ok: boolean; reason?: string }]
  'ai.key.status': [[], AiKeyStatus]
  'ai.key.set': [[key: string, name?: string], { ok: boolean; message: string }]
  /** Use another saved key. */
  'ai.key.select': [[id: string], void]
  'ai.key.rename': [[id: string, name: string], void]
  /** Remove a saved key (the one in use when no id is given). */
  'ai.key.clear': [[id?: string], void]
  'ai.key.test': [[id?: string], { ok: boolean; message: string }]
  'ai.key.connect': [[], void]
  'ai.key.clipboard': [[], { active: boolean; found: boolean }]
  'ai.key.useClipboard': [[], { ok: boolean; message: string }]
}

/** Options for a widget fetch. Main validates and clamps every field. */
export interface WFetchOptions {
  method?: 'GET' | 'POST'
  /** Only accept, accept-language, content-type, cache-control, if-none-match and x-* headers pass. */
  headers?: Record<string, string>
  body?: string
  /** How long a response stays fresh (ms, default 5 min, max 24 h). Older copies are kept for offline use. */
  ttl?: number
  timeout?: number
  maxBytes?: number
  /** Skip the fresh cache (a Refresh button). */
  fresh?: boolean
  /** Put this widget's stored key into the request: a header (default Authorization: Bearer) or a query parameter. */
  secret?: { name: string; header?: string; query?: string; prefix?: string }
}

export type WFetchResult =
  | { ok: true; status: number; contentType: string; body: string; fetchedAt: number; stale: boolean; fromCache: boolean; staleReason?: string }
  | { ok: false; kind: 'blocked' | 'private' | 'offline' | 'timeout' | 'http' | 'size' | 'rate' | 'type'; message: string; status: number; retryAt: number }

/** Browser and system data widgets can ask for (each needs the permission main lists for it). */
export type WsysOp =
  | 'tabs.list'
  | 'tabs.activate'
  | 'history.top'
  | 'downloads.list'
  | 'downloads.open'
  | 'privacy.stats'
  | 'siteTime.get'
  | 'siteTime.clear'
  | 'notify.schedule'
  | 'notify.cancel'
  | 'notify.now'
  | 'focus.block'
  | 'focus.state'
  | 'workspace.switch'
  | 'suggest'
  | 'system.stats'
  | 'media.list'
  | 'media.act'
  | 'bible.info'
  | 'bible.chapter'
  | 'bible.search'
  | 'bible.warm'
  | 'bible.data'
  | 'bible.edit'

/** A place from city search (Open-Meteo geocoding). */
export interface GeoPlace {
  label: string
  lat: number
  lon: number
  timezone: string
}

export interface WidgetPermState {
  grants: Record<string, Partial<Record<WidgetPermission, 'allow' | 'deny'>>>
  localHosts: string[]
}

/** One message from the panel. The page parts are re-validated in main before anything is sent. */
export interface AiSendRequest {
  tabId: number
  mode: AiMode
  prompt: string
  title: string
  url: string
  /** Page text (omitted when the chip was removed or the mode is visual). */
  text?: string
  truncated?: boolean
  /** JPEG screenshot, base64 (omitted when removed or the mode is text). */
  image?: string
}

export interface AiKeyStatus {
  set: boolean
  /** Secure storage is available (Windows encryption, or a keyring on Linux), so a key can be stored. */
  encryption: boolean
  /** The saved key in use. */
  active: string | null
  /** Saved keys: names and last four characters only. */
  keys: { id: string; name: string; hint: string; addedAt: number }[]
}

export interface ThreatStatus {
  updatedAt: number
  phishing: number
  malware: number
  updating: boolean
}

/** What the passwords popup shows for the current page. */
export interface PageLogins {
  origin: string
  logins: LoginSummary[]
  form: boolean
  /** Why saving isn't possible here (private window, not HTTPS, encryption unavailable, turned off). */
  blocked?: string
}

export type ApiMethod = keyof Api
export type ApiArgs<M extends ApiMethod> = Api[M][0]
export type ApiResult<M extends ApiMethod> = Api[M][1]

const ALL: SenderKind[] = ['chrome', 'overlay', 'newtab', 'settings', 'history', 'bookmarks', 'downloads', 'about', 'reader']
const UI: SenderKind[] = ['chrome', 'overlay']
const PAGES: SenderKind[] = ['newtab', 'settings', 'history', 'bookmarks', 'downloads', 'about', 'reader']

export const PERMISSIONS: Record<ApiMethod, SenderKind[]> = {
  'settings.get': [...ALL, 'aipanel'],
  'settings.set': ALL,
  'settings.reset': ['settings'],
  'settings.export': ['settings'],
  'settings.importPick': ['settings'],
  'settings.importApply': ['settings'],
  'system.info': [...ALL, 'aipanel'],
  'action.run': ALL,
  'tab.open': ALL,
  'site.set': ['settings', 'overlay', 'chrome'],
  'file.saveJson': ['settings'],
  'file.openJson': ['settings'],
  'shortcuts.capture': ['settings'],
  'window.control': ['chrome'],
  'window.state': UI,
  'layout.content': ['chrome'],
  'tab.activate': UI,
  'tab.close': UI,
  'tab.move': ['chrome'],
  'tab.drop': ['chrome'],
  'tab.toNewWindow': UI,
  'tab.navigate': UI,
  'tab.nav': UI,
  'tab.set': UI,
  'tab.preview': UI,
  'group.create': UI,
  'group.update': UI,
  'group.remove': UI,
  'split.set': ['chrome'],
  'address.suggest': UI,
  'find.run': ['chrome'],
  'find.stop': ['chrome'],
  'icon.set': ['chrome'],
  'overlay.open': ['chrome'],
  'overlay.close': UI,
  'overlay.ready': ['overlay'],
  'overlay.shown': ['overlay'],
  'overlay.cleared': ['overlay'],
  'overlay.size': ['overlay'],
  'page.context': [...PAGES, 'chrome', 'overlay', 'aipanel'],
  'overlay.resolve': ['overlay'],
  'palette.query': ['overlay'],
  'palette.run': ['overlay'],
  'menu.pick': ['overlay'],
  'history.query': [...PAGES, 'overlay'],
  'history.delete': ['history'],
  'history.clear': ['history', 'settings'],
  'bookmarks.tree': [...PAGES, 'chrome', 'overlay'],
  'bookmarks.add': ['bookmarks', 'overlay', 'chrome'],
  'bookmarks.update': ['bookmarks', 'overlay'],
  'bookmarks.remove': ['bookmarks', 'overlay', 'chrome'],
  'bookmarks.move': ['bookmarks', 'chrome', 'overlay'],
  'bookmarks.isBookmarked': UI,
  'downloads.list': ['downloads', 'overlay', 'chrome'],
  'downloads.act': ['downloads', 'overlay'],
  'newtab.data': ['newtab'],
  'background.pickImage': ['settings', 'newtab'],
  'import.sources': ['settings'],
  'import.run': ['settings'],
  'defaultBrowser.open': ['settings', 'about'],
  'updates.status': ['settings', 'about', 'chrome'],
  'updates.check': ['settings', 'about'],
  'updates.install': ['settings', 'about', 'chrome'],
  'privacy.clear': ['settings'],
  'favicon.get': ['newtab', 'bookmarks', 'history', 'overlay', 'settings', 'chrome'],
  'threats.status': ['settings'],
  'threats.update': ['settings'],
  'tabs.search': ['overlay'],
  'reader.get': ['reader'],
  'passwords.list': ['settings'],
  'passwords.remove': ['settings'],
  'passwords.copy': ['settings', 'overlay'],
  'passwords.forTab': ['overlay'],
  'passwords.fill': ['overlay'],
  'passwords.save': ['overlay'],
  'passwords.generate': ['overlay'],
  'ai.context': ['aipanel'],
  'ai.warm': ['aipanel'],
  'ai.capture': ['aipanel'],
  'ai.send': ['aipanel'],
  'ai.stop': ['aipanel'],
  'ai.regenerate': ['aipanel'],
  'ai.clear': ['aipanel'],
  'ai.site': ['aipanel'],
  'ai.panel': ['aipanel'],
  'ai.openLink': ['aipanel'],
  'ai.copy': ['aipanel'],
  'extensions.list': ['settings'],
  'extensions.setEnabled': ['settings'],
  'extensions.approve': ['settings'],
  'extensions.remove': ['settings'],
  'extensions.options': ['settings'],
  'extensions.openStore': ['settings'],
  'extensions.menu': ['chrome'],
  'extensions.setShortcut': ['settings'],
  'board.doc': ['newtab', 'settings'],
  'board.put': ['newtab'],
  'wdata.get': ['newtab'],
  'wdata.set': ['newtab'],
  'wdata.copy': ['newtab'],
  'board.meta': ['newtab', 'settings'],
  'board.editing': ['newtab'],
  'board.add': ['newtab', 'settings'],
  'board.duplicate': ['newtab'],
  'board.remove': ['newtab', 'settings'],
  'board.order': ['newtab', 'settings'],
  'board.export': ['newtab', 'settings'],
  'board.import': ['newtab', 'settings'],
  'board.importRaw': ['newtab', 'settings'],
  'board.oldLayout': ['newtab'],
  wfetch: ['newtab'],
  'wperm.has': ['newtab'],
  'wperm.request': ['newtab'],
  'wperm.state': ['settings', 'newtab'],
  'wperm.set': ['settings'],
  'wperm.reset': ['settings'],
  'wperm.localHosts': ['settings'],
  'wsecret.set': ['newtab'],
  'wsecret.names': ['newtab'],
  wsys: ['newtab'],
  'geo.search': ['settings', 'newtab'],
  'bible.info': ['settings'],
  'bible.chapter': ['settings', 'newtab'],
  'bible.counts': ['settings'],
  'bible.export': ['settings'],
  'bible.importPick': ['settings'],
  'bible.importApply': ['settings'],
  'bible.leaving': ['newtab'],
  'bible.dropWith': ['newtab'],
  'bible.onlineStatus': ['settings'],
  'bible.keySave': ['settings'],
  'bible.keyRemove': ['settings'],
  'bible.apiBibles': ['settings'],
  'bible.apiPick': ['settings'],
  'reading.list': ['newtab'],
  'reading.add': ['newtab'],
  'reading.remove': ['newtab'],
  'reading.mark': ['newtab'],
  'wimage.pickFolder': ['newtab'],
  'wimage.list': ['newtab'],
  'board.approve': ['newtab'],
  'board.ops': ['newtab'],
  'board.overlayClose': ['newtab'],
  'wcode.export': ['newtab'],
  'wcode.import': ['newtab'],
  'embed.check': ['newtab'],
  'ai.ask': ['newtab'],
  'ai.key.status': ['settings'],
  'ai.key.set': ['settings'],
  'ai.key.select': ['settings', 'aipanel'],
  'ai.key.rename': ['settings'],
  'ai.key.clear': ['settings'],
  'ai.key.test': ['settings'],
  'ai.key.connect': ['settings'],
  'ai.key.clipboard': ['settings'],
  'ai.key.useClipboard': ['settings']
}

/** Events pushed from main. */
export interface Events {
  settings: Settings
  system: { systemDark: boolean; reduceMotion: boolean; reduceTransparency?: boolean; onBattery?: boolean }
  window: WindowState
  overlay: OverlayRequest
  downloads: DownloadItemState[]
  bookmarks: BookmarkNode
  find: { matches: number; active: number }
  focus: 'address' | 'find' | 'passwords'
  updates: UpdateStatus
  passwords: LoginSummary[]
  ai: AiEvent
  aiKey: AiKeyStatus
  /** How wide pages would be without the AI panel. */
  pageWidth: number
  extensions: ExtensionInfo[]
  boards: { doc: BoardsDoc; rev: number; from: number }
  widgetPerms: WidgetPermState
  /** A widget's saved data changed in another new tab. */
  wdata: { id: string; data: unknown }
  /** Something for this new tab to do is waiting (palette commands): fetch it with board.ops. */
  boardOp: null
  /** The reading list changed (saved from a page menu, the palette or a widget). */
  reading: ReadingItem[]
  /** Your Bible data changed (which kinds only; read it again). */
  bibleData: { kinds: BibleKind[] }
}
export type EventName = keyof Events

export const INVOKE_CHANNEL = 'vx:invoke'
export const EVENT_CHANNEL = 'vx:event'
/** A link dropped on a web page (sent by the tab preload): open it as a new tab. */
export const DROP_LINKS_CHANNEL = 'vx:drop-links'
