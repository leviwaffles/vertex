// A searchable index of settings, used by the settings page search and the command palette.
export const SECTIONS = [
  { id: 'appearance', label: 'Appearance' },
  { id: 'accents', label: 'Accents' },
  { id: 'background', label: 'Background' },
  { id: 'layout', label: 'Layout' },
  { id: 'workspaces', label: 'Workspaces' },
  { id: 'newtab', label: 'New Tab' },
  { id: 'privacy', label: 'Privacy' },
  { id: 'passwords', label: 'Passwords' },
  { id: 'search', label: 'Search' },
  { id: 'shortcuts', label: 'Shortcuts' },
  { id: 'advanced', label: 'Advanced' },
  { id: 'about', label: 'About' }
] as const
export type SectionId = (typeof SECTIONS)[number]['id']

export interface SettingRef {
  section: SectionId
  key: string
  label: string
  keywords?: string
}

export const SETTINGS_INDEX: SettingRef[] = [
  { section: 'appearance', key: 'mode', label: 'Light / dark mode', keywords: 'dark theme night auto schedule' },
  { section: 'appearance', key: 'themes', label: 'Themes', keywords: 'preset colors paper ink linen graphite grove dusk' },
  { section: 'appearance', key: 'tokens', label: 'Edit theme colors', keywords: 'background surface text border tokens' },
  { section: 'appearance', key: 'themecode', label: 'Theme code (share / paste)', keywords: 'import export share code' },
  { section: 'appearance', key: 'surprise', label: 'Surprise me', keywords: 'random theme generate' },
  { section: 'appearance', key: 'font', label: 'UI scale and font weight', keywords: 'size zoom text font weight light regular medium' },
  { section: 'appearance', key: 'motion', label: 'Reduce motion', keywords: 'animation accessibility' },
  { section: 'appearance', key: 'titlebar', label: 'Title bar buttons', keywords: 'window controls minimize maximize close snap layouts' },
  { section: 'appearance', key: 'customcss', label: 'Custom CSS for browser UI', keywords: 'css style code' },
  { section: 'accents', key: 'mode', label: 'Single or three accents', keywords: 'accent color' },
  { section: 'accents', key: 'colors', label: 'Accent colors', keywords: 'accent 1 2 3 color picker hex' },
  { section: 'accents', key: 'roles', label: 'Accent roles', keywords: 'buttons tab indicator progress focus toggles links badges palette icons widgets' },
  { section: 'accents', key: 'palettes', label: 'Saved palettes', keywords: 'palette save export import vertex orchard dusk slate' },
  { section: 'accents', key: 'contrast', label: 'Dark mode contrast adjustment', keywords: 'readable brightness' },
  { section: 'background', key: 'style', label: 'Background style', keywords: 'vertices circles triangles hexagons squares lines arcs blobs dots topographic mixed shapes' },
  { section: 'background', key: 'sliders', label: 'Background density, size, rotation, blur', keywords: 'density size rotation intensity blur spacing connection line' },
  { section: 'background', key: 'seed', label: 'Seed and reshuffle', keywords: 'random seed shuffle' },
  { section: 'background', key: 'favorites', label: 'Favorite backgrounds', keywords: 'save favorites' },
  { section: 'background', key: 'animate', label: 'Drift animation', keywords: 'animation motion move' },
  { section: 'background', key: 'image', label: 'Custom background image', keywords: 'upload photo picture tint duotone' },
  { section: 'layout', key: 'tabs', label: 'Tab position', keywords: 'vertical sidebar top hidden tabs' },
  { section: 'layout', key: 'address', label: 'Address bar position', keywords: 'url bar bottom top merged' },
  { section: 'layout', key: 'density', label: 'Density', keywords: 'compact comfortable spacious' },
  { section: 'layout', key: 'shape', label: 'Corner radius and elevation', keywords: 'rounded corners shadow' },
  { section: 'layout', key: 'toolbar', label: 'Toolbar buttons', keywords: 'toolbar editor buttons order drag' },
  { section: 'layout', key: 'bookmarksbar', label: 'Bookmarks bar', keywords: 'bookmarks bar show' },
  { section: 'layout', key: 'icons', label: 'Themed site icons', keywords: 'favicon monochrome icons' },
  { section: 'workspaces', key: 'list', label: 'Workspaces', keywords: 'workspace school personal projects isolated' },
  { section: 'newtab', key: 'widgets', label: 'New tab widgets', keywords: 'clock search pinned notes recent greeting logo' },
  { section: 'newtab', key: 'clean', label: 'Clean mode', keywords: 'minimal background only' },
  { section: 'newtab', key: 'clock', label: 'Clock style', keywords: '12 24 hour time date' },
  { section: 'newtab', key: 'greeting', label: 'Greeting text', keywords: 'hello message' },
  { section: 'newtab', key: 'pinned', label: 'Pinned sites', keywords: 'shortcuts favorites tiles' },
  { section: 'privacy', key: 'adblock', label: 'Ad and tracker blocking', keywords: 'ads trackers blocker ghostery' },
  { section: 'privacy', key: 'signals', label: 'Do Not Track / Global Privacy Control', keywords: 'dnt gpc' },
  { section: 'privacy', key: 'cookies', label: 'Third-party cookies', keywords: 'cookies block' },
  { section: 'privacy', key: 'clear', label: 'Clear browsing data', keywords: 'history cookies cache delete' },
  { section: 'privacy', key: 'session', label: 'Session restore on startup', keywords: 'restore tabs startup' },
  { section: 'privacy', key: 'sleep', label: 'Sleeping tabs', keywords: 'memory inactive sleep' },
  { section: 'privacy', key: 'downloads', label: 'Download location', keywords: 'ask where to save' },
  { section: 'privacy', key: 'safeBrowsing', label: 'Dangerous site protection', keywords: 'phishing malware scam safe browsing blocklist' },
  { section: 'passwords', key: 'list', label: 'Saved passwords', keywords: 'logins sign in credentials password manager' },
  { section: 'passwords', key: 'offer', label: 'Offer to save passwords', keywords: 'password manager fill autofill' },
  { section: 'appearance', key: 'reader', label: 'Reader mode text', keywords: 'reader article font size width serif' },
  { section: 'about', key: 'engine', label: 'Browser engine age', keywords: 'electron chromium version update security patch' },
  { section: 'accents', key: 'generator', label: 'Palette generator', keywords: 'coolors random generate colors harmony lock shuffle' },
  { section: 'privacy', key: 'approveDownloads', label: 'Approve each download', keywords: 'confirm download prompt safety file info' },
  { section: 'search', key: 'engine', label: 'Search engine', keywords: 'google duckduckgo bing brave custom' },
  { section: 'shortcuts', key: 'list', label: 'Keyboard shortcuts', keywords: 'keys hotkeys remap' },
  { section: 'advanced', key: 'sites', label: 'Site settings', keywords: 'zoom dark css block permissions per-site' },
  { section: 'advanced', key: 'import', label: 'Import from Chrome or Edge', keywords: 'import bookmarks history chrome edge' },
  { section: 'advanced', key: 'default', label: 'Default browser', keywords: 'default browser windows' },
  { section: 'advanced', key: 'backup', label: 'Export / import all settings', keywords: 'backup restore export import' },
  { section: 'advanced', key: 'reset', label: 'Reset everything', keywords: 'reset defaults' },
  { section: 'advanced', key: 'spellcheck', label: 'Spellcheck languages', keywords: 'spelling language dictionary' },
  { section: 'advanced', key: 'home', label: 'Home page', keywords: 'home start page' },
  { section: 'about', key: 'updates', label: 'Updates', keywords: 'update version check' }
]
