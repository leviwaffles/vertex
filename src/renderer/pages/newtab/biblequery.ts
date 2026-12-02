// "b john 3:16" in the address bar opens the new tab at #bible=<query> (src/shared/url.ts). Hand the query
// to Scripture Search: on this board, or on another board of this workspace that has one.
import { BIBLE_QUERY_HASH } from '@shared/url'
import { CH_BIBLE_QUERY, type BibleQueryPayload } from '../../widgets/channels'
import type { Runtime } from './runtime/runtime'
import { toast } from './edit/ui'

const TYPE = 'biblesearch'

export function initBibleQuery(rt: Runtime): void {
  const take = () => {
    if (!location.hash.startsWith(BIBLE_QUERY_HASH)) return
    let q = ''
    try {
      q = decodeURIComponent(location.hash.slice(BIBLE_QUERY_HASH.length)).trim().slice(0, 200)
    } catch {
      /* a broken address: nothing to search */
    }
    // Reloading the tab shouldn't search again.
    history.replaceState(null, '', location.pathname + location.search)
    if (!q) return
    if (!rt.board.widgets.some((w) => w.type === TYPE)) {
      const other = rt.boards().find((b) => b.widgets.some((w) => w.type === TYPE))
      if (!other) {
        toast('Add Scripture Search to a board to search the Bible from the address bar.')
        return
      }
      rt.switchTo(other.id)
    }
    rt.bus.emit<BibleQueryPayload>(CH_BIBLE_QUERY, { q, at: Date.now() })
  }
  take()
  window.addEventListener('hashchange', take)
}
