// Feed reader: headlines from RSS and Atom feeds you list (fetched through the widget network service,
// only from the addresses you typed). Unread marks are kept per widget; click a headline to open it.
import { h, relTime } from '../common/dom'
import type { WidgetContext, WidgetHandle } from './api'
import { WidgetFetchError } from './api'
import { mergeFeeds, parseFeed, type FeedItem } from './lib-feed'
import { host } from './lib-ui'
import './styles/info.css'

type S = { feeds: { url: string; name: string }[]; look: 'compact' | 'cards'; unreadOnly: boolean; count: number; every: string }
type Data = { read: string[]; since: number }

const keyOf = (it: FeedItem) => (it.link || it.id).slice(0, 300)

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wfeed')
  ctx.el.append(root)
  let items: FeedItem[] = []
  let errors: string[] = []
  let read = new Set<string>()
  const s = () => ctx.settings as S
  const saveRead = () => ctx.data.set({ read: [...read].slice(-800), since: Date.now() } satisfies Data)

  const markRead = (it: FeedItem) => {
    if (read.has(keyOf(it))) return
    read.add(keyOf(it))
    saveRead()
    draw()
  }

  const draw = () => {
    const list = s().unreadOnly ? items.filter((it) => !read.has(keyOf(it))) : items
    const unread = items.filter((it) => !read.has(keyOf(it))).length
    root.className = `wfeed ${s().look}`
    const head = h(
      'div.wk-head',
      h('span.grow.wk-sub', unread ? `${unread} unread` : 'All read'),
      unread ? h('button.wk-btn', { type: 'button', onclick: () => (items.forEach((it) => read.add(keyOf(it))), saveRead(), draw()) }, 'Mark all read') : null
    )
    if (!list.length) {
      root.replaceChildren(head, h('div.hempty', h('div.wk-sub', items.length ? 'Nothing unread.' : errors[0] ?? 'No headlines yet.')))
      return
    }
    root.replaceChildren(
      head,
      h(
        'div.wk-list.fitems',
        ...list.map((it) => {
          const isRead = read.has(keyOf(it))
          const meta = `${it.source}${it.date ? ` · ${relTime(it.date)}` : ''}`
          const a = h(
            `a.fitem${isRead ? '.read' : ''}`,
            { href: it.link || undefined, title: it.title, onclick: (e: MouseEvent) => (ctx.preview ? e.preventDefault() : markRead(it)), onauxclick: () => markRead(it) },
            h('span.fdot'),
            h('span.fbody', h('span.ft', it.title), s().look === 'cards' && it.summary ? h('span.fs', it.summary) : null, h('span.wk-sub.fm', meta))
          )
          return a
        }),
        errors.length ? h('div.wk-sub.warn', errors.join(' · ')) : null
      )
    )
  }

  const load = async () => {
    const feeds = s().feeds.filter((f) => f.url)
    if (ctx.preview) {
      const t = Date.now()
      items = [
        { id: '1', title: 'A new kind of battery stores heat in sand', link: 'https://example.com/1', date: t - 40 * 60_000, summary: 'Engineers say the approach could carry homes through winter on summer sunshine.', source: 'Tech' },
        { id: '2', title: 'The quiet comeback of the fountain pen', link: 'https://example.com/2', date: t - 3 * 3600_000, summary: 'Sales are up, and not just among collectors.', source: 'Culture' },
        { id: '3', title: 'How a 1970s map still guides city buses', link: 'https://example.com/3', date: t - 26 * 3600_000, summary: '', source: 'Cities' }
      ]
      return draw()
    }
    if (!feeds.length) {
      items = []
      root.replaceChildren()
      ctx.state.empty('Add a feed address in this widget’s settings')
      return
    }
    const lists: FeedItem[][] = []
    const errs: string[] = []
    let oldest = 0
    for (const f of feeds) {
      try {
        const r = await ctx.fetch(f.url, { ttl: 10 * 60_000, maxBytes: 4_000_000, headers: { accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*;q=0.5' } })
        if (r.stale) oldest = oldest ? Math.min(oldest, r.fetchedAt) : r.fetchedAt
        lists.push(parseFeed(r.text, f.url, f.name).items)
      } catch (err) {
        const name = f.name || host(f.url)
        errs.push(`${name}: ${err instanceof WidgetFetchError || err instanceof Error ? err.message : 'couldn’t read it'}`)
      }
    }
    items = mergeFeeds(lists, s().count)
    errors = errs
    ctx.state.ready()
    draw()
    if (oldest) ctx.state.offline(oldest)
    if (errs.length === feeds.length) throw new Error(errs[0])
  }

  const start = () => ctx.refresh(load, { every: (Number(s().every) || 30) * 60_000 })
  let stop = () => {}
  if (ctx.preview || ctx.private) {
    if (ctx.private) {
      ctx.state.empty('Hidden in private windows')
      return {}
    }
    void load()
    return { update: draw }
  }
  void ctx.data.get<Data>().then((d) => {
    read = new Set(Array.isArray(d?.read) ? d!.read : [])
    stop = start()
  })
  ctx.data.watch<Data>((d) => {
    if (Array.isArray(d?.read)) {
      read = new Set(d.read)
      draw()
    }
  })
  return {
    update: () => {
      stop()
      stop = start()
    }
  }
}
