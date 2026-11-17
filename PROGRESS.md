# Widget platform — progress

Read this first when resuming. Design: `WIDGETS.md`. Stages are done strictly in order.

## Status

| Stage | State |
| --- | --- |
| 0 Read codebase, design | done |
| 1 Framework, layout engine, migration | done |
| 2 Edit mode, gallery, settings, style, undo, multi-select | done |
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

- Edit mode is off in private windows (personal widgets are hidden there, so the layout would be edited half-blind). The right-click menu still works.
- Narrow windows (<760 px) halve every widget's width. Editing at that width now saves a hand-placed narrow layout; Stage 3 adds a way to preview and edit each width without resizing the window.
- Off-screen test windows won't shrink below ~860 px; narrow layout is checked with device emulation on the tab instead.


## Stage 1 — done (2026-11-13)

- Board runtime (`newtab/runtime/`): runtime, host (error boundary, states, lazy mount), scheduler, bus, registry; pure layout engine and model in `src/shared/widgets/`.
- `boards.json` in main with rolling backups and migration from the old `settings.newTab`; per-widget data in `widget-data/`.
- The 7 old widgets are now modules in `src/renderer/widgets/`. The migrated board looks the same as the old page.
- Settings › New Tab edits the widget globals (name, 24h, units, week start).
- Checks: lint, typecheck, 98 unit tests, build. Off-screen screenshots (light, dark, narrow 600 px via emulation), notes kept across restart, no console errors.
- Perf after: ~129 ms warm (122–138), 152–155 ms cold; new tab renderer ~113 MB; app ~907 MB. Same as baseline within noise.
- "Group" for a multi-selection arrives with the Group / Stack building blocks in Stage 6. "Customize" in the command palette arrives in Stage 9 (Ctrl+E, right-click and the corner button work now).
- Right-click on a link, a text field or selected text keeps the normal browser menu (open in new tab, copy, paste). Anywhere else on a widget opens the widget menu.
- "Move to board" clears undo history, since undoing half of a two-board change would duplicate the widget.
- The editor ships inside the new tab bundle (116 KB total). It made no measurable difference to open time; Stage 10 can split it out if needed.

## Stage 2 — done (2026-11-14)

- Edit mode: Ctrl+E, right-click on empty space, or the Customize button that appears when you hover the bottom-right corner. Grid dots, dashed outlines, handles on every edge and corner, a per-widget toolbar (settings, style, duplicate, lock, remove) and an edit bar (add, undo, redo, align, distribute, lock board, done).
- Drag to move, with a ghost for the drop spot, live push (or swap) of other widgets, alignment guides with crossing dots, and auto-scroll that adds rows past the bottom. Freeform boards place by pixel and snap to other widgets' edges and centers.
- Multi-select: Shift+click and marquee; move, align (6 ways), distribute, duplicate, restyle and delete together.
- Keyboard: arrows move, Shift+arrows resize, Delete, Enter opens settings, Esc, Ctrl+A/C/X/V/D/Z/Shift+Z/Y. Main hands these keys to the page only while it is in edit mode.
- Gallery drawer: search, categories, live previews from the real widget code (lazy), permissions listed, click Add or drag onto the board; single-instance widgets show "On board".
- Settings tab generated from each widget's schema (every field type, showIf, list editor); Style tab with surface, accent, radius, padding, border, elevation, opacity (each inherit or custom), title, text size, alignment, hover-only, readability; copy/paste style, apply to all, presets.
- Global style defaults in Settings › New Tab; open new tabs restyle live.
- Right-click menu on any widget at any time: Settings, Style, Duplicate, Move to board, Lock, Remove. Removing shows an Undo toast; Ctrl+Z also works outside edit mode.
- Undo/redo: 100 steps of whole-board snapshots; quick repeats of one per-target edit (typing, sliders, nudges) merge into one step.
- Checks: lint, typecheck, 109 unit tests, build; 25 off-screen interaction checks with real pointer and keyboard input, plus guides and Settings checks; no console errors. Perf: ~122 ms warm (116–133), 129–133 ms cold, page ~112 MB (baseline ~125 ms, ~111 MB).

## Stage 3 — in progress (resume point, 2026-11-17)

Code is written and passes typecheck, lint and unit tests (123). The off-screen e2e script board-s3.cjs passed 42/42 just before the last two fixes. The Stage 2 script board-edit.cjs passed 25/25.
- Shared: collection.ts (boardsFor, pickBoard with last/fixed/schedule, importBoards with fresh ids and no approval), sharecode.ts (VXB1- codes), starters.ts (six starters, offered once their widgets exist: Minimal and Launcher now), resolveOverlaps, cleanBgPartial, and themes carrying board/widgetStyle.
- Main: board.add/duplicate/remove/order/export/import/importRaw, openOn in board.meta, and boards plus widget data in the settings backup and restore.
- Page:
  - runtime switching, Alt+1–9, dots, per-board palette (setThemeAdjust) and background;
  - background modes fixed/scroll/parallax (fall back to fixed past 30000/dpr px);
  - pinned widgets (class w-pinned), snap points, scale to fit (0.35 floor, still scrolls below it);
  - remember scroll, edge fades, back-to-top, idle scrollbar;
  - Boards panel; width preview (Auto/Narrow/Normal/Wide) with reset; edit bar clearance of 72px.
- Settings: Boards group (open-on) under New Tab; "Board and widget style" on custom themes.
- Fixed: auto-scroll loops doubling every frame; garbled Settings punctuation (commit 5608737).

Still to do:
- Rebuild, then re-run board-s3.cjs and board-edit.cjs (after the w-pinned rename and halo layer change).
- Look at the s3-*.png screenshots, including dark mode.
- Run perf-newtab.cjs.
- Update the status table and the Known issues. Starters Student/Focus/Dashboard/Studio appear when their widgets land. Pinned widgets are clamped into the window.
- Commit, then give the Stage 3 summary.
