// The Google apps widget's list: where each app lives, where "new" goes, and how a Google account
// number (the /u/N in Google addresses) is put into each link. Icons are Vertex's own line drawings.

export interface GoogleApp {
  id: string
  name: string
  /** Address with {u} for the account number. */
  url: string
  /** "New document" (and so on) address, with {u}. */
  create?: string
  /** In the Workspace set (the office and mail apps). */
  work?: boolean
}

export const GOOGLE_APPS: GoogleApp[] = [
  { id: 'search', name: 'Search', url: 'https://www.google.com/?authuser={u}' },
  { id: 'gmail', name: 'Gmail', url: 'https://mail.google.com/mail/u/{u}/', work: true },
  { id: 'drive', name: 'Drive', url: 'https://drive.google.com/drive/u/{u}/my-drive', work: true },
  { id: 'docs', name: 'Docs', url: 'https://docs.google.com/document/u/{u}/', create: 'https://docs.google.com/document/u/{u}/create', work: true },
  { id: 'sheets', name: 'Sheets', url: 'https://docs.google.com/spreadsheets/u/{u}/', create: 'https://docs.google.com/spreadsheets/u/{u}/create', work: true },
  { id: 'slides', name: 'Slides', url: 'https://docs.google.com/presentation/u/{u}/', create: 'https://docs.google.com/presentation/u/{u}/create', work: true },
  { id: 'forms', name: 'Forms', url: 'https://docs.google.com/forms/u/{u}/', create: 'https://docs.google.com/forms/u/{u}/create', work: true },
  { id: 'calendar', name: 'Calendar', url: 'https://calendar.google.com/calendar/u/{u}/r', create: 'https://calendar.google.com/calendar/u/{u}/r/eventedit', work: true },
  { id: 'meet', name: 'Meet', url: 'https://meet.google.com/?authuser={u}', create: 'https://meet.google.com/new?authuser={u}', work: true },
  { id: 'chat', name: 'Chat', url: 'https://mail.google.com/chat/u/{u}/', work: true },
  { id: 'keep', name: 'Keep', url: 'https://keep.google.com/u/{u}/', create: 'https://keep.google.com/u/{u}/#NEWNOTE', work: true },
  { id: 'tasks', name: 'Tasks', url: 'https://tasks.google.com/?authuser={u}', work: true },
  { id: 'sites', name: 'Sites', url: 'https://sites.google.com/u/{u}/', create: 'https://sites.google.com/u/{u}/create', work: true },
  { id: 'contacts', name: 'Contacts', url: 'https://contacts.google.com/u/{u}/', work: true },
  { id: 'classroom', name: 'Classroom', url: 'https://classroom.google.com/u/{u}/' },
  { id: 'photos', name: 'Photos', url: 'https://photos.google.com/u/{u}/' },
  { id: 'maps', name: 'Maps', url: 'https://www.google.com/maps?authuser={u}' },
  { id: 'youtube', name: 'YouTube', url: 'https://www.youtube.com/?authuser={u}' },
  { id: 'translate', name: 'Translate', url: 'https://translate.google.com/?authuser={u}' },
  { id: 'news', name: 'News', url: 'https://news.google.com/?authuser={u}' },
  { id: 'gemini', name: 'Gemini', url: 'https://gemini.google.com/u/{u}/app' },
  { id: 'notebooklm', name: 'NotebookLM', url: 'https://notebooklm.google.com/?authuser={u}' },
  { id: 'account', name: 'Account', url: 'https://myaccount.google.com/u/{u}/' }
]

/** An app's address for account number `u` (0 = the first account you signed in to). */
export function googleUrl(template: string, u: number): string {
  const n = Number.isInteger(u) && u >= 0 && u <= 9 ? u : 0
  return template.replaceAll('{u}', String(n))
}

/** The apps a widget shows, in list order. */
export function shownApps(set: string, picked: Record<string, unknown>): GoogleApp[] {
  if (set === 'work') return GOOGLE_APPS.filter((a) => a.work)
  if (set === 'pick') return GOOGLE_APPS.filter((a) => picked[`app_${a.id}`] !== false)
  return GOOGLE_APPS
}
