// Preload attached to tab views. It exposes the bridge ONLY on Vertex's own internal pages;
// on web pages it only turns a dropped link into a new tab (nothing is exposed to the page).
// Main also verifies the sender URL on every call.
import { ipcRenderer } from 'electron'
import { INTERNAL_PAGES } from '@shared/url'
import { DROP_LINKS_CHANNEL } from '@shared/ipc'
import { exposeBridge } from './bridge'

if (
  location.protocol === 'vertex:' &&
  (INTERNAL_PAGES as readonly string[]).includes(location.hostname) &&
  window.top === window
) {
  exposeBridge()
}

// A link dragged onto the page (from this page, another window or another app) opens as a new tab
// instead of replacing the page. Pages that take drops themselves (uploads, editors) keep them:
// these run last (bubble phase on window) and step aside if the page already handled the event.
const linksIn = (dt: DataTransfer | null): string[] => {
  if (!dt) return []
  const out: string[] = []
  for (const line of dt.getData('text/uri-list').split(/\r?\n/)) if (line && !line.startsWith('#')) out.push(line.trim())
  if (!out.length) {
    const plain = dt.getData('text/plain').trim()
    if (/^https?:\/\/\S+$/i.test(plain)) out.push(plain)
  }
  return out.filter((u) => /^https?:\/\//i.test(u)).slice(0, 20)
}
const carriesLink = (dt: DataTransfer | null): boolean =>
  !!dt && dt.types.includes('text/uri-list') && !dt.types.includes('Files')
const editable = (t: EventTarget | null): boolean =>
  t instanceof Element && !!t.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]')

if (window.top === window) {
  window.addEventListener('dragover', (e) => {
    if (!e.isTrusted || e.defaultPrevented || editable(e.target) || !carriesLink(e.dataTransfer)) return
    e.preventDefault()
    e.dataTransfer!.dropEffect = 'copy'
  })
  window.addEventListener('drop', (e) => {
    if (!e.isTrusted || e.defaultPrevented || editable(e.target)) return
    const urls = linksIn(e.dataTransfer)
    if (!urls.length) return
    e.preventDefault()
    ipcRenderer.send(DROP_LINKS_CHANNEL, urls)
  })
}
