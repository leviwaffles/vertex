// Custom code: your own HTML, CSS and JavaScript, run in the vertex://widgetbox sandbox (an iframe with
// only allow-scripts: an opaque origin, no cookies, no network of its own, no Vertex APIs). Everything
// it can do goes through a small `vertex` object answered by this widget: theme and accents, its own
// storage, fetch to the sites listed in its settings, opening links, resize and theme events.
//
// Edit the code in this widget's settings: the widget restarts as you type (the live preview). Export
// and import it as one .vxwidget file. Code that arrives in an import (a board file, a share code or a
// .vxwidget) stays off until you review it and turn it on.
import { h } from '../common/dom'
import { icons } from '../common/icons'
import { vx } from '../common/vx'
import { mountBox, type WidgetBox } from '../pages/newtab/runtime/sandbox'
import type { WidgetContext, WidgetHandle } from './api'
import { host } from './lib-ui'
import './styles/custom.css'

type S = { html: string; css: string; js: string; hosts: { url: string }[] }

/** One script for the box: put the HTML and CSS in place, then run your code as an async function. */
export function composeCode(s: Pick<S, 'html' | 'css' | 'js'>): string {
  return [
    `vertex.root.innerHTML = ${JSON.stringify(s.html)};`,
    `{ const st = document.createElement('style'); st.textContent = ${JSON.stringify(s.css)}; document.head.append(st); }`,
    `return (async () => {\n${s.js}\n})();`
  ].join('\n')
}

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wcode')
  ctx.el.append(root)
  let box: WidgetBox | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  const s = () => ctx.settings as S

  const tools = () =>
    h(
      'div.ctools',
      h('button.wk-icon', { type: 'button', title: 'Export as a file', 'aria-label': 'Export this widget as a file', html: icons.download, onclick: () => !ctx.preview && void vx.invoke('wcode.export', ctx.id) }),
      h(
        'button.wk-icon',
        {
          type: 'button',
          title: 'Import a widget file (it replaces this code and stays off until you turn it on)',
          'aria-label': 'Import a widget file',
          html: icons.upload,
          onclick: async () => {
            if (ctx.preview) return
            const r = await vx.invoke('wcode.import', ctx.id)
            if (r.error) showError(r.error)
          }
        }
      )
    )

  const showError = (msg: string) => {
    root.querySelector('.cerr')?.remove()
    root.append(h('div.cerr', { role: 'alert' }, msg))
  }

  const review = () => {
    const dlg = h('dialog.card.w-dialog.creview') as HTMLDialogElement
    const sites = s().hosts.map((x) => x.url).filter(Boolean)
    const close = () => dlg.close()
    dlg.append(
      h(
        'div.add-form',
        h('h3', 'Turn on this imported code?'),
        h('p.wk-sub', 'It runs in a sandbox: it can’t see your tabs, history, cookies, Vertex or other widgets. It can only draw in this widget, keep its own data, and fetch from these sites:'),
        h('div.csites', sites.length ? sites.map((u) => h('div', host(u))) : h('div.wk-sub', 'No sites')),
        h('details', h('summary', 'Show the code'), h('pre.cpre', `<!-- HTML -->\n${s().html}\n\n/* CSS */\n${s().css}\n\n// JavaScript\n${s().js}`)),
        h(
          'div.row',
          h('button.btn', { type: 'button', onclick: close }, 'Keep it off'),
          h(
            'button.btn.primary',
            {
              type: 'button',
              onclick: async () => {
                close()
                await vx.invoke('board.approve', ctx.id)
              }
            },
            'Turn it on'
          )
        )
      )
    )
    dlg.addEventListener('close', () => dlg.remove())
    document.body.append(dlg)
    dlg.showModal()
  }

  const start = () => {
    box?.destroy()
    box = null
    root.querySelector('.cerr')?.remove()
    if (!ctx.preview && !ctx.approved()) {
      root.replaceChildren(
        h('div.coff', h('span.ic', { html: icons.shieldOff }), h('b', 'Imported code is off'), h('div.wk-sub', 'It came from a file, a share code or another board.'), h('button.wk-btn.primary', { type: 'button', onclick: review }, 'Review and turn on')),
        tools()
      )
      ctx.state.ready()
      return
    }
    box = mountBox(ctx, composeCode(s()), { onError: (m) => showError(m) })
    root.replaceChildren(box.el, tools())
    ctx.state.ready()
  }

  start()
  return {
    // Settings changes restart the box after a short pause (typing in the editor is the live preview).
    update: () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(start, 350)
    },
    theme: () => box?.theme(),
    resize: (_s, b) => box?.resize(b.width, b.height),
    unmount: () => {
      if (timer) clearTimeout(timer)
      box?.destroy()
    }
  }
}
