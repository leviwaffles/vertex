// Default browser. Windows: the installer registers Vertex (see build/installer.nsh), and since Windows 10/11
// don't let apps make themselves the default, we open the Default Apps page. Linux: see linuxdesktop.ts.
import { execFile } from 'node:child_process'
import path from 'node:path'
import { app, shell } from 'electron'
import { isDefaultLinux, makeDefaultLinux, refreshEntryLinux } from './linuxdesktop'

export const PROG_ID = 'VertexHTML'

const linux = process.platform === 'linux'
const linuxIcon = () => (app.isPackaged ? path.join(process.resourcesPath, 'icon.png') : path.join(app.getAppPath(), 'build', 'icon.png'))

export function isDefaultBrowser(): Promise<boolean> {
  if (linux) return isDefaultLinux()
  return new Promise((resolve) => {
    execFile(
      'reg',
      ['query', 'HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice', '/v', 'ProgId'],
      { windowsHide: true },
      (err, stdout) => resolve(!err && stdout.includes(PROG_ID))
    )
  })
}

/** Windows: opens Default Apps (nothing to report). Linux: makes Vertex the default and says how it went. */
export async function openDefaultAppsSettings(): Promise<{ ok: boolean; message: string } | void> {
  if (linux) return makeDefaultLinux(process.env.APPIMAGE, app.getName(), linuxIcon())
  await shell.openExternal('ms-settings:defaultapps?registeredAppUser=Vertex').catch(() => shell.openExternal('ms-settings:defaultapps'))
}

/** On start (Linux): keep Vertex's app-menu entry pointing at this AppImage. */
export function refreshDesktopEntry(): void {
  if (linux && app.isPackaged) refreshEntryLinux(process.env.APPIMAGE, app.getName(), linuxIcon())
}

/**
 * Pull a URL or file path out of command-line args (passed when Vertex is the default browser: on Windows
 * a path like C:\page.html, on Linux a path or a file:// address).
 */
export function urlFromArgs(argv: string[]): string | null {
  for (const a of argv.slice(1)) {
    if (a.startsWith('--') || a.endsWith('.exe') || a === '.') continue
    if (/^(https?|vertex):\/\//i.test(a)) return a
    if (/^[a-z]:\\.*\.(html?|pdf|svg|xhtml)$/i.test(a)) return 'file:///' + a.replace(/\\/g, '/')
    if (/^file:\/\/\/.*\.(html?|pdf|svg|xhtml)$/i.test(a)) return a
    if (/^\/.*\.(html?|pdf|svg|xhtml)$/i.test(a)) return 'file://' + a.split('/').map(encodeURIComponent).join('/')
  }
  return null
}
