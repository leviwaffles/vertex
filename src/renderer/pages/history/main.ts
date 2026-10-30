// History: searchable, grouped by day, with delete and clear.
import { vx } from '../../common/vx'
import { bootTheme } from '../../common/theme'
import { h, clear, debounce } from '../../common/dom'
import { icons } from '../../common/icons'
import { faviconEl } from '../../common/favicon'
import { dayLabel, pageHeader } from '../../common/pagekit'
import type { HistoryEntry } from '@shared/types'
import { displayUrl } from '@shared/url'

const app = document.getElementById('app')!

async function main(): Promise<void> {
  let theme!: Parameters<typeof pageHeader>[1]
  const st = await bootTheme((_s, t) => (theme = t))
  let entries: HistoryEntry[] = []
  const icons_: Record<string, string> = {}
  let query = ''
  let done = false
  const selected = new Set<number>()

  const search = h('input.input', { placeholder: 'Search history', type: 'search', 'aria-label': 'Search history' }) as HTMLInputElement
  const list = h('div')
  const delBtn = h('button.btn.small', { disabled: true, onclick: async () => {
    await vx.invoke('history.delete', [...selected])
    entries = entries.filter((e) => !selected.has(e.id))
    selected.clear()
    render()
  } }, h('span', { html: icons.trash, style: 'width:14px;display:grid' }), 'Delete selected') as HTMLButtonElement
  const range = h('select.input', h('option', { value: '3600000' }, 'Last hour'), h('option', { value: '86400000' }, 'Last 24 hours'), h('option', { value: '604800000' }, 'Last 7 days'), h('option', { value: '0' }, 'All time')) as HTMLSelectElement
  const clearBtn = h('button.btn.small.danger', { onclick: async () => {
    if (!confirm(`Clear history from ${range.selectedOptions[0].text.toLowerCase()}?`)) return
    const since = range.value === '0' ? 0 : Date.now() - Number(range.value)
    await vx.invoke('history.clear', since)
    await load(true)
  } }, 'Clear')
  app.append(
    h('div.page', pageHeader('History', theme, h('div.search-box', h('span', { html: icons.search }), search)), h('div.toolbar-row', delBtn, h('div.grow'), range, clearBtn), list)
  )

  async function load(reset: boolean): Promise<void> {
    if (reset) {
      entries = []
      done = false
    }
    const before = entries.length ? entries[entries.length - 1].visitedAt : undefined
    const more = await vx.invoke('history.query', query, before)
    if (more.length < 300) done = true
    entries = entries.concat(more)
    const need = [...new Set(more.map((e) => e.url))].filter((u) => !(u in icons_))
    if (need.length) Object.assign(icons_, await vx.invoke('favicon.get', need))
    render()
  }

  function render(): void {
    clear(list)
    delBtn.disabled = !selected.size
    if (!entries.length) {
      list.append(h('div.empty-state', query ? 'No matching pages' : 'Pages you visit will show up here'))
      return
    }
    let day = ''
    let group: HTMLElement | null = null
    for (const e of entries) {
      const d = dayLabel(e.visitedAt)
      if (d !== day) {
        day = d
        group = h('div.list')
        list.append(h('section.section', h('h2', d), group))
      }
      const cb = h('input.check', { type: 'checkbox', checked: selected.has(e.id), 'aria-label': 'Select', onchange: (ev: Event) => {
        if ((ev.target as HTMLInputElement).checked) selected.add(e.id)
        else selected.delete(e.id)
        delBtn.disabled = !selected.size
      } })
      group!.append(
        h(
          'div.li',
          cb,
          h('span.time', new Date(e.visitedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })),
          faviconEl(e.url, icons_[e.url], st.settings, theme.accents.roles.siteIcons),
          h('a.main', { href: e.url, title: e.url }, h('div.t', e.title || displayUrl(e.url)), h('div.s', displayUrl(e.url))),
          h('div.acts', h('button.icon-btn', { title: 'Remove from history', html: icons.trash, onclick: async () => {
            await vx.invoke('history.delete', [e.id])
            entries = entries.filter((x) => x.id !== e.id)
            render()
          } }))
        )
      )
    }
    if (!done) list.append(h('div', { style: 'text-align:center;margin-top:16px' }, h('button.btn', { onclick: () => load(false) }, 'Load more')))
  }

  search.addEventListener('input', debounce(() => {
    query = search.value
    void load(true)
  }, 150))
  await load(true)
  search.focus()
}

void main()
