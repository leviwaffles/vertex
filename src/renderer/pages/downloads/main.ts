// Downloads manager.
import { vx } from '../../common/vx'
import { bootTheme } from '../../common/theme'
import { h, clear, bytes, relTime } from '../../common/dom'
import { icons } from '../../common/icons'
import { pageHeader } from '../../common/pagekit'
import type { DownloadItemState } from '@shared/types'

const app = document.getElementById('app')!

async function main(): Promise<void> {
  let theme!: Parameters<typeof pageHeader>[1]
  await bootTheme((_s, t) => (theme = t))
  const list = h('div.list')
  app.append(h('div.page', pageHeader('Downloads', theme, h('button.btn.small', { onclick: () => vx.invoke('downloads.act', '', 'clear') }, 'Clear finished')), list))

  const render = (items: DownloadItemState[]) => {
    clear(list)
    if (!items.length) {
      list.replaceWith(list)
      list.append(h('div.empty-state', 'Files you download will appear here'))
      return
    }
    for (const d of items) {
      const pct = d.totalBytes ? (d.receivedBytes / d.totalBytes) * 100 : 0
      const status =
        d.state === 'progressing'
          ? `${bytes(d.receivedBytes)} of ${d.totalBytes ? bytes(d.totalBytes) : '?'}`
          : d.state === 'paused'
            ? `Paused — ${bytes(d.receivedBytes)}`
            : d.state === 'completed'
              ? `${bytes(d.totalBytes || d.receivedBytes)} · ${relTime(d.startedAt)}`
              : d.state === 'cancelled'
                ? 'Cancelled'
                : 'Failed'
      const acts = h('div', { style: 'display:flex;gap:4px' })
      const btn = (label: string, op: 'pause' | 'resume' | 'cancel' | 'open' | 'show' | 'remove', primary = false) =>
        acts.append(h(`button.btn.small${primary ? '.primary' : ''}`, { onclick: () => vx.invoke('downloads.act', d.id, op) }, label))
      if (d.state === 'progressing') {
        btn('Pause', 'pause')
        btn('Cancel', 'cancel')
      } else if (d.state === 'paused') {
        btn('Resume', 'resume', true)
        btn('Cancel', 'cancel')
      } else if (d.state === 'completed') {
        btn('Open', 'open', true)
        btn('Show in folder', 'show')
      }
      acts.append(h('button.icon-btn', { title: 'Remove from list', html: icons.close, onclick: () => vx.invoke('downloads.act', d.id, 'remove') }))
      list.append(
        h(
          'div.li',
          h('span', { html: icons.file, style: 'width:20px;height:20px;color:var(--text-2);display:grid' }),
          h(
            'div.main',
            h('div.t', d.filename),
            h('div.s', status + ' · ' + d.url.replace(/^https?:\/\//, '').slice(0, 80)),
            d.state === 'progressing' || d.state === 'paused'
              ? h('div', { style: 'height:3px;border-radius:3px;background:var(--border);margin-top:6px;overflow:hidden' }, h('div', { style: `height:100%;width:${pct}%;background:var(--a-progress);transition:width 300ms` }))
              : null
          ),
          acts
        )
      )
    }
  }
  render(await vx.invoke('downloads.list'))
  vx.on('downloads', render)
}

void main()
