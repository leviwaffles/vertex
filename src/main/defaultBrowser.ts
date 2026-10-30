// Default browser: the installer registers Vertex with Windows (see build/installer.nsh).
// Windows 10/11 don't let apps make themselves the default, so we open the Default Apps page.
import { execFile } from 'node:child_process'
import { shell } from 'electron'

export const PROG_ID = 'VertexHTML'

export function isDefaultBrowser(): Promise<boolean> {
  return new Promise((resolve) => {
    execFile(
      'reg',
      ['query', 'HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice', '/v', 'ProgId'],
      { windowsHide: true },
      (err, stdout) => resolve(!err && stdout.includes(PROG_ID))
    )
  })
}

export async function openDefaultAppsSettings(): Promise<void> {
  await shell.openExternal('ms-settings:defaultapps?registeredAppUser=Vertex').catch(() => shell.openExternal('ms-settings:defaultapps'))
}

/** Pull a URL or file path out of command-line args (Windows passes it when Vertex is the default browser). */
export function urlFromArgs(argv: string[]): string | null {
  for (const a of argv.slice(1)) {
    if (a.startsWith('--') || a.endsWith('.exe') || a === '.') continue
    if (/^(https?|vertex):\/\//i.test(a)) return a
    if (/^[a-z]:\\.*\.(html?|pdf|svg|xhtml)$/i.test(a)) return 'file:///' + a.replace(/\\/g, '/')
  }
  return null
}
