// Captures the active page for the AI panel: its readable text and a screenshot of what's visible.
// Runs only when the panel asks (to fill the attachment chips); nothing here sends anything anywhere.
import { nativeImage } from 'electron'
import { NEWTAB_URL } from '@shared/url'
import { capText, countWords, MAX_IMAGE_B64, SCREENSHOT_MAX } from '@shared/ai'
import type { AiCapture, AiMode } from '@shared/types'
import type { Tab } from './tab'

/** Isolated world: page scripts can't see this code or change what it returns. */
const WORLD = 1401
/** Stop walking the page once this much text is collected (the result is capped again later). */
const WALK_LIMIT = 90_000

// Prefers the main content (article / main) over menus and footers; skips hidden and decorative parts.
const EXTRACT = `(() => {
  const ct = (document.contentType || '').toLowerCase()
  if (ct === 'application/pdf' || (document.body && document.body.children.length <= 2 && document.querySelector('embed[type="application/pdf"]'))) return { pdf: true }
  if (!document.body) return { text: '' }
  const visible = (el) => (el.checkVisibility ? el.checkVisibility({ visibilityProperty: true }) : true)
  const len = (el) => (el.innerText || '').length
  const bodyLen = len(document.body)
  let root = document.body, best = 0
  for (const el of document.querySelectorAll('article, main, [role="main"]')) {
    if (!visible(el)) continue
    const n = len(el)
    if (n > best) { best = n; root = el }
  }
  if (root !== document.body && best < Math.min(400, bodyLen * 0.25)) root = document.body
  const always = 'script, style, noscript, template, svg, canvas, iframe, object, embed, video, audio, button, select, input, textarea, dialog:not([open]), [hidden], [aria-hidden="true"]'
  const chrome = 'nav, aside, footer, [role="navigation"], [role="complementary"], [role="contentinfo"], [role="search"]'
  const skip = root === document.body ? always + ', ' + chrome + ', header, [role="banner"]' : always + ', ' + chrome
  const out = []
  let size = 0
  const push = (s) => { out.push(s); size += s.length }
  const walk = (el) => {
    for (const n of el.childNodes) {
      if (size > ${WALK_LIMIT}) return
      if (n.nodeType === 3) {
        const t = n.nodeValue
        if (t && t.trim()) push(t)
      } else if (n.nodeType === 1) {
        if (n.matches(skip)) continue
        if (n.tagName === 'BR') { push('\\n'); continue }
        const cs = getComputedStyle(n)
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.contentVisibility === 'hidden') continue
        const block = !cs.display.startsWith('inline') && cs.display !== 'contents'
        if (block) push('\\n')
        const tag = n.tagName
        if (/^H[1-6]$/.test(tag)) push('#'.repeat(Number(tag[1])) + ' ')
        else if (tag === 'LI') push('- ')
        walk(n)
        if (tag === 'TD' || tag === 'TH') push(' | ')
        if (block) push('\\n')
      }
    }
  }
  walk(root)
  return { text: out.join('') }
})()`

/** Why this tab can't be sent to AI at all, in plain words; undefined when it can. */
export function noCaptureReason(tab: Tab | null | undefined): string | undefined {
  if (!tab) return 'No tab is open.'
  if (tab.crashed) return 'This tab crashed. Reload it, then try again.'
  if (tab.error) return 'This page didn’t load, so there’s nothing to send.'
  const url = tab.url
  if (url === NEWTAB_URL || url.startsWith('vertex://newtab')) return 'This is the new tab page. Open a website to ask about it.'
  if (url.startsWith('vertex:')) return 'Vertex’s own pages (settings, history…) aren’t sent to AI.'
  if (url === 'about:blank' || !url) return 'This tab is blank.'
  if (!/^(https?|file):/i.test(url)) return 'This kind of page can’t be captured.'
  if (!tab.wc || tab.sleeping) return 'This tab is asleep. Click it to wake it up.'
  return undefined
}

export async function capturePage(tab: Tab, mode: AiMode): Promise<AiCapture> {
  const wc = tab.wc!
  const out: AiCapture = { tabId: tab.id, url: wc.getURL(), title: wc.getTitle() || tab.title }
  if (mode !== 'visual') {
    try {
      const r = (await wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code: EXTRACT }])) as { text?: string; pdf?: boolean } | null
      if (r?.pdf) out.textError = 'PDFs can’t be read as text. Try Visual mode to send a screenshot instead.'
      else {
        const { content, truncated } = capText(String(r?.text ?? ''))
        if (content.length < 20) out.textError = 'This page has no readable text.'
        else out.text = { content, words: countWords(content), truncated }
      }
    } catch {
      out.textError = 'Couldn’t read this page’s text.'
    }
  }
  if (mode !== 'text') {
    try {
      const shot = await wc.capturePage()
      if (shot.isEmpty()) out.imageError = 'Couldn’t take a screenshot of this page.'
      else {
        const { width, height } = shot.getSize()
        const k = Math.min(1, SCREENSHOT_MAX / Math.max(width, height))
        const img = k < 1 ? shot.resize(width >= height ? { width: Math.round(width * k), quality: 'good' } : { height: Math.round(height * k), quality: 'good' }) : shot
        let data = img.toJPEG(80).toString('base64')
        if (data.length > MAX_IMAGE_B64) data = img.toJPEG(55).toString('base64')
        if (data.length > MAX_IMAGE_B64) out.imageError = 'The screenshot is too large to send.'
        else out.image = { data, ...img.getSize() }
      }
    } catch {
      out.imageError = 'Couldn’t take a screenshot of this page.'
    }
  }
  return out
}

/** A small preview of a sent screenshot, kept with the chat history. */
export function thumbnail(jpegBase64: string): string | undefined {
  try {
    const img = nativeImage.createFromBuffer(Buffer.from(jpegBase64, 'base64'))
    if (img.isEmpty()) return undefined
    return 'data:image/jpeg;base64,' + img.resize({ width: 240, quality: 'good' }).toJPEG(70).toString('base64')
  } catch {
    return undefined
  }
}
