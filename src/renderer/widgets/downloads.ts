// Downloads: recent downloads with live progress; click to open, or show in the folder. Polls quickly
// only while something is downloading.
import { h } from '../common/dom'
import { icons } from '../common/icons'
import type { DownloadItemState } from '@shared/types'
import type { WidgetContext, WidgetHandle } from './api'
import './styles/browser.css'

type S = { count: number }

const mb = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`)

const SAMPLE = [
  { id: 'a', filename: 'report-final.pdf', state: 'completed', receivedBytes: 2_400_000, totalBytes: 2_400_000 },
  { id: 'b', filename: 'photos.zip', state: 'progressing', receivedBytes: 61_000_000, totalBytes: 140_000_000 }
] as unknown as DownloadItemState[]

export function mount(ctx: WidgetContext): WidgetHandle {
  const list = h('div.wdl.wk-list', { role: 'list' })
  ctx.el.append(list)
  let items: DownloadItemState[] = []
  let fast: (() => void) | null = null

  const draw = () => {
    const s = ctx.settings as S
    const shown = items.slice(0, s.count)
    if (!shown.length) {
      list.replaceChildren()
      ctx.state.empty('No downloads yet')
      return
    }
    ctx.state.ready()
    list.replaceChildren(
      ...shown.map((d) => {
        const total = d.totalBytes || 0
        const pct = total ? Math.min(100, (d.receivedBytes / total) * 100) : 0
        const live = d.state === 'progressing' || d.state === 'paused'
        const sub = live ? `${mb(d.receivedBytes)}${total ? ` of ${mb(total)}` : ''}${d.state === 'paused' ? ' · paused' : ''}` : d.state === 'completed' ? mb(d.receivedBytes || total) : d.state === 'cancelled' ? 'Cancelled' : 'Failed'
        return h(
          `div.dl.${d.state}`,
          { role: 'listitem' },
          h(
            'button.wk-row',
            { type: 'button', disabled: d.state !== 'completed', title: d.state === 'completed' ? 'Open' : '', onclick: () => void ctx.sys('downloads.open', d.id, 'open') },
            h('span.fi', { html: icons.file }),
            h('span.t', d.filename),
            h('span.s', sub)
          ),
          d.state === 'completed' ? h('button.wk-icon', { type: 'button', 'aria-label': 'Show in folder', title: 'Show in folder', html: icons.folder, onclick: () => void ctx.sys('downloads.open', d.id, 'show') }) : null,
          live ? h('div.pbar', h('div.fill', { style: `width:${pct.toFixed(1)}%` })) : null
        )
      })
    )
  }

  const load = async () => {
    if (ctx.preview) {
      items = SAMPLE
      return draw()
    }
    if (!(await ctx.permission('history'))) {
      ctx.state.empty('Downloads needs to read your download list', { label: 'Allow', run: () => void load() })
      return
    }
    items = await ctx.sys<DownloadItemState[]>('downloads.list')
    draw()
    const busy = items.some((d) => d.state === 'progressing')
    if (busy && !fast) fast = ctx.every(1000, () => void load().catch(() => {}), { immediate: false })
    if (!busy && fast) {
      fast()
      fast = null
    }
  }
  void load().catch(() => ctx.state.error('Couldn’t read your downloads', () => void load()))
  ctx.every(10_000, () => void load().catch(() => {}), { immediate: false })
  return { update: draw, show: () => void load().catch(() => {}) }
}
