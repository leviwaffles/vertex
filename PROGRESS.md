# Widget platform — progress

Read this first when resuming. Design: `WIDGETS.md`. Stages are done strictly in order.

## Status

| Stage | State |
| --- | --- |
| 0 Read codebase, design | done |
| 1 Framework, layout engine, migration | done |
| 2 Edit mode, gallery, settings, style, undo, multi-select | not started |
| 3 Boards, responsive, workspaces, themes, export/import, starters | not started |
| 4 Data layer: fetch, permissions, scheduler, storage, sandbox | not started |
| 5 Widgets: Time + Browser | not started |
| 6 Widgets: Focus/Productivity + Building blocks | not started |
| 7 Widgets: Info + Tools | not started |
| 8 Widgets: Custom data, Custom code, Embed, AI, Fun | not started |
| 9 Palette actions, board overlay, notifications, peek | not started |
| 10 Performance, accessibility, security review, e2e, docs | not started |

## Baseline (before any widget work, dev build, off-screen, 2 runs × 5 warm opens)

- New tab open → widgets painted: **~125 ms** warm (121–130), 143–153 ms cold.
- New tab renderer memory: **~111 MB** working set. Whole app (all processes): ~903 MB.
- Measured with `perf-newtab.cjs` (opens a tab via `tab.new`, waits for the first widget element).

## Decisions

- Boards live in their own `boards.json` (not settings.json): they change often and can be large; settings backups include them.
- Notes text moves from `settings.newTab.notes` to the Notes widget's data file.
- Accent role `widgets` becomes `widgetPrimary`; `widgetData` and `widgetHighlight` are added.
- Shortcuts: Ctrl+Alt+1–9 keep switching workspaces; boards use **Alt+1–9 while a new tab is focused** (your choice).
- Search widget: suggestions from history/bookmarks/tabs; engine suggestions are a per-widget opt-in, off by default (your choice).
- Libraries approved: ical.js (MPL-2.0) for ICS feeds, qrcode (MIT). Sun/moon math written in-house.
- In edit mode, the new tab receives Ctrl+C/V/D/Z instead of Vertex's global shortcuts (Ctrl+D is normally "bookmark").

## Known issues / open questions

- Until Stage 2 there is no way to add, remove or move widgets on the page (the old Customize button and the Settings toggles are gone; Stage 2 brings edit mode and the gallery).
- Narrow windows (<760 px) halve every widget's width, so wide widgets like Pinned get cramped. Per-breakpoint overrides (Stage 2/3 editing) fix this per board.
- Off-screen test windows won't shrink below ~860 px; narrow layout is checked with device emulation on the tab instead.


## Stage 1 — done (2026-11-13)

- Board runtime (`newtab/runtime/`): runtime, host (error boundary, states, lazy mount), scheduler, bus, registry; pure layout engine and model in `src/shared/widgets/`.
- `boards.json` in main with rolling backups and migration from the old `settings.newTab`; per-widget data in `widget-data/`.
- The 7 old widgets are now modules in `src/renderer/widgets/`. The migrated board looks the same as the old page.
- Settings › New Tab edits the widget globals (name, 24h, units, week start).
- Checks: lint, typecheck, 98 unit tests, build. Off-screen screenshots (light, dark, narrow 600 px via emulation), notes kept across restart, no console errors.
- Perf after: ~129 ms warm (122–138), 152–155 ms cold; new tab renderer ~113 MB; app ~907 MB. Same as baseline within noise.
