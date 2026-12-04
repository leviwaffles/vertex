# Widget platform — progress

Read this first when resuming. Design: `WIDGETS.md`. Stages are done strictly in order.

## Status

| Stage | State |
| --- | --- |
| 0 Read codebase, design | done |
| 1 Framework, layout engine, migration | done |
| 2 Edit mode, gallery, settings, style, undo, multi-select | done |
| 3 Boards, responsive, workspaces, themes, export/import, starters | done |
| 4 Data layer: fetch, permissions, scheduler, storage, sandbox | done |
| 5 Widgets: Time + Browser | done |
| 6 Widgets: Focus/Productivity + Building blocks | done |
| 7 Widgets: Info + Tools | done |
| 8 Widgets: Custom data, Custom code, Embed, AI, Fun | done |
| 9 Palette actions, board overlay, notifications, peek | done |
| 10 Performance, accessibility, security review, e2e, docs | done |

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
- Libraries approved: ical.js (MPL-2.0) for ICS feeds, qrcode (MIT). Sun/moon math written in-house. ical.js 2.2.1 installed in Stage 5; it loads only with the Agenda widget.
- Open-Meteo geocoding (city search for the widget location) checked on 2026-11-18: free, no key.
- In edit mode, the new tab receives Ctrl+C/V/D/Z instead of Vertex's global shortcuts (Ctrl+D is normally "bookmark").

## Known issues / open questions

- The fetch service is tested end to end with a throwaway widget type (Stage 4) and with the Agenda widget against a local HTTPS calendar feed (Stage 5).
- Search's engine suggestions are off by default (they send what you type to the engine); suggestions from history, bookmarks and tabs are on.
- Downloads and Jump back in use the "history" permission; Open tabs uses "tabs"; Browsing receipt and Usage chart use "tracking". Each asks once.
- Jump back in only has thumbnails for pages loaded since Stage 5 (taken a couple of seconds after a page loads, never in private windows).
- Site time is sampled every 5 s (the focused window's active page, skipped when idle for 2 min). It starts only after a widget is allowed to use it.
- System info (`sysinfo.ts`) and media controls (`media.ts`) arrived with their widgets in Stage 7; site time, notifications and focus blocks in Stage 5.
- Custom code (Stage 8) runs in vertex://widgetbox. Its editor is the widget's settings panel (HTML / CSS / JavaScript code boxes); the widget restarts as you type, which is the live preview. There is no separate preview pane.
- The Image widget's folder slideshow copies up to 100 photos (600 MB) into Vertex's data folder; choose the folder again to pick up new photos. Copies no board or board backup names are deleted a minute after start.
- Notes shows HTML typed into a note as text (Markdown only).
- Embed: the new tab may now frame web pages (CSP frame-src https: http:), each in a sandboxed frame without top navigation, downloads or device features; Vertex pages and local files still can't be framed. Sites that refuse framing (X-Frame-Options / frame-ancestors, checked without cookies) get a message and an "Open in a new tab" button. A site that only refuses for signed-in users may still show its own error inside the frame.
- Embedded pages use your normal session (cookies), like the page would in a tab; Embed is "personal", so it's hidden in private windows by default.
- Media controls: only <video>/<audio> in the page itself (not cross-origin iframes, Web Audio-only or seek-locked DRM players); "skip" seeks ±5–30 s because next/previous track can't be reached from outside a page; titles come from the tab; private windows and sleeping tabs are left out; only tabs that played sound in the last 30 minutes are checked.
- Feed cards show no images (the new tab loads nothing from the web directly).
- The Tuner was checked for the microphone gate and pitch math (synthetic tones); not with a real instrument.

- Edit mode is off in private windows (personal widgets are hidden there, so the layout would be edited half-blind). The right-click menu still works.
- Narrow windows (<760 px) go one Fibonacci step down in columns (13 → 8; free-size boards halve) unless the board has a hand-placed narrow layout (edit it with the Narrow preview).
- All six starters are available from Stage 7.
- Pinned widgets are clamped inside the window, so a pinned widget placed far down a long board shows at the bottom edge.
- A board scrolled very far (past ~30000 px / device scale) switches parallax and scroll backgrounds to fixed, a Chromium layer-size limit.
- Off-screen test windows won't shrink below ~860 px; narrow layout is checked with device emulation on the tab instead.


## Stage 1 — done (2026-11-13)

- Board runtime (`newtab/runtime/`): runtime, host (error boundary, states, lazy mount), scheduler, bus, registry; pure layout engine and model in `src/shared/widgets/`.
- `boards.json` in main with rolling backups and migration from the old `settings.newTab`; per-widget data in `widget-data/`.
- The 7 old widgets are now modules in `src/renderer/widgets/`. The migrated board looks the same as the old page.
- Settings › New Tab edits the widget globals (name, 24h, units, week start).
- Checks: lint, typecheck, 98 unit tests, build. Off-screen screenshots (light, dark, narrow 600 px via emulation), notes kept across restart, no console errors.
- Perf after: ~129 ms warm (122–138), 152–155 ms cold; new tab renderer ~113 MB; app ~907 MB. Same as baseline within noise.
- Group / Stack (Stage 6): select widgets while editing and choose Group or Stack (edit bar or right-click). Members are managed from the container's settings (open their settings, reorder, take out, put a board widget in). Dragging a widget onto a container to put it in isn't supported; use the settings list.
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

## Stage 3 — done (2026-11-18)

- Several boards: add (blank or a starter), rename, reorder, duplicate, delete (second click to confirm), each shown in all workspaces or chosen ones. Switch with the dots at the bottom, Alt+1–9, or the Boards panel.
- New tabs open on the last-used board per workspace, one fixed board, or a board by time of day.
- Responsive: preview and edit Narrow / Normal / Wide from the edit bar; moves at a width save a layout for that width only, with a reset.
- Themes can carry a board background and widget style defaults; a board can have its own accent palette (only the colors change).
- Export / import as a file (widget data optional; keys and passwords never), share codes (VXB1-…, layout and settings only). Imports get fresh ids, and imported custom code stays off until approved. Settings backup and restore include boards and widget data.
- Starters: Minimal and Launcher now; the rest appear as their widgets land.
- Long boards: vertical scroll, background fixed / scroll / parallax, pinned widgets, snap scrolling, scale to fit, remembered scroll, edge fades, back-to-top, quiet scrollbar, lazy mount of far-away widgets.
- Also in this stage: popups, suggestions and the AI panel no longer flicker (eb16738).
- Fixed at the end: the New board menu ran past the window (starter descriptions now wrap under the name); the edit bar now moves aside when a side panel is open, so Done isn't covered.
- Checks: lint, typecheck, 123 unit tests, build; board-s3.cjs 42/42, board-edit.cjs 25/25, flicker checks 11/11; light and dark screenshots; no console errors.
- Perf, side by side with a Stage 2 build: ~132 ms warm vs ~128 (121–144), cold 161–162 vs 148–158 ms, page ~114 MB vs ~113 MB.

## Stage 4 — done (2026-11-18)

- Fetch service in main (`src/main/widgets/fetch.ts`, `fetchcore.ts`, `transport.ts`, `netguard.ts`): the only way a widget reaches the network.
  - A widget type may reach its declared hosts (https, standard port), or exactly the host and port of a URL typed into that widget's settings.
  - Local and private addresses (loopback, LAN, link-local, CGNAT, IPv4-mapped IPv6 and so on, plus names like *.local) are refused unless listed in Settings › New Tab › Widget permissions; plain http is allowed only for those.
  - The address check runs on the resolved address when connecting, so DNS rebinding can't get around it. Redirects are re-checked at every hop.
  - No cookies, credentials or proxy; 15 s timeout; 2 MB cap (5 MB at most) applied after decompression.
  - The cache keeps the last copy for offline use (`stale: true`); identical requests in flight are merged.
  - Each host gets at most 30 requests a minute, with backoff after 429/503/5xx (Retry-After respected).
- Permissions (`permissions.ts`): a widget asks once through Vertex's own popup, shown next to the widget, with "Remember for this widget" (no Remember in private windows).
  - Answers live in widget-permissions.json in main, not settings, so no page can grant itself one. Only Settings can change or reset them.
  - Undeclared permissions are refused without asking.
- API keys (`secrets.ts`): a new `secret` settings field. Keys are encrypted with DPAPI in widget-secrets.json and never stored in settings, boards, exports or share codes.
  - The page can set or clear a key and see which keys exist, but never read one back. Main puts the key into that widget's requests (a header or query parameter) and drops it on a redirect to another host.
  - Duplicates keep the key; a removed widget's keys go when its undo window closes.
- Widget API: `ctx.fetch`, `ctx.refresh` (on the shared scheduler; paused while hidden, off screen or offline; retries with backoff), `ctx.permission`, `ctx.hasPermission`, `ctx.preview`.
- Widget box (`vertex://widgetbox`, `src/renderer/sandbox/`, `runtime/sandbox.ts`, `shared/widgets/boxproto.ts`):
  - The iframe runs with `sandbox="allow-scripts"` (opaque origin, no IPC). Its CSP blocks all network, frames and workers and allows eval only inside the box.
  - The new tab may frame only boxes; a box can't navigate away (CSP, main's frame guard, and a second load kills it).
  - Every message is validated in both directions; calls are rate-limited and answered through the widget's own ctx.
- Settings › New Tab › Widget permissions: saved answers with Reset / Reset all, and hosts on your own network.
- Checks: lint, typecheck, 153 unit tests (30 new: address guard, URL rules, options, cache, rate limiter, transport against a local server, permission file, key fields, box protocol, refresh loop).
  - board-s4.cjs 35/35 (local HTTPS test server; fetch rules, cache, merging, size, redirects, backoff, keys, who may call, the prompt, Settings, sandbox isolation and navigation).
  - board-s3 42/42, board-edit 25/25, flicker 11/11; no console errors.
- Perf, side by side with a Stage 3 build: ~126 ms warm in both, cold 155–163 vs 170–173 ms, page ~113–114 MB.

## Stage 5 — done (2026-11-18)

- **Time widgets (10):**
  - **Clock**, upgraded: digital, stacked, flip, analog, minimal analog, or in words; seconds; any of 59 bundled cities' time zones.
  - **Date**: five formats, week number, day of the year.
  - **World clocks**: offset from here, and day / twilight / night from the sun's real altitude at each city.
  - **Calendar**: month grid; dots from the Agenda and (later) Deadlines; click a day for details.
  - **Agenda**: iCal feeds through the fetch service, parsed with ical.js (recurrences, exceptions, moved occurrences, time zones), shared with Calendar.
  - **Countdown**: count down or up.
  - **Timer and stopwatch**: presets, laps, a chime, a notification.
  - **Pomodoro**: focus and break lengths, rounds, a daily count, optional site blocking.
  - **Progress**: day, week, month, year or your own ranges, as bars or dots.
  - **Sun and moon**: sunrise, sunset and the sun's arc on the place's own clock; moon phase and next full moon. Computed locally.
- **Browser widgets (13):**
  - **Search**, upgraded: engine switcher; suggestions from history, bookmarks and tabs; engine suggestions (opt-in); shortcuts like "yt cats" plus your own.
  - **Pinned sites**, upgraded: grid, list or dock; this workspace's list, or the widget's own list with folders; a custom icon and name per site.
  - **Bookmarks folder**: any folder, as a list or grid.
  - **Recently closed**: unchanged.
  - **Jump back in**: most visited or recent pages, with thumbnails.
  - **Open tabs**: every window and workspace, searchable; click to switch.
  - **Workspace switcher**.
  - **Downloads**: live progress, open, show in folder.
  - **Privacy stats**: today, this week, all time, and a sparkline.
  - **Browsing receipt** and **Usage chart**: site time, kept on this device only.
  - **Palette and theme**: palettes, themes, light / dark / auto.
  - **Background controls**: shuffle, keep, shape style; follows a workspace's own background.
- **Main process:** `wsys`, one checked call for browser data. Each operation names its permission; private windows get nothing personal back.
  - Open tabs and switching; top and recent pages with thumbnails (`vertex://thumb`, Vertex pages only); downloads; daily blocked-request counts; site time; local suggestions; workspace switch.
  - Notifications scheduled in main, so they survive closing the tab and a restart (pending ones, up to 10 minutes late).
  - Focus blocks enforced by the tab's site-block check, lifted automatically at the end time.
- **Settings:** Location (city search via Open-Meteo, or clear) under New Tab › Widgets, and "Time on sites" under Privacy. Clearing history also clears thumbnails and site time.
- **Widget API:** `ctx.sys(op)`, and `ctx.data.watch()`: a widget's data changed in another new tab, so a timer started in one tab runs in all of them.
- **Schema:** a `date` field (date, or date and time).
- **Fixed during checks:**
  - Sunrise and sunset were shown on this computer's clock instead of the place's.
  - The moon disc was drawn mirrored, and was named by the nearest eighth (now narrow windows around the quarters).
  - A closed search dropdown still showed (CSS `display` beat `hidden`).
  - The dock look drew a second card inside the widget.
- **Checks:** lint, typecheck, 176 unit tests (time zones and DST, week numbers, time in words, London solstice sunrise and sunset, polar day and night, the 24 Nov 2026 full moon, ICS recurrence with EXDATE and RECURRENCE-ID in Europe/Berlin, shortcuts, presets, sites, ranges, the catalog).
  - board-s5.cjs 40/40: every widget mounts on two boards; a real feed from a local HTTPS server; timer cross-tab start and pause; notification scheduled in main; stopwatch laps; Pomodoro site block set and lifted; search shortcuts and engine switcher; shuffle; dark mode; gallery previews.
  - board-s4 35/35, board-s3 42/42, board-edit 25/25, flicker 11/11; no console errors. Light and dark screenshots.
- **Perf**, side by side with a Stage 4 build: warm ~124 ms vs ~120 (118–134), cold 127–159 vs 148–166 ms, page ~114 MB vs ~113 MB. New tab bundle 155 KB (was 145 KB); each widget is its own small chunk; ical.js (217 KB) loads only with Agenda.

## Stage 6 — done (2026-11-19)

- **Focus and productivity widgets (12):**
  - **To-do**: several lists, due dates, repeating tasks (daily, weekdays, weekly, monthly; finishing one files a copy under Done and moves it to its next date), drag to reorder, a Done section that can clear itself after a day or a week.
  - **Notes**, upgraded: several notes as tabs (named from their first line); Markdown shown formatted until you click in, with clickable task boxes and links. Old notes become the first tab.
  - **Sticky note**: one note on accent-tinted paper.
  - **Daily focus**: today's one thing, resets each day, past days listed when there's room.
  - **One line a day**: a sentence per day, past days to scroll, and "a year ago".
  - **Habit tracker**: streaks (and best streak), a heat-map grid for one habit or all, or a "this week" table.
  - **Deadlines**: by due date, tagged and filterable by class; urgency as accent strength; publishes to Calendar.
  - **Timetable**: weekly classes in settings; today (now and next) or the week with a now line; picks by size.
  - **Kanban**: three columns, drag between them, a limit for the middle one.
  - **Doodle pad**: pens in ink and the three accents, eraser, undo, clear; saved as points, so it redraws sharp and follows theme changes.
  - **Reading list**: kept in main (`reading-list.json`); "Save to reading list" in the page menu (and "Save link to reading list" on links) and as a command (palette, shortcuts). Never from private windows.
  - **Snippets**: click to copy, list or chips.
- **Building blocks (8):**
  - **Text and heading**, with {name}, {greeting}, {date}, {weekday}, {time}; shrinks to fit.
  - **Image and photo frame**: one picture or a folder slideshow (copied set, served by vertex://bg), fit and focus, accent wash / duotone / black and white, caption.
  - **Link buttons**: open a site, a set of tabs, or any Vertex command; four looks, three arrangements.
  - **Divider** (solid, dashed, dotted, dots, fading; across or down; a label), **Spacer** (only visible while editing), **Shapes** (nine shapes with gradients, outline, rotation, slow turn, or the Vertex logo).
  - **Group** and **Stack**: containers holding up to 8 widgets. Members stay whole widgets (own settings, style, data) and are drawn inside the container; Stack mounts only the one showing (tabs, dots, swipe, arrow keys, optional rotation, remembers its place).
- **Board model:** `children` on Group / Stack, validated on every load (members must exist, belong to one container, not be containers). Grouping, ungrouping, removing, duplicating, copy/paste and moving to another board all keep containers whole. Pure helpers in `src/shared/widgets/groups.ts`.
- **Edit mode:** Group and Stack buttons for a multi-selection, Ungroup on a container, a "Widgets inside" list in a container's settings, "Back to the container" from a member's panel.
- **Widget API:** `ctx.members` (containers only), `defaultStyle` in the catalog (dividers and shapes start without a card), a `folder` settings field, a shared dialog helper (`lib-form.ts`).
- **Fixed during checks:**
  - User background images and Jump back in thumbnails never loaded: vertex://bg and vertex://thumb required a Referer that Electron doesn't send. Web pages are still kept out (security.ts cancels any vertex: subresource a web page asks for; checked).
  - Calendar's deadline dots had the wrong class and were invisible (Stage 5).
  - Shift+click didn't add to a selection in edit mode (focus selected the widget first).
  - Stage 6 widget styles leaked onto other widgets (`.dl`, `.dragging`); all Stage 6 rules are now scoped to their widget.
  - Notes task boxes lost their type in the sanitizer; HTML in notes now shows as text.
  - Kanban and To-do lost the first letters typed right after adding an item.
  - Logo shape overflowed short widgets; duotone came out nearly black; the labelled fading divider faded both ways.
- **Checks:** lint, typecheck, 211 unit tests (35 new: groups, membership cleanup, repeat dates, due labels, streaks, urgency, timetable now/next, kanban moves, stroke thinning, fill-ins, slideshow order, tab sets, the reading list file).
  - board-s6.cjs 65/65: every widget on two boards; Markdown rendering and safety; drag reorder; cross-column drag; doodle; clipboard; the reading list from a real page; a web page can't load vertex://bg; Group / Stack drawing and pausing; grouping, ungrouping, undo, duplicate and remove in edit mode; dark mode; gallery previews.

- **Perf**, side by side with a Stage 5 build (2 runs each): warm ~135 ms vs ~130 (129–140 vs 125–143), cold 169–170 vs 158–161 ms, page ~115 MB vs ~113 MB. New tab bundle 170 KB (was 155 KB): Group / Stack support in the board and editor, the bigger catalog. Each new widget is its own chunk; Markdown (marked + DOMPurify) loads only with Notes. A few ms slower; Stage 10's performance pass should look at splitting the editor out of the new tab bundle.

## Stage 7 — done (2026-11-24)

- **APIs checked 2026-11-24, all free and keyless:** Open-Meteo forecast and air quality (free for non-commercial use), Wikimedia On this day, Free Dictionary, Frankfurter. Frankfurter moved to `api.frankfurter.dev/v1` (the old `api.frankfurter.app` now only redirects); the widget uses the new address.
- **Info widgets (8):** Weather (now / hours / 7 days, the place from Settings or a bundled city, metric or imperial), Air quality and UV (European or US AQI, pollutants, UV now and peak), Feed reader (RSS 1/2 and Atom, plain text only, http(s) links only, unread marks, compact or cards), Daily line (58 public-domain lines credited to their real authors, your own list, or a feed), Word of the day (123 words with definitions and examples written for Vertex), On this day, Currency converter (ECB rates), Dictionary.
- **Tools widgets (10):** Calculator (its own parser, never eval; history, scientific keys, degrees or radians), Unit converter (10 kinds, both directions), Color tool (picker, WCAG contrast, palette from Vertex's generator, accents to copy), Generators (passwords and passphrases, UUID, QR via the approved qrcode library loaded lazily, dice, coin, numbers; crypto random, unbiased), Text tools, System monitor, Metronome (Web Audio lookahead scheduling, tap tempo, accent, three sounds), Tuner (YIN-style pitch detection, needle, adjustable A4, reference tone), Ambient sound (rain, wind, white / pink / brown noise, all synthesized; fade-out timer), Media controls.
- **Main process:**
  - `wsys` ops `system.stats` (needs "system"), `media.list` and `media.act` (need "tabs"; private windows get nothing).
  - `sysinfo.ts`: CPU from os.cpus deltas, memory, the system drive via fs.statfs, network from `netstat -e` counters, battery from one cached PowerShell CIM query a minute. Sampled only while a monitor asks.
  - `media.ts`: reads and controls media elements from an isolated script world; tabs track when they last played sound.
  - Microphone: the new tab may use the microphone (audio only) once a Tuner holds Vertex's own microphone grant; the camera stays off; web pages are unchanged.
- **Dependencies:** qrcode 1.5.4 (MIT, approved in Stage 0), @types/qrcode (dev).
- **Fixed during checks:** feed headlines didn't look read after opening; -2^2 gave 4 (now -4, as in maths); quote marks only stripped when a line had an author; System monitor headings were clipped at 2 rows; the 7-day forecast overflowed; Ambient and Metronome sliders didn't fill to the knob. Also took out quotes that weren't public domain or were misattributed.
- **Checks:** lint, typecheck, 243 unit tests (32 new: calculator precedence and refusals, every unit round-trip, pitch detection within 5 cents on pure and rich tones and silence on noise, feeds, lines, words, AQI bands, currency, colors and WCAG, passwords, text counts and cases, cpu and netstat parsing, tap tempo, noise colors).
  - board-s7.cjs 52/52: every widget on two boards; real Open-Meteo, Wikimedia, Frankfurter and dictionary calls; RSS and Atom from a local server (images, scripts and javascript: links stripped); calculator keyboard; system monitor from main; QR; metronome beats and tap tempo; ambient levels saved; microphone refused before the grant and allowed after, camera refused; media controls pause and skip a real playing tab; dark mode; gallery previews.
  - board-s6 65/65, board-s5 40/40, board-s4 35/35, board-s3 42/42, board-edit 25/25, flicker 11/11; no console errors.
- **Perf**, side by side with a Stage 6 build (2 runs each): warm ~130 ms vs ~125 (125–138 vs 118–131), cold 158–163 vs 165–171 ms, page ~115 MB vs ~113 MB. New tab bundle 174 KB (was 171 KB); every new widget is its own chunk.

## Stage 8 — done (2026-11-24)

- **Embed:** any web page in a sandboxed frame (its own origin, scripts optional, forms and popups as real tabs; no top navigation, downloads, camera or microphone), reload interval, zoom 25–200 %, crop to a region. Main checks framing headers first (`embed.check`, no cookies) and shows a friendly message for sites that refuse.
- **Custom data:** a JSON address on an interval, a value by path (`a.b[0].c`, `["odd key"]`; no prototype keys), shown as a big number, text, list (a field from each item), sparkline (history kept) or gauge; label, prefix / suffix, decimals, warning and alert thresholds (higher or lower is bad). Optional API key (safeStorage, never exported, sent only to the address's own site) as a Bearer header, a named header or a query parameter.
- **Custom code:** HTML / CSS / JavaScript composed into one script for the widget box (strings JSON-encoded), run as an async function with `vertex` (root, settings, storage, fetch to the sites listed in its settings, open, on theme / resize / settings). A `code` settings field (monospace, Tab indents) is the editor; edits restart the box after 350 ms. Export / import as one `.vxwidget` file (validated in main; importing replaces the code and switches it off). Code that arrives in any import (board file, share code, .vxwidget) stays off until you review it (the sites it may reach, the code) and turn it on; code you add yourself is on.
- **Ask AI:** a question box and quick prompts; `ai.ask` opens the AI panel with the text in its box (a new `ask` panel event). Nothing is sent until you press Send; private windows follow the panel's own rule.
- **Fun:** 2048 (arrows / WASD / swipe, accent-tinted tiles, game and best score saved), Snake (canvas, arrows / WASD / swipe, Space pauses, wrap or solid walls, best score saved), Constellation (points in your accents that link up, react to the mouse — pull, push or link — and scatter on click; still when Windows asks for less motion).
- **Platform:** `ctx.approved()`; approving restarts the widget. Main: `updateInstance` (validated like a board put), `board.approve`, `wcode.export` / `wcode.import`, `embed.check`, `ai.ask` (all new-tab-only). Shared `codefile.ts` (file validation, framing headers).
- **All six starters and every planned widget category now exist.**
- **Fixed during checks:** the gauge hid its number at 2 rows; 2048's strong tiles were dark-on-dark in dark mode; Snake said "click to start" after a pause.
- **Earlier checks updated:** board-s4 expected the new tab to refuse all web frames; it now checks that Vertex pages and local files can't be framed, and that a widget box still can't navigate away (now refused outright, so one load instead of an error page).
- **Checks:** lint, typecheck, 264 unit tests (21 new: framing headers, .vxwidget validation, approval dropped on import, code composition, box messages, value paths incl. prototype keys, thresholds, zoom / crop, 2048 and Snake rules, constellation forces).
  - board-s8.cjs 39/39: a framable page and a refusing one; the embedded page can't navigate or read the new tab; zoom and crop; custom data with a key sent as a header, warning color, gauge, list, key absent from board data; imported code off → review → on; the box fetches its listed site but not others, has no bridge or direct network, keeps storage; live edit through the settings panel; import from a file switches it off again; Ask fills the AI panel without sending; 2048 and Snake by keyboard; constellation draws and follows the mouse; gallery previews; your own Custom code starts on.
  - board-s7 52/52, board-s6 65/65, board-s5 40/40, board-s4 35/35, board-s3 42/42, board-edit 25/25, flicker 11/11; no console errors (two deliberate attack attempts in board-s8 produce expected browser block messages, filtered by exact text).
- **Perf**, side by side with a Stage 7 build: warm ~132 ms vs ~130 (one 154 ms run discarded as an outlier after two more runs), cold 162–182 vs 154–165 ms, page ~115 MB either way. New tab bundle 176 KB (was 174 KB).

## Stage 9 — done (2026-11-30)

- **Command palette:** boards of this workspace (switch), "Add widget: …" for every widget type, "Customize board", "Add a widget…". Commands run on the new tab that's showing, or open one; they wait in main until that page asks (`board.ops`), so a page still loading gets them too. Not in private windows (boards aren't edited there).
- **Quick capture:** "todo …", "note …", "timer 10m" (also 1h30m, 90s, 1:30, 25) as the first palette result. Goes to the first matching widget on the board last shown, then the workspace's other boards; with none, one is added at the first free spot (locked boards are skipped). A running or paused timer is never replaced. Off in private windows. Pure logic in `src/shared/widgets/capture.ts`.
- **Board on top of any page:** `view.board` (Ctrl+Shift+Y, remappable): a see-through `vertex://newtab/?overlay` view over the page area, in the window's own session, with the same frame guards as tabs. Use only (no customizing). Esc, an empty spot, the close button, Ctrl+W or the shortcut closes it; switching tab or workspace does too. Links open in a tab; the view itself never navigates. Kept 5 minutes after closing (longer while it makes sound).
- **Peek:** hold a key (default the one above Tab; H, backslash, right Ctrl or off in Settings) to see only the background. Not while typing, editing, or in a game widget.
- **Notifications:** switches for timers, Pomodoro and deadlines (Settings › New Tab), checked when the notification fires. Deadlines widgets remind the day before at 9:00 (or that morning, an hour before, or never); scheduled in main (`due.ts`), so no new tab is needed. Asked for once, like the other widgets. Missed ones show at the next start if not past due; a deadline typed in after its reminder time isn't announced.
- **Settings search** finds Peek, Widget notifications, Board on top and Quick capture; the overlay shortcut is in Shortcuts.
- **Fixed on the way:** a change from elsewhere while a note has focus used to be ignored and then overwritten (now merged); `Tab.wc` threw if a page's webContents was already destroyed.
- **Limits:** at most 5 missed deadline reminders are shown at once. The overlay has no right-click menu. It isn't shown over a new tab (that is the board).
- **Checks:** lint, typecheck, 275 unit tests (11 new). board-s9.cjs 38/38: palette, capture (incl. while typing in a note), timer notification and its switch, a reminder at its minute, peek, the overlay through the real shortcut, links, navigation and framing refused, private windows, settings. Off-screen runs record notifications instead of showing them.
  - board-s8 39/39, s7 52/52, s6 65/65, s5 40/40, s4 35/35, s3 42/42, flicker 11/11. board-edit timed out waiting for the first new tab once, then passed 25/25 three times; 15 fresh starts all came up, so the cause of the one timeout is unknown.
- **Perf**, side by side with a Stage 8 build on a busy machine (3 runs each; both about twice as slow as on 2026-11-24): warm 257 / 247 / 247 vs 244 / 250 / 240 ms, page ~115 vs ~114 MB; cold 270–621 vs 260–282 ms (621 was one run). New tab bundle 179 KB (was 176 KB). Re-measure cold start in Stage 10 on a quiet machine.

## Stage 10 — done (2026-11-30)

### Performance
- The editor is its own chunk, loaded after the first paint (Ctrl+E or a right-click before that isn't lost), and the renderer is minified: a new tab's up-front script went from 290 KB to 92 KB.
- **New tab, before any widgets vs now:** ~125 ms warm / 143–153 cold / ~111 MB then; 263 ms warm / 316 cold / 115 MB now. The PC was at or near 100% CPU from other programs during every Stage 9–10 measurement, so the two aren't comparable; on 2026-11-24, when it was quieter, builds measured about half of today's numbers. Alternating the Stage 9 and Stage 10 builds six times gave 272 vs 267 ms warm and 309 vs 309 ms cold on average: no measurable difference. **Not re-measured on a quiet machine.**
- **40 widgets on one board:** opens in 240–296 ms, layout shift 0.0001. Dragging: median 6.0 ms per frame, p95 12, p99 18, 4 of 821 frames over 20 ms. Resizing: median 6.0, p95 18, p99 42, 17 of 544 over 20 ms (max 101). So dragging holds 60 fps; resizing mostly does, with a hitch when a widget changes layout.

### Security review (found and fixed)
1. Approved custom code could send packets out of its sandbox with WebRTC (CSP doesn't cover it). Removed before the code runs; frames inside the box can't provide it either. Tested.
2. Custom code could open pages by itself (`vertex.open`), so it could send data in an address. Now only right after a click in that widget, one per second.
3. A local-network host you allowed was open to every network widget, including custom code that didn't list it. Now a widget must also name it.
4. Imported boards loaded typed addresses at once (an Embed with your cookies, even on the local network). Imported widgets with addresses now wait for "Turn on" and say which sites. Includes share codes and boards inside themes.
5. A slow or cut-off response could hang a widget's request forever. There is now an overall deadline, and cut-off responses fail cleanly.
6. A key could be sent as a header like Host or Cookie. Refused.
7. Embed's check ran in the normal session from private windows. It uses the window's own session now.
8. Local-use NAT64 addresses count as private; links with `javascript:` and the like do nothing.
- Reviewed and fine: IPC sender and argument checks, HTML sinks, DNS rebinding guard, redirects, key storage, exports, private windows.

### Accessibility
- Keyboard-only editing works end to end (e2e test). Every control in the new tab, edit mode, gallery and panels has a name; every widget is a labelled region; Reduce motion stops all transitions and animations.
- Accent-colored text now adjusts per theme (`--w-ink`, `--w-ink-s`), and text on accents uses the right black or white (a misspelled variable had broken the primary buttons).
- Automated name and contrast checks, not a screen reader. None was used.

### Visual check
- All 70 types × minimum / default / large × light / dark × three palettes (pink-teal, vivid, pale): 287 views. It found ~60 problems (overflow at minimum sizes, low contrast); it now reports none. Sample data, checked by script plus contact sheets of most, not every view by eye.

### Tests
- 283 unit tests (8 new). `npm run test:e2e`: 9 (8 new in `tests/e2e/widgets.spec.ts`): add/drag/resize/restyle/remove/undo, keyboard only, boards, export/import, migration from a fixture, held imports, sandbox, accessibility.
- Stage suites: edit 25, s3 42, s4 35, s5 40, s6 65, s7 52, s8 39, s9 38, flicker 11.

### Unfinished, or weaker than it should be
- **Exit hang: fixed 2026-12-01.** A Vertex closed soon after starting sometimes finished quitting (everything saved) but its process stayed, with its GPU process. Cause found by switching parts off: closing the history database in `will-quit`. It now folds the write-ahead log into the file and lets the connection end with the process. Before: 23 hangs in 177 quits (PC at 60–80% CPU). After: 0 in 120. Without Playwright the old build was at about 1–2% under heavy load (and one crash at exit); 0 in 40 now. History and cookies checked across restarts. Why closing does that inside Electron isn't known (a minimal app that closes a database didn't hang), and whether it also explains the one startup timeout in Stage 9 isn't known. `tests/e2e/close.ts` stays as a safety net.
- No timing numbers from a quiet machine (above), and resizing isn't a steady 60 fps.
- WebRTC in the sandbox is blocked by removing it from the page; Chromium has no CSP rule to back that up.
- A full settings backup is trusted: restoring one keeps its widgets' "turned on" state. Only restore your own.
- Embed uses your normal cookies and can show http and local pages you type in.
- Page thumbnails (Jump back in) are plain JPEGs in the profile, like the browser's cache.
- Widgets at their minimum size show less (no dates, example sentences or secondary values).
- No dragging a widget into a Group or Stack; no editing in private windows; no separate preview pane for Custom code.
- Not tried: a screen reader, a touch screen, a real instrument for the Tuner, real accounts for Custom data.

## Fibonacci widget sizes — done (2026-12-01)

Your choice: every width and height is a Fibonacci number of cells (not only the five named sizes).
- **Grid:** 13 columns, 55 px rows, 13 px gaps (was 12, 60, 12). Narrow windows use 8 columns and very wide boards 21. Board settings offer only Fibonacci columns, rows and gaps.
- **Sizes:** widths and heights of 1, 2, 3, 5, 8 or 13 cells (21 wide on very wide windows). Resizing, Shift+arrows and dropping all land on them. Right-click › Size lists the named sizes: Small 1×1, Wide 2×1, Tall 1×2, Large 3×2, Hero 5×3, plus the widget's usual size when that's different. All 70 types got Fibonacci minimum, default and maximum sizes; Timer, Pomodoro, Metronome, Tuner and Unit converter got slightly larger minimums so their controls fit.
- **Centering:** 13 columns have no middle for an even width, so a widget may sit exactly in the middle as a half step (dragging and arrow keys stop there). Otherwise a search bar could never be centered.
- **Your boards:** converted once at start: nearest Fibonacci sizes, rows that no longer fit give a widget the next size down (4+4+4 becomes 5+5+3), centered widgets stay centered, edges stay at the edges, vertical gaps are kept. Imports, share codes and starters are converted the same way. The layout from before is kept in `boards.before-fibonacci.json`; Board settings › Layout from before › Use it brings a board's old layout back (with free sizes; undo works). Board settings › Widget sizes switches a board between Fibonacci and Free.
- **Checks:** 300 unit tests (12 new, including 200 random boards converted without overlaps), 12 end-to-end tests, the app check (`fib.cjs`, 12/12: conversion, centering, resize, keyboard, drag to the middle, Size menu, old layout back), every widget at minimum, default and large sizes in 3 palettes, light and dark (no problems left). Stage suites pass; two needed test waits (a widget partly off screen, and a width animation still running), and Weather in board-s7 fails because open-meteo.com can't be reached from this PC right now.
- **Not done:** freeform boards are unchanged (sizes in pixels). Ambient's brown noise could exceed full scale; it's clamped now (it made a unit test fail at random).


## Smooth workspace switching — done (2026-12-01)

- Switching workspace (Ctrl+Alt+number, the menu, the sidebar, the command palette, the Workspaces widget) no longer jumps: the page you were on is captured, shown on top, and glides out toward the workspace you're going to while it fades (300 ms), with the new workspace already underneath. The tab strip slides in from the same side and the colors crossfade as before.
- It's a small transparent view per window (`src/main/wsfx.ts`): plain HTML, no Vertex APIs, sandboxed, can't navigate. Back-to-back switches run in order and land on the last one.
- Switches at once (as before) with reduced motion, in full screen or split view, when the page is asleep, or when the page can't be captured within 160 ms. Switching because you picked a tab from another workspace (tab search, Open tabs widget, media controls) isn't animated.
- Checks: `wsfx.cjs` (switch, frames, rapid switching, reduced motion), a new end-to-end test, 300 unit tests, 13 end-to-end tests.

## Several AI keys, and answers that never arrive — done (2026-12-02)

- **Saved keys:** Settings › AI lists every saved Gemini key with a name you can edit, its last four characters, Test and Remove; a radio button picks the one in use. The AI panel has a key menu next to the model when there are two or more. Saving a key you already have just switches to it; removing the key in use switches to another. Each key is encrypted on its own (`ai-keys.json`, `src/main/aikeys.ts`); the old `ai-key.bin` is brought over once as "My key".
- **Stuck answers:** the panel showed three dots plus a blinking cursor block, and waited up to 2 minutes if Gemini sent nothing. The cursor block is gone; after 4 s it says "Thinking… N s"; if nothing arrives in 90 s (or 45 s between parts) it stops with "No answer" and a Regenerate button.
- **Checked:** the whole path against a local stand-in for Gemini (`aiflow.cjs` 11/11, `aistall2.cjs`), and the real Google endpoint from Vertex with a made-up key (answers in 0.35 s, so the connection works). Not checked with a real key: the cause of the user's stuck answer isn't known; most likely the model took long before writing.
- 307 unit tests (7 new), 13 end-to-end tests.

## Widgets stay put when the AI panel opens — done (2026-12-02)

- Opening the AI panel made the new tab narrower, so boards switched layouts (the narrow one below 760 px, or out of the wide one): widgets moved and changed size. Main now tells new tabs how wide pages are without the panel (`pageWidth`), and boards pick their layout from that. With the panel open, widgets keep their places and just get narrower; closing it puts them back exactly.
- Checked with `panelw.cjs` at 1700, 1200 and 900 px windows (before the change: at 900 px the board switched to its narrow layout; at 1700 px it left the wide one). board-s3's lazy-mount check now looks at the rows on screen (shorter Fibonacci rows put more widgets on the first screen).

## Hacker News widget — done (2026-12-02)

- New widget (Info): Y Combinator's Hacker News: front page, best today, newest, Ask HN, Show HN or jobs; 5–34 stories, an optional minimum of points, numbered or not, checked every 5–60 minutes. Title opens the story (or the post itself) in a background tab, the comment count opens the discussion; opened stories are dimmed (remembered per widget, not in private windows).
- Data: one request per refresh to hn.algolia.com (Hacker News' public search API, no key), its only allowed host. Titles are shown as text; only http(s) links are kept (`lib-hn.ts`, unit-tested).
- Checked with live data (`hn.cjs` 9/9) and at every size, light and dark, three palettes.

## App links like Roblox — done (2026-12-02)

- Games and apps launched from a site (Roblox's `roblox-player:`, Zoom, Steam…) did nothing: those launches reach Vertex as Chromium's "open external" request, which was always refused silently. Now every way a page opens an app (navigating, a hidden frame like Roblox uses, a new window, a clicked link) asks like Chrome: "Open Roblox?", naming the app Windows has registered, with "Always allow <site> to open links of this type in <app>" (not in private windows). Nothing installed for the link: Vertex says so. A page that keeps trying gets one question; the same launch arriving twice is answered once. Attack-prone schemes stay blocked.
- **Older bug found on the way:** saving any setting threw away every per-site entry (remembered permissions, per-site zoom, ad-block exceptions, blocked sites, dark mode, custom CSS), since the first version. Site settings are now cleaned and kept (`cleanSites`).
- Checks: `apps.cjs` 12/12 with Windows' own Settings app (apps are never really opened in the test), 2 new unit tests, 375 unit and 13 end-to-end tests. Not tried with Roblox itself.

## Window size, glass alignment, a quicker AI panel — done (2026-12-02)

- **Window size:** boards keep their layout as the window gets narrower or wider (widgets only change width). Board settings › "When the window is narrow or wide" › Rearrange brings back the narrow and wide layouts. Checked at 1700, 1200, 900 and 620 px.
- **Glass alignment:** with Vertex's UI scale above 100% the glass was drawn larger and shifted (the page is zoomed; the canvas mixed zoomed and unzoomed sizes), and parallax wallpaper moved too far. The canvas now works in window pixels like the boxes it reads; corner sizes and the parallax shift account for the zoom. Checked at UI scale 125% with parallax, and at 150% display scaling.
- **AI panel:** "Answers: Quick" (new default, Settings › AI) asks Gemini to think less before writing, so answers start sooner; Thorough leaves it to the model. Models that refuse a thinking level are asked without it. "Overloaded", busy and dropped connections before any text are retried twice (0.7 s, then 2 s apart); a used-up daily quota isn't. Text is revealed at an even pace (about a third of a second to catch up) instead of in bursts, and the final answer appears only once the reveal finishes.
- Checks: `aiflow2.cjs` 7/7 and `aiflow.cjs` 11/11 against a stand-in for Gemini, `shrink.cjs`, glass captures, 587 unit and 21 end-to-end tests, board-s3/edit/s9/flicker. Not tried against real Gemini.
- **Bible widgets** merged from their branch (all 8 stages; see BIBLE-PROGRESS.md); reference chips made a bit darker for contrast.

## AI panel, faster still — done (2026-12-02)

- Quick answers now ask for the least thinking (MINIMAL; models that refuse it get LOW, then none, remembered per model), send at most the first 21,000 characters of a long page (Thorough sends up to 60,000), and open the connection to Gemini as soon as the question box gets focus, so the first answer skips the handshake.
- Each answer shows how long it took: to the first words, and to the end ("1.2 s · 3.4 s"), so slowness can be pinned on the model or the network.
- Checks: `aiflow2.cjs` 9/9, `aiflow.cjs`, 588 unit and 21 end-to-end tests. Still not measured against real Gemini (no key here).

## Embed: desktop or mobile version — done (2026-12-03)

- Embed widget › Version of the page: Desktop (as before) or Mobile. Mobile lays the page out at a phone's width (390 px), scaled to fill the widget (crop still works; zoom is for Desktop), and main asks for the page and everything it loads as Chrome on Android (user-agent and client hints), for sites that choose their mobile version on the server. Only frames the Embed widget names this way on a new tab are affected (`MOBILE_FRAME`, security.ts). Not changed: the page's own JavaScript still reads a desktop `navigator.userAgent`, and there's no touch emulation.
- Checked with `embedm.cjs` 6/6 (a local page that reports what it was asked with), 2 new unit tests, 590 unit and 21 end-to-end tests, board-s8.

## New tab background: smoother, cheaper (2026-12-03)
- The moving background (shapes and lines) animates at up to 60 fps instead of 30. Lines and points are drawn
  in batches, one path per color and strength, instead of one stroke each. Dots and contours stay at 30 fps.
- With glass on, a frame of the moving background no longer makes the glass measure every widget and re-check
  text contrast (that follows the luminance map, made at most every 377 ms). The picture under the glass is
  refreshed at most 30 times a second (WALL_FRAME); it's blurred there, so it doesn't show.
- Measured off-screen at 1600×1000: glass on, page busy 23% → 14% and worst pause 3 s → 25 ms; glass off,
  8% at 30 fps → 11% at 60 fps.

## Linux: finishing touches (2026-12-03)
- Import finds Chrome, Edge, Brave and Chromium in their Linux folders (also Snap/Flatpak), and Firefox on
  Linux and Windows (places.sqlite: bookmarks + history; importfirefox.ts, unit-tested).
- Make default on Linux: writes ~/.local/share/applications/vertex.desktop (+ icon) pointing at $APPIMAGE,
  then `xdg-settings set default-web-browser`. The entry is re-pointed on start after an update renames the
  AppImage. Local .html/.pdf paths and file:// addresses from the file manager open.
- System monitor on Linux: battery (/sys/class/power_supply), network (/proc/net/dev), memory (MemAvailable).
- Secrets: canEncrypt() (securestore.ts) refuses Chromium's built-in "basic_text" key on Linux.
  FOUND: with Electron 45 the sync safeStorage calls can't encrypt on Linux at all ("Encryption is not
  available"), so Linux copies have never stored passwords or keys. The async calls work, but on GitHub's
  bare runner they also give v10 (built-in key) even with GNOME Keyring unlocked. Next: move to
  encryptStringAsync/decryptStringAsync and confirm v11 (keyring) on a real desktop (Kubuntu box).
- Checked on GitHub's Linux machine (linux-check.yml): no-keyring refusal, profile discovery, Firefox import,
  the app-menu entry. xdg-settings can't set a default there (no desktop); Vertex says so.
