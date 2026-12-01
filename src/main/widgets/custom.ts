// IPC for the stage 8 widgets:
//  - Custom code: approve imported code; export a widget's code to a .vxwidget file; import one (the
//    widget's code is replaced and switched off until you approve it again).
//  - Embed: check whether a site lets itself be shown in a frame (X-Frame-Options / CSP
//    frame-ancestors), so the widget can say so kindly instead of showing a broken frame.
//  - Ask AI: open the AI panel with a question typed in. Nothing is sent; you press Send there.
import fs from 'node:fs'
import { BaseWindow, dialog, type WebContents } from 'electron'
import { handle, v } from '../ipc'
import { BrowserWin } from '../window'
import { findInstance, updateInstance } from './boards'
import { writeFileAtomic } from '../store'
import { cleanCodeFile, refusesFraming, type CodeFile } from '@shared/widgets/codefile'

const ID = /^[A-Za-z0-9_-]{1,64}$/
const MAX_FILE = 400_000

function codeInstance(id: unknown): string {
  const i = v.str(id, 64)
  if (!ID.test(i) || findInstance(i)?.type !== 'customcode') throw new Error('Not a Custom code widget')
  return i
}

const windowFor = (sender: WebContents) => BaseWindow.getAllWindows().find((w) => w.contentView.children.some((c) => (c as Electron.WebContentsView).webContents === sender)) ?? BaseWindow.getFocusedWindow()

async function exportCode(sender: WebContents, id: string): Promise<boolean> {
  const inst = findInstance(id)!
  const s = inst.settings as Record<string, unknown>
  const file: CodeFile = {
    vertexWidget: 1,
    name: (inst.style.title ?? '').slice(0, 60) || 'Custom widget',
    html: String(s.html ?? ''),
    css: String(s.css ?? ''),
    js: String(s.js ?? ''),
    hosts: Array.isArray(s.hosts) ? (s.hosts as { url?: string }[]).map((h) => String(h.url ?? '')).filter(Boolean) : []
  }
  const name = `${file.name.replace(/[^\w -]+/g, '').trim().replace(/\s+/g, '-') || 'widget'}.vxwidget`
  const win = windowFor(sender)
  const opts = { defaultPath: name, filters: [{ name: 'Vertex widget', extensions: ['vxwidget'] }] }
  const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
  if (r.canceled || !r.filePath) return false
  writeFileAtomic(r.filePath, JSON.stringify(file, null, 2))
  return true
}

async function importCode(sender: WebContents, id: string): Promise<{ ok: boolean; error?: string }> {
  const win = windowFor(sender)
  const opts: Electron.OpenDialogOptions = { properties: ['openFile'], filters: [{ name: 'Vertex widget', extensions: ['vxwidget', 'json'] }] }
  const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
  if (r.canceled || !r.filePaths[0]) return { ok: false }
  if (fs.statSync(r.filePaths[0]).size > MAX_FILE) return { ok: false, error: 'That file is too large to be a widget.' }
  let file: CodeFile | null = null
  try {
    file = cleanCodeFile(JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8')))
  } catch {
    file = null
  }
  if (!file) return { ok: false, error: 'That isn’t a Vertex widget file.' }
  return { ok: applyCode(id, file) }
}

/** Put imported code into a widget, switched off until approved. */
export function applyCode(id: string, file: CodeFile): boolean {
  return updateInstance(id, (w) => ({
    ...w,
    approved: undefined,
    settings: { ...w.settings, html: file.html, css: file.css, js: file.js, hosts: file.hosts.map((url) => ({ url })) },
    style: file.name ? { ...w.style, title: file.name } : w.style
  }))
}

async function checkEmbed(raw: string, sender: WebContents): Promise<{ ok: boolean; reason?: string }> {
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return { ok: false, reason: 'That isn’t a web address.' }
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return { ok: false, reason: 'Only web pages (http or https) can be embedded.' }
  try {
    // In the window's own session (private windows stay private), without cookies; only the headers are read.
    const ctl = new AbortController()
    const t = setTimeout(() => ctl.abort(), 8000)
    const res = await sender.session.fetch(u.href, { method: 'GET', credentials: 'omit', redirect: 'follow', signal: ctl.signal, headers: { accept: 'text/html' } })
    clearTimeout(t)
    const headers: Record<string, string> = {}
    res.headers.forEach((value, key) => (headers[key] = value))
    void res.body?.cancel().catch(() => undefined)
    const reason = refusesFraming(headers)
    return reason ? { ok: false, reason } : { ok: true }
  } catch {
    // Unreachable right now: let the frame try (it shows the browser's own error).
    return { ok: true }
  }
}

export function initCustomIpc(): void {
  handle('board.approve', (_c, id) => {
    const i = v.str(id, 64)
    if (!ID.test(i) || !findInstance(i)) throw new Error('Unknown widget')
    return updateInstance(i, (w) => (w.type === 'customcode' ? { ...w, approved: true } : { ...w, held: undefined }))
  })
  handle('wcode.export', (c, id) => exportCode(c.sender, codeInstance(id)))
  handle('wcode.import', (c, id) => importCode(c.sender, codeInstance(id)))
  handle('embed.check', (c, url) => checkEmbed(v.str(url, 4096), c.sender))
  handle('ai.ask', (c, text) => {
    const w = BrowserWin.fromWebContents(c.sender)
    if (!w) return { ok: false, reason: 'No window' }
    if (!w.aiAvailable()) return { ok: false, reason: w.isPrivate ? 'The AI panel is off in private windows (Settings › AI).' : 'AI features are turned off (Settings › AI).' }
    w.askAi(v.str(text, 4000))
    return { ok: true }
  })
}
