// Media controls: what's playing in your tabs (read by main from each page's <video>/<audio>
// elements, see main/widgets/media.ts), with play/pause, skip back/forward, mute and jump-to-tab.
// Checks every 2 seconds while showing. Limits are listed in the widget's info.
import { h } from '../common/dom'
import { icons } from '../common/icons'
import { faviconEl } from '../common/favicon'
import type { WidgetContext, WidgetHandle } from './api'
import { clockText } from './lib-time'
import { host } from './lib-ui'
import './styles/tools.css'

type S = { skip: '5' | '10' | '30' }
interface Item {
  tabId: number
  title: string
  url: string
  favicon?: string
  playing: boolean
  audible: boolean
  muted: boolean
  time: number
  duration: number
  kind: 'video' | 'audio'
}

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wmedia')
  ctx.el.append(root)
  let items: Item[] = []
  let allowed = false
  const s = () => ctx.settings as S

  const act = async (it: Item, a: 'toggle' | 'seek' | 'mute' | 'focus', arg = 0) => {
    if (ctx.preview) return
    await ctx.sys('media.act', it.tabId, a, arg).catch(() => false)
    void poll()
  }

  const draw = () => {
    if (!items.length) {
      root.replaceChildren()
      ctx.state.empty('Nothing playing in your tabs')
      return
    }
    ctx.state.ready()
    const app = ctx.appSettings()
    const color = ctx.theme().accents.roles.siteIcons
    const skip = Number(s().skip)
    root.replaceChildren(
      ...items.slice(0, 4).map((it) =>
        h(
          `div.mitem${it.playing ? '.playing' : ''}`,
          h(
            'button.mtitle',
            { type: 'button', title: 'Go to the tab', onclick: () => void act(it, 'focus') },
            faviconEl(it.url, it.favicon, app, color, 16),
            h('span.t', it.title),
            h('span.wk-sub', host(it.url))
          ),
          it.duration ? h('div.mprog', { title: `${clockText(it.time * 1000)} / ${clockText(it.duration * 1000)}` }, h('i', { style: `width:${Math.min(100, (it.time / it.duration) * 100).toFixed(1)}%` })) : null,
          h(
            'div.mbtns',
            h('button.wk-icon', { type: 'button', title: `Back ${skip} s`, 'aria-label': `Back ${skip} seconds`, onclick: () => void act(it, 'seek', -skip) }, `−${skip}`),
            h('button.wk-icon.mplay', { type: 'button', title: it.playing ? 'Pause' : 'Play', 'aria-label': it.playing ? 'Pause' : 'Play', html: it.playing ? icons.pause : icons.play, onclick: () => void act(it, 'toggle') }),
            h('button.wk-icon', { type: 'button', title: `Forward ${skip} s`, 'aria-label': `Forward ${skip} seconds`, onclick: () => void act(it, 'seek', skip) }, `+${skip}`),
            h('button.wk-icon', { type: 'button', title: it.muted ? 'Unmute tab' : 'Mute tab', 'aria-label': it.muted ? 'Unmute tab' : 'Mute tab', html: it.muted ? icons.mute : icons.volume, onclick: () => void act(it, 'mute') })
          )
        )
      )
    )
  }

  const poll = async () => {
    if (ctx.preview) {
      items = [{ tabId: 1, title: 'Lo-fi beats to study to', url: 'https://www.example.com/watch', playing: true, audible: true, muted: false, time: 754, duration: 3600, kind: 'video' }]
      return draw()
    }
    if (!allowed) return
    items = await ctx.sys<Item[]>('media.list').catch(() => [])
    draw()
  }
  if (ctx.preview) void poll()
  else
    void ctx.permission('tabs').then((ok) => {
      allowed = ok
      if (!ok) return ctx.state.empty('Media controls need to see your tabs', { label: 'Allow', run: () => void ctx.permission('tabs').then((y) => ((allowed = y), void poll())) })
      ctx.every(2000, () => void poll(), { immediate: true })
    })
  return { update: draw }
}
