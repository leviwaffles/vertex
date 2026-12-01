# Vertex widget platform — architecture

The new tab page becomes a **board**: any number of widgets, placed and sized freely, each restyled on its own, with several boards per workspace. This file is the design; `PROGRESS.md` tracks what's built; `WIDGETS-GUIDE.md` explains how to add a widget.

## What exists today (and is replaced or reused)

| Today | Becomes |
| --- | --- |
| `src/renderer/pages/newtab/main.ts`: 7 hard-coded widgets (search, pinned, clock, notes, recently closed, greeting, logo) on a fixed 12-column grid, row height 72 px | The board runtime; the 7 widgets become catalog widgets, migrated automatically |
| Layout in `settings.newTab.widgets` (`{id, enabled, x, y, w, h}`), notes text in `settings.newTab.notes`, clock style / 24h / greeting in `settings.newTab` | `boards.json` (versioned, own file); notes text moves to that widget's data file; the old fields stay readable for migration and are no longer written |
| Pinned sites per workspace in `settings.workspaces[].pinned` | Still the source for the Pinned sites widget's "workspace" list (shared with the rest of Vertex); per-instance custom lists/folders live in widget data |
| `BackgroundRenderer` (geometric generator) | Reused for board backgrounds (fixed / scroll-with-content / parallax), the Constellation widget and gallery previews |
| Theme engine: `--a-<role>` CSS variables from `ACCENT_ROLES` | Three new roles: `widgetPrimary`, `widgetData`, `widgetHighlight` (the old `widgets` role migrates to `widgetPrimary`) |
| `JsonStore` atomic writes, `readJson` corrupt-file backup | Reused; boards add rolling backups |
| IPC router with per-sender allow-lists (`src/shared/ipc.ts`) | New `board.*`, `wdata.*`, `wfetch`, `wperm.*`, `wsys.*` methods, newtab-only, every argument validated |
| Command palette, Settings search index, shortcuts | Extended (add widget, switch board, quick capture, edit board) |

## Data model (`src/shared/widgets/model.ts`)

```ts
BoardsDoc {                       // userData/boards.json, schema version + migrations
  version: number
  boards: Board[]
  openOn: { mode: 'last' | 'fixed' | 'schedule'; boardId?: string; schedule?: { from: 'HH:MM'; boardId: string }[] }
  lastBoard: Record<workspaceId, boardId>
  styleDefaults: WidgetStyle      // global widget defaults (Settings › New Tab)
  stylePresets: { id, name, style: WidgetStyle }[]
}
Board {
  id, name, workspaces: string[] | 'all'
  mode: 'grid' | 'freeform'
  grid: { cols: number; row: number /* px */; gap: number }
  collision: 'push' | 'swap' | 'overlap'     // overlap only in freeform
  compact: boolean
  align: 'top' | 'center'; maxWidth: number; margin: number
  fit: 'scroll' | 'fit'; snapScroll: boolean; rememberScroll: boolean
  background: { mode: 'fixed' | 'scroll' | 'parallax'; settings?: Partial<BackgroundSettings> }
  paletteId?: string
  locked: boolean
  widgets: WidgetInstance[]
}
WidgetInstance {
  id, type
  rect: Rect                       // grid units in grid mode, px in freeform; the "normal" layout
  layouts?: { narrow?: Rect; wide?: Rect }   // only when edited at that width; otherwise derived
  z: number; locked?: boolean; pinned?: boolean /* stays on screen while the board scrolls */
  settings: Record<string, unknown> // validated against the type's schema
  style: WidgetStyle                // every field optional = inherit
  glass?: GlassOverrides           // Liquid Glass keys this widget overrides (src/shared/glass.ts)
  children?: string[]               // Group / Stack members
  approved?: boolean                // imported custom code stays off until approved
}
```

Per-instance data (notes text, to-dos, high scores, doodles…) lives in `userData/widget-data/<instanceId>.json`, separate from layout, so a layout export can include or omit data.

Shared "widget globals" live in `settings.widgetGlobals` (name, location {label, lat, lon, timezone}, units, 24h, week start) so the existing settings store, broadcast and Settings search handle them.

## Layout engine (`src/shared/widgets/layout.ts`, pure, unit-tested)

- Grid: collision test, **push** (move colliders down, cascading), **swap**, **compact** (float up), clamp to columns and min/max size.
- Freeform: px rects, optional snap, z-order (bring forward / send back), overlap allowed.
- Breakpoints: `narrow` < 760 px ≤ `normal` < 1500 px ≤ `wide`. Columns scale with the breakpoint (narrow = half). A derived layout keeps reading order (sort by y, x), scales x/w, then compacts. An explicit per-breakpoint rect wins.
- Pinned widgets get a non-overlapping strip at the top of the viewport.
- Alignment guides: edges and centers of other widgets within a snap distance; the crossing points become the guide dots.
- Undo/redo: a bounded stack (100) of board snapshots, structural-shared; every layout and style change goes through it.

## Runtime (`src/renderer/pages/newtab/` + `src/renderer/widgets/`)

- **Registry** (`src/shared/widgets/catalog.ts`): metadata only — id, name, description, category, icon, default/min/max size, settings schema, permissions, refresh, `multi`. Main reads the same file for permission and fetch-allowlist checks.
- **Code** for each type is a separate module `src/renderer/widgets/<type>.ts`, loaded with dynamic `import()` (Vite splits each into its own chunk) only when an instance is near the viewport or the gallery shows its preview.
- **Widget API** given to `mount(ctx)`: root element, settings (live), per-instance data store (get/set/subscribe, persisted through main), `fetch` (through the main fetch service), `every(ms, fn)` / `onTick` from the shared scheduler, typed event bus, globals, theme, size class, state helpers (`loading` / `empty` / `offline(updatedAt)` / `error`), permission requests. Returns `{ update?, resize?, show?, hide?, unmount? }`.
- **Host**: frame, title, style variables, container-query size classes (`tiny` / `small` / `medium` / `large` from `@container`), skeletons, error boundary (a thrown error or failed import shows a calm card with Reload / Remove).
- **Scheduler**: one `requestAnimationFrame` + one 1-second-aligned timer for the whole page; widgets subscribe. Paused when the tab is hidden, the window minimized, or the widget scrolled out of view (IntersectionObserver).
- **Bus**: small typed pub/sub (`deadlines:changed`, `agenda:events`, `countdown:create`…), backed by the data store so it survives reloads.
- **Live sync**: main broadcasts `boards` changes; every open new tab re-renders the diff.

## Edit mode

Customize button (hover, bottom-right), right-click on empty space, Ctrl+E, or the palette. Grid dots fade in; widgets get handles (all edges and corners) and a toolbar (settings, style, duplicate, lock, remove). Gallery drawer: search, categories, live previews in the real theme, drag onto the board or click to place. Settings and Style panels are generated from the schema and preview live. Selection: click, Shift+click, marquee; align, distribute, duplicate, group, restyle, delete together; Ctrl+C / V / D across boards; Ctrl+Z / Ctrl+Shift+Z. While edit mode is on, Vertex's global shortcuts that collide (Ctrl+D bookmark, Ctrl+C/V) are handed to the page.

## Data layer (main process, `src/main/widgets/`)

- `boards.ts`: `boards.json` store, schema validation, migrations, rolling backups (`boards.json.1…5`, hourly at most), corrupt-file recovery from the newest good backup, broadcast.
- `wdata.ts`: per-instance data files, size cap per instance, deletion when a widget is removed (kept until the undo window closes).
- `fetch.ts`: the **only** network path for widgets. Per-widget-type host allowlist from the catalog; user-typed URLs (feeds, ICS, custom data, embed) allowed per instance. HTTPS only, DNS-resolved private/loopback/link-local addresses blocked (checked at connect time, so DNS rebinding can't bypass it) unless the user allowed that host, timeouts, response size caps, TTL cache, de-duplication of identical in-flight requests, per-host rate limit with backoff, no cookies or credentials.
- `permissions.ts`: per widget type — `network`, `tabs`, `history`, `system`, `microphone`, `notifications`, `tracking`. Sensitive ones ask once (Vertex prompt), remembered in settings, revocable in Settings.
- `system.ts`, `tracking.ts` (foreground time per domain for Receipt/Usage, local only, never in private windows, off switch), `media.ts`, `notify.ts`.

## Sandbox (`vertex://widgetbox/`)

Custom code and Embed run in iframes. Custom code: `sandbox="allow-scripts"` (no same-origin → opaque origin), its own page with a strict CSP (`connect-src 'none'`, no frames), no preload, no IPC; it talks to the board only through a validated `postMessage` protocol (theme, storage get/set, proxied fetch to declared hosts, resize/theme events). Embed: the target site in its own origin, sandboxed, with a friendly message when the site refuses framing (`X-Frame-Options` / `frame-ancestors`, detected from the response headers).

## Security rules held throughout

contextIsolation on, nodeIntegration off, sandboxed renderers, every IPC method allow-listed to the newtab sender and argument-validated, remote text sanitized with DOMPurify, no unsanitized HTML, API keys in `safeStorage` and excluded from exports, imported boards validated against the schema, imported custom code disabled until approved, private windows get a reduced board and record nothing.

## Known limits of the design (honest notes)

- First-party widgets share one renderer (the new tab). Main enforces each widget type's declared permissions and hosts, but a bug that ran attacker code *inside* the new tab page could act as any first-party widget. Real isolation is for the two places untrusted code exists: Custom code and Embed.
- Media controls: Chromium gives no cross-page media-session control API. Vertex reads what's playing (audible tabs + the page's `mediaSession` metadata) and can play/pause any `<video>`/`<audio>`; next/previous only work where the site responds to standard media keys.
- System monitor network rates need Windows performance counters (Node has no API); a small background reader runs only while that widget is visible.

## File plan

```
src/shared/widgets/model.ts      types, defaults, validation, migrations (old newTab → board)
src/shared/widgets/layout.ts     layout engine
src/shared/widgets/history.ts    undo/redo
src/shared/widgets/schema.ts     settings schema types + value validation
src/shared/widgets/catalog.ts    metadata for every widget type
src/main/widgets/*.ts            boards store, widget data, fetch, permissions, system, tracking, media, notify
src/renderer/pages/newtab/       runtime: main, board, host, scheduler, bus, scroll, edit/*
src/renderer/widgets/<type>.ts   one module per widget type (lazy)
src/renderer/sandbox/            vertex://widgetbox runner
scripts/new-widget.mjs           npm run new-widget <name>
tests/unit/widgets-*.test.ts     engine, schema, fetch, sandbox protocol
tests/e2e/board.spec.ts          Playwright, off-screen
```
