# Adding a widget

How to add a widget type to Vertex's new tab. The design behind it is in `WIDGETS.md`.

A widget is three things:

| What | Where |
| --- | --- |
| A catalog entry: name, sizes, settings, permissions | `src/shared/widgets/catalog*.ts` |
| A module with `mount(ctx)` | `src/renderer/widgets/<type>.ts` |
| Its styles, scoped to the widget's own root class | `src/renderer/widgets/styles/<group>.css` |

The file name must be the catalog `type`. Sizes are in cells and must be Fibonacci numbers (1, 2, 3, 5, 8, 13); a unit test checks it. The board is 13 columns of 55 px rows. There is nothing else to register: the gallery, the settings form, the command palette ("Add widget: …") and validation all come from the catalog entry.

## 1. The catalog entry

Put it in the catalog file for its group and add it to that file's exported list.

```ts
const water: WidgetDef = {
  type: 'water',
  name: 'Water',
  description: 'Count glasses of water today.',
  category: 'focus',
  icon: 'check',                       // a name in src/renderer/common/icons.ts
  size: { default: { w: 3, h: 2 }, min: { w: 2, h: 1 }, max: { w: 8, h: 5 } }, // cells: Fibonacci numbers only
  settings: [
    { key: 'goal', label: 'Glasses a day', type: 'number', default: 8, min: 1, max: 20 },
    { key: 'name', label: 'Unit', type: 'text', default: 'glasses', max: 20 }
  ],
  permissions: [],
  refresh: 0,
  multi: true,
  personal: true                       // shows personal data: hidden in private windows
}
```

Settings are always validated against this schema (a broken or imported board can't hand you a wrong type), and the form is generated from it. Field types: `text`, `textarea`, `number`, `slider`, `toggle`, `select`, `accent`, `color`, `list`, `file`, `folder`, `url`, `secret`, `date`, `code`. `showIf` hides a field until another has a given value.

## 2. The module

```ts
import { h } from '../common/dom'
import type { WidgetContext, WidgetHandle } from './api'
import './styles/focus.css'

type S = { goal: number; name: string }
type Data = { day: string; n: number }

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wwater')
  ctx.el.append(root)
  let data: Data = { day: '', n: 0 }
  const today = () => new Date().toDateString()

  const draw = () => {
    const s = ctx.settings as S
    const n = data.day === today() ? data.n : 0
    root.replaceChildren(
      h('div.wk-big', String(n)),
      h('div.wk-sub', `of ${s.goal} ${s.name}`),
      h('button.wk-btn.primary', { type: 'button', onclick: () => {
        data = { day: today(), n: n + 1 }
        ctx.data.set(data)
        draw()
      } }, 'Add one')
    )
  }

  if (ctx.preview) data = { day: today(), n: 3 } // sample content for the gallery
  else void ctx.data.get<Data>().then((d) => { if (d && typeof d.n === 'number') data = d; draw() })
  ctx.data.watch<Data>((d) => { data = d; draw() }) // another open new tab changed it
  ctx.every(60_000, draw, { align: 'minute' })      // rolls over at midnight
  draw()
  return { update: draw } // settings changed
}
```

The handle may have `update` (settings), `resize(size, box)`, `theme`, `show`, `hide`, `unmount`. Without `update`, the widget is remounted when its settings change.

### Rules

- **Use `ctx`, not globals.** `ctx.every` / `ctx.frame` pause when the widget is scrolled away or the page is hidden. Don't use `setInterval`, `requestAnimationFrame`, `fetch`, `localStorage` or `window.vertex` for anything `ctx` covers.
- **Never put outside text into HTML.** Build DOM with `h()`; text children are text. `html:` is only for Vertex's own icons and SVG you made yourself from numbers. Feed or API HTML goes through `plainText()` (`lib-feed.ts`) or DOMPurify.
- **Check what you load.** `ctx.data.get()` can return anything (imports carry data). Check types before using it.
- **Use the four states**: `ctx.state.loading()`, `.empty(message, action)`, `.offline(when)`, `.error(message, retry)`, then `.ready()`. Skeletons, never spinners.
- **Support previews.** With `ctx.preview` true, show sample content: fetch, permissions and saved data are off.
- Throwing is contained: the widget becomes a small card with Reload and Remove.

## 3. Network

Declare `permissions: ['network']` and either fixed `hosts: ['api.example.com']`, or a `url` field, which allows exactly the host and port of the address the user typed.

```ts
ctx.refresh(async () => {
  const r = await ctx.fetch('https://api.example.com/today', { ttl: 30 * 60_000 })
  draw(r.json())
  if (r.stale) ctx.state.offline(r.fetchedAt)
  else ctx.state.ready()
})
```

The request is made in main: https only, no cookies, redirects re-checked, size and time limits, per-host rate limit. Addresses on this computer or the local network are refused unless the user lists the host in Settings › New Tab › Widget permissions **and** the widget names it. Imported widgets with typed addresses load nothing until the user turns them on.

**Keys**: use a `secret` field, then `ctx.fetch(url, { secret: { name: 'key', header: 'X-API-Key' } })`. Main adds the key; the page can never read it, and it's left out of boards, exports and share codes.

## 4. Browser and system data

`ctx.sys(op, …)` reads tabs, history, downloads, notifications, system info. Declare the permission and ask with `await ctx.permission('tabs')` from a click. To add an operation: add it to `WsysOp` (`src/shared/ipc.ts`) and to `OPS` in `src/main/widgets/system.ts` with the permission it needs, `personal: true` if private windows must get nothing, and checks on every argument.

## 5. Looks

Use the shared pieces (`wk-btn`, `wk-icon`, `wk-input`, `wk-list`, `wk-row`, `wk-sub`, `wk-big`, `wk-num`) and these variables:

| Variable | For |
| --- | --- |
| `--w-accent`, `--w-on-accent` | Fills, bars, dots, and text on them |
| `--w-ink` | Accent-colored **big** text (readable at 3:1) |
| `--w-ink-s` | Accent-colored **small** text (readable at 4.5:1) |
| `--a-widgetData`, `--a-widgetHighlight` | Charts, highlights (`--ink-s-…` for text in them) |
| `--text`, `--text-2`, `--surface`, `--hover`, `--border`, `--radius-sm`, `--dur` | Everything else |

Don't color text with `--w-accent`: pale palettes become unreadable. Don't hard-code white on an accent; use `--w-on-accent` or `--on-accent-1…3`. Use `var(--dur)` for transitions so Reduce motion works.

Every widget must look right at its minimum size. The widget's body is a size container named `w`:

```css
@container w (max-height: 60px) { .wwater .wk-sub { display: none; } }
```

Put container rules **after** the rules they override (same specificity: the later one wins).

## 6. Custom code widgets

Users can also write a widget without touching Vertex (the Custom code widget). It runs in a sandboxed frame with no network; `vertex` gives it `root`, `settings`, `size`, `storage.get/set`, `fetch` (only the sites in its settings), `open(url)` (only right after a click in the widget) and `on('theme' | 'resize' | 'settings', fn)`. Imported code stays off until reviewed.

## 7. Check it

```powershell
npm run typecheck
npm run lint
npm test
npm run test:e2e
```

The e2e tests run off-screen with their own profile. By hand, look at the minimum, default and a large size, in light and dark, with a pale palette, and in a private window.
