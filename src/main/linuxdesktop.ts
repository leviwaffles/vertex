// Linux: Vertex in the app menu and as the default browser. The AppImage installs nothing by itself, so
// "Make default" writes a desktop entry (~/.local/share/applications/vertex.desktop) and the icon for it,
// then asks the desktop through xdg-settings, which GNOME, KDE, Xfce and others understand. When the
// AppImage moves or updates (a new file name), the entry is pointed at it again on the next start.
// No Electron imports: unit-tested.
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const DESKTOP_ID = 'vertex.desktop'
/** Marks an entry Vertex wrote (so it never rewrites one the user or a package made). */
const MARK = 'X-Vertex-AppImage=true'

const dataHome = () => process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share')
export const entryPath = () => path.join(dataHome(), 'applications', DESKTOP_ID)
const iconPath = () => path.join(dataHome(), 'icons', 'hicolor', '512x512', 'apps', 'vertex.png')

/** One argument of an Exec line, quoted as the Desktop Entry spec asks. */
export function execArg(s: string): string {
  const q = /[\s"'\\><~|&;$*?#()`]/.test(s) ? `"${s.replace(/(["`$\\])/g, '\\$1')}"` : s
  // In the desktop file, every backslash is escaped once more, and % is doubled.
  return q.replace(/\\/g, '\\\\').replace(/%/g, '%%')
}

export function desktopEntry(appImage: string, wmClass: string): string {
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Name=Vertex',
    'GenericName=Web Browser',
    'Comment=A minimal, deeply customizable browser',
    `Exec=${execArg(appImage)} %U`,
    'Icon=vertex',
    'Terminal=false',
    'Categories=Network;WebBrowser;',
    'MimeType=text/html;application/xhtml+xml;x-scheme-handler/http;x-scheme-handler/https;',
    `StartupWMClass=${wmClass}`,
    MARK,
    ''
  ].join('\n')
}

const run = (file: string, args: string[]) =>
  new Promise<{ ok: boolean; out: string }>((res) => execFile(file, args, { timeout: 8000 }, (err, stdout) => res({ ok: !err, out: String(stdout ?? '') })))

export async function isDefaultLinux(): Promise<boolean> {
  const r = await run('xdg-settings', ['get', 'default-web-browser'])
  return r.ok && r.out.trim() === DESKTOP_ID
}

function writeEntry(appImage: string, wmClass: string, icon: string | null): void {
  fs.mkdirSync(path.dirname(entryPath()), { recursive: true })
  fs.writeFileSync(entryPath(), desktopEntry(appImage, wmClass), { mode: 0o644 })
  if (icon && fs.existsSync(icon)) {
    fs.mkdirSync(path.dirname(iconPath()), { recursive: true })
    fs.copyFileSync(icon, iconPath())
  }
}

/** Adds Vertex to the app menu and makes it the default browser. */
export async function makeDefaultLinux(appImage: string | undefined, wmClass: string, icon: string | null): Promise<{ ok: boolean; message: string }> {
  if (!appImage) return { ok: false, message: 'Open Vertex from its AppImage file to make it the default browser.' }
  try {
    writeEntry(appImage, wmClass, icon)
  } catch (e) {
    return { ok: false, message: `Couldn’t add Vertex to the app menu: ${(e as Error).message}` }
  }
  await run('update-desktop-database', [path.dirname(entryPath())])
  const r = await run('xdg-settings', ['set', 'default-web-browser', DESKTOP_ID])
  if (!r.ok) return { ok: false, message: 'Vertex is in your app menu, but this desktop didn’t let it become the default. Choose Vertex as the web browser in your system settings (Default Applications).' }
  return (await isDefaultLinux()) ? { ok: true, message: 'Vertex is now your default browser.' } : { ok: false, message: 'Vertex is in your app menu. Choose it as the web browser in your system settings (Default Applications).' }
}

/** On start: an entry Vertex wrote still opens this AppImage (it moves when it updates to a new file name). */
export function refreshEntryLinux(appImage: string | undefined, wmClass: string, icon: string | null): void {
  if (!appImage) return
  try {
    const cur = fs.readFileSync(entryPath(), 'utf8')
    if (!cur.includes(MARK) || cur === desktopEntry(appImage, wmClass)) return
    writeEntry(appImage, wmClass, icon)
  } catch {
    /* no entry: nothing to keep up to date */
  }
}
