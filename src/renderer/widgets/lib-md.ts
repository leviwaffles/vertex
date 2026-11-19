// Markdown for the Notes widget: marked with GitHub-style lists and task boxes, then DOMPurify with a
// short allow-list, so nothing in a note can run code or load anything. HTML typed into a note is
// shown as text (it never reaches the page or the sanitizer as markup). Loaded lazily (its own chunk)
// the first time a note is shown formatted.
import DOMPurify from 'dompurify'
import { Marked } from 'marked'

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

const md = new Marked({ gfm: true, breaks: true, renderer: { html: ({ text }) => esc(text) } })

const PURIFY = {
  ALLOWED_TAGS: ['p', 'br', 'strong', 'em', 'del', 's', 'code', 'pre', 'blockquote', 'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'a', 'input', 'table', 'thead', 'tbody', 'tr', 'th', 'td'],
  ALLOWED_ATTR: ['href', 'title', 'type', 'checked', 'disabled'],
  ALLOWED_URI_REGEXP: /^(?:https?:|mailto:)/i
}

DOMPurify.addHook('uponSanitizeElement', (node, data) => {
  // Only checkbox inputs (task lists) survive.
  if (data.tagName === 'input' && (node as Element).getAttribute('type') !== 'checkbox') node.parentNode?.removeChild(node)
})

export function renderMarkdown(text: string): string {
  return DOMPurify.sanitize(md.parse(text, { async: false }) as string, PURIFY) as string
}

