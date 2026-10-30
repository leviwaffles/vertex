// Reader mode: pull the article out of a page with Mozilla Readability, then show it in vertex://reader.
// Readability runs in an isolated world (the page's own scripts can't see or tamper with it) on a copy
// of the document. The reader page sanitizes the HTML again and shows it in a sandboxed frame.
import type { WebContents } from 'electron'
import fs from 'node:fs'
import type { ReaderArticle } from '@shared/types'
import { uid } from '@shared/random'

const WORLD = 1201
const articles = new Map<string, ReaderArticle>()

// Readability's source, read once from the installed package (it ships inside the app).
let source: string | null = null
const readability = () => (source ??= fs.readFileSync(require.resolve('@mozilla/readability/Readability.js'), 'utf8'))

const EXTRACT_RUN = `
;(() => {
  try {
    const doc = document.cloneNode(true)
    const a = new Readability(doc, { charThreshold: 400, keepClasses: false }).parse()
    if (!a || !a.content || (a.length || 0) < 500) return null
    return { title: a.title || document.title, byline: a.byline || '', siteName: a.siteName || '', html: a.content, length: a.length || 0 }
  } catch (e) {
    return null
  }
})()`

export async function extractArticle(wc: WebContents): Promise<ReaderArticle | null> {
  const url = wc.getURL()
  if (!/^https?:/.test(url)) return null
  let r: { title: string; byline: string; siteName: string; html: string; length: number } | null = null
  try {
    r = await wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code: readability() + EXTRACT_RUN }])
  } catch {
    return null
  }
  if (!r || typeof r.html !== 'string') return null
  return {
    title: String(r.title).slice(0, 300),
    byline: String(r.byline || '').slice(0, 200) || undefined,
    siteName: String(r.siteName || '').slice(0, 100) || undefined,
    url,
    html: r.html.slice(0, 3_000_000),
    minutes: Math.max(1, Math.round((Number(r.length) || 0) / 1200))
  }
}

/** Keep an article for the reader page; returns the reader URL to load in the tab. */
export function storeArticle(a: ReaderArticle): string {
  const id = uid('r')
  articles.set(id, a)
  while (articles.size > 30) articles.delete(articles.keys().next().value!)
  return `vertex://reader/#${new URLSearchParams({ id, u: a.url })}`
}

export function getArticle(id: string): ReaderArticle | null {
  return articles.get(id) ?? null
}

/** The original page for a reader URL (works after a restart too, when the article itself is gone). */
export function originalUrl(readerUrl: string): string | null {
  try {
    const u = new URLSearchParams(new URL(readerUrl).hash.slice(1)).get('u')
    return u && /^https?:/.test(u) ? u : null
  } catch {
    return null
  }
}
