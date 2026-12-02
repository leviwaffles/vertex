# Bible widgets — progress

Read this first when resuming. The request is `BIBLE-WIDGETS.md`; the platform is in `WIDGETS.md` and `WIDGETS-GUIDE.md`. Work happens in the worktree `Vertex-bible`, branch `bible-widgets`. Stages are done strictly in order; stop after each one and wait for "next". **All eight stages are done** (2026-12-02); the branch is local only, never pushed.

## Status

| Stage | State |
| --- | --- |
| 1 Data layer | done |
| 2 User-data store, export/import, Settings › Bible | done |
| 3 Verse of the Day, Scripture Search | done |
| 4 Passage Reader | done |
| 5 Reading Plan | done |
| 6 Memory Verse, Prayer List, My Verses | done |
| 7 Online translations | done |
| 8 Glass, accessibility, polish | done |

## Stage 1: what exists

| What | Where |
| --- | --- |
| Texts: one brotli JSON file per book, `index.json` (counts, hashes), `SOURCES.md` (sources, licenses) | `resources/bible/` |
| Converter from the USFM downloads (not part of the build) | `scripts/make-bible.mjs` |
| Books table, reference parser and formatter, types | `src/shared/bible/{books,reference,types}.ts` |
| Chapter loader | `src/main/bible/text.ts` |
| Search: text folding and queries, FTS5 index, worker thread, service | `src/main/bible/{query,searchdb,worker,service}.ts` |
| Widget calls: `ctx.sys('bible.info')`, `ctx.sys('bible.chapter', translation, osisBook, chapter)`, `ctx.sys('bible.search', translation, text, offset)` | `src/main/widgets/system.ts`, `src/shared/ipc.ts` |
| Checks at the end of Stage 1 | lint, typecheck, 400 unit tests, build, 10 off-screen e2e tests: all pass |
| Tests | `tests/unit/bible-*.test.ts`, the last test in `tests/e2e/widgets.spec.ts` |

## Decisions

- **Widget sizes: Fibonacci** (your choice, 2026-12-01). Bible widgets offer only the prompt's sizes (1×1, 2×1, 1×2, 3×2, hero 5×3), taken from `WIDGET_SIZES` in `src/shared/tokens.ts` once `liquid-glass` is merged. The catalog knows only min, default and max, so Stage 3 adds the smallest thing missing: an optional list of allowed sizes that resizing snaps to. Other widgets keep free sizing.
- **Compressed JSON per book** rather than one SQLite file: the project has no native modules, and one book is the smallest file worth reading. A request reads and unpacks one book, returns one chapter and keeps nothing; there is no cache (a chapter takes about 4 ms).
- **Schema**: translation → book (OSIS id) → chapter → verse → plain text, plus psalm titles, section headings, line breaks and words-of-Jesus ranges as offsets beside the text, so the text itself is what's copied and searched. `null` is a verse the translation leaves out.
- **Search is SQLite FTS5 through `node:sqlite`**, like History. Checked in Electron 45.1.0: SQLite 3.53.4 with `ENABLE_FTS5`, and it works in worker threads. The index is a file in the profile (`bible-index.sqlite`, 30 MB, outside the 21 MB of bundled data), holds nothing personal and is rebuilt if it's missing, damaged or older than the texts. One table per translation; the one being searched is built first; each builds in one transaction, so an interrupted build leaves nothing behind.
- The index is built at the **first search** (or `warmSearch()`), not at Vertex's first start, so people without Bible widgets pay nothing. Stage 3 should call `warmSearch` when a Search widget is on a board. Until it's ready a search answers `ready: false` with progress. The worker stops after 5 idle minutes and at quit.
- Search rules: all words must match, quotes make a phrase, the last word also matches as a beginning while it's being typed; case, accents and æ/ae don't matter. Best matches first, then Bible order; 13, then 21 at a time. No stemming (KJV "-eth" forms would be wrong anyway).
- Bible text is allowed in private windows: it's public and nothing is recorded. Stage 2's user data must be `personal`.
- `John`-style lookups never touch verse counts; a verse past the end of a chapter is for the reader to clamp. A book name alone parses with no spans, so Search can decide whether "mark" means the Gospel or the word.

## Text integrity

Checked by unit tests on the shipped files: file hashes, 66 books and 1,189 chapters each, per-chapter verse numbers, clean text (no markup, notes or control characters), valid offsets, 116 psalm titles, Psalm 119's 22 letters. Separately, a second extraction written another way matched all 4 × 1,189 chapters (ignoring spaces).

| | Verses with text | Left out (kept as empty numbers) |
| --- | --- | --- |
| KJV | 31,102 | none |
| BSB, ASV | 31,086 | the same 16: Matt 17:21, 18:11, 23:14; Mark 7:16, 9:44, 9:46, 11:26, 15:28; Luke 17:36, 23:17; John 5:4; Acts 8:37, 15:34, 24:7, 28:29; Rom 16:24 |
| WEB | 31,098 | Luke 17:36; Acts 8:37, 15:34, 24:7; Rom 16:25 |

The only numbering difference: the WEB has Romans 16:25–27 as 14:24–26 (chapter 14 has 26 verses, chapter 16 ends at 25, which is empty). Parallel mode (Stage 4) must align these. The ASV has no words-of-Jesus marking, so red letter stays hidden for it. KJV epistles end with their historical notes, stored as headings after the last verse.

## Packaging

`electron-builder.yml` has one new line, `resources/bible/**`, so the texts are in `app.asar`, covered by its integrity check. They are found through `app.getAppPath()` (project folder in development, `app.asar` installed). Files are read whole with `fs.promises.readFile`, which Electron serves straight from the archive. The worker is a second main-process bundle (electron-vite `?nodeWorker`), also in the archive.

Proved with a small windowless test app using the same service code, electron-builder and all seven fuse settings (including `onlyLoadAppFromAsar` and asar integrity): reading, indexing, searching and quitting all work. The real Vertex installer was not built (other sessions are changing the updater). The archive grows 4.6 MB.

## Performance (section 7), in that packaged test app

| Target | Measured |
| --- | --- |
| Bundled data under 21 MB | 4.6 MB |
| Reference jump under 34 ms | parse + load: median 3.7 ms, worst 9 ms; first one after start 14 ms |
| Full-text search under 144 ms, whole Bible | median 5 ms, worst 70 ms ("th"); first search after start, opening the index: 51 ms |
| Only the open chapter in memory | yes: main keeps none |
| UI never blocks | all four indexes built in 2.1 s (the default in 0.6 s); longest main-thread pause 19 ms; a search during the build waits up to 101 ms |
| No network | none: the code makes no requests |
| First paint 89 / 233 ms | no widget yet; measure from Stage 3 |

The PC was not loaded at that moment; numbers will be higher when it is.

## Stage 2: what exists

| What | Where |
| --- | --- |
| Data model, cleaners, edits, merge, export format (pure) | `src/shared/bible/userdata.ts` |
| Store: `bible-user.json` with 5 rolling backups, export / import, deletions waiting for Undo | `src/main/bible/userstore.ts` |
| Settings `settings.bible` (translation, font, verse numbers, red letter) | `src/shared/bible/settings.ts` |
| Settings › Bible | `src/renderer/pages/settings/bible.ts` |
| Scripture look shared by Settings and the widgets | `src/renderer/common/scripture.{ts,css}` |
| "Keep your Bible data?" when removing a widget | `src/renderer/pages/newtab/edit/keepdata.ts`, `remove()` in `editor.ts` |
| IBM Plex Serif (regular, italic, semibold; SIL OFL 1.1) from github.com/google/fonts | `resources/ibmplexserif_*.ttf`, `OFL-IBMPlexSerif.txt` |
| Widget calls: `ctx.sys('bible.data')`, `ctx.sys('bible.edit', edit)`; event `bibleData` `{ kinds }` says what to read again | `system.ts`, `ipc.ts` |

A Bible widget's catalog entry lists the kinds it shows: `bible: ['saved', 'highlights']`, plus `personal: true`.

### Decisions

- Verses are stored by KJV-numbered key ("John.3.16") without a translation, so a highlight shows in every translation. The WEB's Romans 14:24–26 must be mapped to 16:25–27 when the reader shows it (Stage 4).
- Edits are small operations checked in main, one entry at a time, so two open tabs can't overwrite each other. After a change, pages are told only which kinds changed and read them again.
- Private windows get empty data, can't edit, export or import, and are told so in Settings.
- Import offers Merge (the version changed last wins; plan check-offs are combined, so an unchecked passage can come back) or Replace. Either way the old data is in `bible-user.json.1`. Invalid entries are left out and counted.
- A damaged file falls back to the newest backup; a file with parts this version doesn't understand is copied to `.before-cleaning` first.
- Removing a widget asks only when it's the last widget, on any board, that shows some of your content. Keep is the default and focused; Escape cancels. "Delete" happens 15 minutes later (as long as Undo works), not if the widget is back or another one shows it by then, and after a backup. Removing a whole board, or removing in a private window, always keeps.
- Online translation keys are part of Settings › Bible in the prompt; they come with Stage 7. Per-widget settings (translation, accent, font, glass) come with each widget.
- The full Vertex backup doesn't include Bible data (the prayer list is meant to stay put); the panel says so. Tell me if you'd rather have it included.

### Checked

461 unit tests and 12 off-screen e2e tests; lint, typecheck, build. The panel in light and dark (text 14:1, red 8:1, verse numbers 6.5:1 in dark), and the removal question by temporarily marking the Clock as a Bible widget: Keep, Delete, Escape, Undo. Found and fixed on the way: in edit mode, Escape, Delete and arrow keys acted on the board behind an open dialog.

## Stage 3: what exists

Liquid Glass stages 1–3 are merged into this branch (commit 1b6aaf1); conflicts were only import lines and the edit-mode key check.

| What | Where |
| --- | --- |
| The 377 daily references (references only; text comes from the bundled translations), picking by `dayOfYear % 377`, alternates, "random from my saved verses" | `src/shared/bible/votd.ts` |
| Catalog entries, new gallery category "Bible" | `src/shared/widgets/catalog-bible.ts` |
| Verse of the Day | `src/renderer/widgets/votd.ts` |
| Scripture Search | `src/renderer/widgets/biblesearch.ts` |
| Shared: settings per widget, chapter reading, references for screen readers, crossfade, fitting the type scale | `src/renderer/widgets/lib-bible.ts`, `styles/bible.css` |
| Scripture type scale 13/21/34, line height φ, 55-character measure, 21% wash | `SCRIPTURE`, `WASH` in `src/shared/tokens.ts` |
| "b " in the address bar → `vertex://newtab/#bible=…` → Scripture Search (a toast if no board has one; switches to a board that does) | `bibleKeyword()` in `src/shared/url.ts`, `src/main/palette.ts` (suggestion row), `src/renderer/pages/newtab/biblequery.ts` |
| Setting: Settings › Bible › “b” in the address bar (on by default) | `settings.bible.keyword` |
| `ctx.sys('bible.warm', translation)`: Scripture Search builds the search index when it's on a board | `system.ts` |
| Tests | `tests/unit/bible-votd.test.ts`, `core.test.ts` (keyword), the last e2e test in `widgets.spec.ts` |

### Verse of the Day

- Sizes 1×1, 2×1, 3×2 (default), hero 5×3. Text takes the largest step of 34 / 21 / 13 px that fits; a verse too long even at 13 px starts at the top and scrolls.
- 1×1 and 2×1 (both under 64 px tall on this grid): the reference and the first line; hover or focus opens the whole verse with the actions over the board.
- Actions on hover or focus: Copy (text, reference, translation), Save to My Verses (again removes it), Next (the day's alternates: the next list entries; shared by every tab; back to the first at midnight). New day at local midnight with a 377 ms crossfade (89 ms with reduced motion).
- Settings: Verses from (Vertex's list / my saved verses at random; falls back to the list with a note when there are none), Translation, Scripture font. The accent is the widget style's accent (1, 2 or 3, as for every widget); glass is the platform's per-widget override.
- Private windows: the list only; no Save.
- The list: 377 entries, hand-picked, one span of one chapter each (at most 3 verses), none repeated; the test checks every one is in all four translations. 28 of them are 2–3 verse passages.

### Scripture Search

- Sizes 2×1, 3×2 (default), up to 5×3. A reference ("jn 3 16", "Ps 23", "Gen 1:1–2:3") shows the passage; anything else searches the chosen translation: 13 results, then 21 more at a time, matches in the accent wash. ↑/↓ and Enter open a result (the chapter, with the verse marked), Escape goes back, then clears.
- Under 144 px tall (3×2 and 2×1 on this grid) results open in a panel over the board, below or above the widget, whichever has room; 3×2 shows three example searches in its own space.
- While the index is first built, it says "Preparing the search… n%" and retries every second.

### Checked

504 unit tests, 13 off-screen e2e tests, lint, typecheck, build; also off-screen: every size over a busy wallpaper (Mixed shapes at full density) in Regular and Clear glass, light and dark; Next, Save, Copy (clipboard text checked), the 1×1 hover card, a reference, a search with the keys, Show more, the 2×1 floating panel, and "b 1 cor 13:4-7". No console errors. A warm search takes about 12 ms plus the 144 ms typing pause. Found and fixed on the way: long verses were cut off at the top; the floating panel could run past the bottom of the window; the 1×1 card showed one line only.

### Doesn't match section 1 yet

- ~~Open~~: done in Stage 4.
- **Hero refraction one step stronger** for the 5×3 Verse of the Day: the glass code decides "hero" by widget type only (search, clock, greeting), not by size. Left for Stage 8 or the glass branch.
- **Sizes**: main's Fibonacci sizes are merged (6ef226b, then Vertex 0.2.2): 13 columns, 55 px rows, and the Bible widgets' default/min/max are Fibonacci, as main's widgets-fib test checks. On a 1344 px window 5×3 is 415×191 px, 3×2 is 244×123, 2×1 158×55, 1×1 73×55: most verses land at 13 px and only short ones get 21 or 34.
- **Clear glass in dark mode**: readable over this wallpaper, but no contrast measuring or dimming layer yet (that's Liquid Glass Stage 6 / Bible Stage 8). The reference chip's small accent text on its 13% wash isn't measured over glass.
- Mono at 21 px fits about 33 characters per line in a 5-wide widget, under the 55-character measure: the cap only matters for the reader.

## Stage 4: what exists

| What | Where |
| --- | --- |
| Passage Reader widget | `src/renderer/widgets/reader.ts` |
| Drawing a chapter: headings, paragraphs and poetry lines from the stored line marks, red letter, one span per piece of a verse; parallel rows | `src/renderer/widgets/lib-reader.ts` |
| Verse numbering: translation ↔ KJV-numbered keys (only the WEB's Romans 14:24–26 = 16:25–27 differs) | `src/shared/bible/versemap.ts` |
| The reader's saved place, previous / next chapter across books | `src/shared/bible/position.ts` |
| "Open in Passage Reader": readers on the page register; Verse of the Day and Scripture Search show Open only while one is there | `registerReader`, `openInReader` in `lib-bible.ts` |
| Tests | `tests/unit/bible-reader.test.ts`, the last e2e test in `widgets.spec.ts` |

### How it works

- Sizes 3×2 up to 13×13; default 5×3 (the hero size).
- Toolbar: previous chapter, the place ("Psalm 23", opens the picker), next chapter, translation, Parallel, second translation. The picker takes a typed reference ("rom 8", "Ps 23:4" selects the verse) or a book then a chapter; Escape closes it.
- Text and margin at 1 : 0.618 when the widget is at least 377 px wide (not in parallel). The margin lists your notes on the verses on screen; click one to edit it. A verse with a note has a small accent dot after its number.
- Select: click a verse, Shift+click to extend, click it again to clear; or focus the text, ↑/↓ (Shift to extend), Space or Enter, Escape. The bar under the text then offers highlight in accent 1, 2 or 3 (the same again removes it), remove highlight, note, copy, save to My Verses (again removes it), clear. Highlights are a 21% wash.
- Notes: a sheet over the reader; Ctrl+Enter saves, Escape cancels, saving it empty or Delete removes it.
- Parallel: rows of two translations, verse by verse; the WEB's Romans 14:24–26 sits beside the KJV's 16:25–27, and the WEB's empty 16:25 row is left out. The margin is hidden in parallel.
- Ctrl + / Ctrl − step the text through 13, 21 and 34 px; Ctrl 0 goes back to 13 (Vertex's page zoom doesn't take those keys while the reader has focus).
- Remembers per widget: book, chapter, first verse on screen, translation picked in the toolbar, parallel and its second translation, text size. Changing the translation in the widget's settings wins over the toolbar's.
- Private windows: reading, copying; no highlights, notes or saving shown or made.

### Checked

508 unit tests (every verse of every translation maps to its own key and back), 14 off-screen e2e tests, lint, typecheck, build. Off-screen at 3×2, 5×3 and 7×6 over the busy wallpaper in Regular and Clear, light and dark: select 3–5 by click and Shift+click, highlight, note in the margin, the keys, the picker both ways, Psalm 23's poetry and title, WEB + KJV in parallel at Romans 14, Ctrl+=, the place after a reload, Open from Verse of the Day and from Search. No console errors. Found and fixed on the way: Shift+click made a text selection instead of extending; the place read "Psalms 23".

### Doesn't match section 1 yet

- Default text size is 13 px; 21 is one Ctrl+= away. In a 5×3 with the margin, 21 px Plex Mono fits about 22 characters a line.
- Notes that cover verses in two chapters can't be made (a selection is one chapter), as the data model expects.
- Verse numbers use the widget's accent at small-text contrast, the same as the rest; the brief's "verse numbers in the accent color" is met that way.
- Performance targets (first paint under 89 / 233 ms, jumps under 34 ms) aren't measured yet: Stage 8.

## Stage 5: what exists

Main merged again first (smooth workspace switching).

| What | Where |
| --- | --- |
| Built-in plans, custom plans, the schedule, where you are (catch up / shift, streak, progress) | `src/shared/bible/plans.ts` |
| Verses per chapter (generated from the bundled index; a test checks it) | `src/shared/bible/versecounts.ts` |
| Reading Plan widget and its "Start a reading plan" dialog | `src/renderer/widgets/readingplan.ts` |
| Tests | `tests/unit/bible-plans.test.ts`, the last e2e test in `widgets.spec.ts` |

### Plans

- Gospels in 21 days, Psalms & Proverbs in 34 (two tracks: some psalms and a chapter of Proverbs each day; Proverbs has 31 chapters, so three days have psalms only), New Testament in 89, Whole Bible in 377 (about 3.2 chapters a day), Chronological (377 days).
- **Chronological is my own hand-made order**, approximate, at the level of books and chapter blocks: Job after Genesis 11; Psalm 90 after Deuteronomy; Psalms 1–72 after David's reign, 73–89 with the divided kingdom, 91–150 after the exile; the prophets beside the kings of their time; Ezra–Nehemiah–Esther after the exile; the four Gospels in order; the letters inside Acts. A test checks that it reads all 1,189 chapters exactly once. Tell me if you'd like a published order instead (it'd need a source).
- Your own: any books (in Bible order), 21 / 34 / 89 / 377 days offered first, any length up to the number of chapters.
- Days are spread by verse count with whole chapters, so they're about the same length (Psalm 119 makes the longest day of the 377-day plans). The schedule for a plan, its books and length must never change, because check-offs are stored by day and passage number.

### The widget

- Sizes 1×1 to 5×5; default 3×2. At 3×2 and up: the ring, the plan's name, "Day 12 of 89 · 5 days in a row", options, and the reading with a check box per passage. At 2×1 and 1×2: the ring and the next passage with its check box.
- Missed days, chosen when starting and changeable in the options:
  - **Catch up**: every unfinished day up to today is in the list, today's first: "Today, and 3 earlier days, whenever you like."
  - **Shift**: one day's reading at a time; the plan simply moves on.
- When today's reading is done: "Today's reading is done." and the next day to read ahead.
- Days shown stay in the list, ticked, until midnight, so a tick can be taken back and nothing jumps away under the pointer.
- Clicking a passage opens it in a Passage Reader on the board (a plain label when there's none).
- Options: missed days, show another plan, start another, start this plan again today, delete (both ask first).
- Streak: calendar days in a row with at least one check-off, counting yesterday until today ends. No messages about being behind.
- Private windows: not shown.

### Checked

535 unit tests, 19 off-screen e2e tests, lint, typecheck, build. Off-screen at 2×1, 1×2, 3×2 and 5×5 over the busy wallpaper, Regular and Clear, light and dark: the empty state, the dialog, a plan started three days ago (four days listed), a check-off (exactly one stored), shift, a passage opening in the reader, your own plan of Ruth and James. No console errors. Found and fixed on the way: a ticked day vanished at once (and the list jumped); the earlier days stayed after switching to shift; at 2×1 the list spilled out of the widget and 1×2 showed only the ring.

### Doesn't match section 1 yet

- The ring's percentage is passages read, not chapters (a passage can be several chapters).
- The options menu is a small native list (⋯), not a styled menu.
- No reminder or notification for the day's reading (the brief doesn't ask for one).

## Stage 6: what exists

Main merged first (Vertex 0.2.3).

| What | Where |
| --- | --- |
| Spaced repetition, fill-in, the daily prayer rotation, highlights joined into passages (pure) | `src/shared/bible/memorize.ts` |
| Memory Verse | `src/renderer/widgets/memoryverse.ts` |
| Prayer List | `src/renderer/widgets/prayerlist.ts` |
| My Verses | `src/renderer/widgets/myverses.ts` |
| Tests | `tests/unit/bible-memorize.test.ts`, the last e2e test in `widgets.spec.ts` |

### Memory Verse (1×1 to 5×3; default 2×1)

- Add a verse with + (a reference of up to 5 verses of one chapter, and a translation). Stop learning one with the bin (asks first).
- One card at a time: what's due, most overdue first; otherwise the next one with "Next review in 3 days". Click it, Enter or Space turns it between the reference and the text: a 377 ms turn with a slight overshoot (from the spring tokens); with reduced motion an 89 ms fade.
- Intervals 1, 2, 3, 5, 8, 13, 21, 34, 55, 89 days. Got it: one step on. Missed: two steps back. A new verse is due the day it's added.
- Fill-in follows the step: none at steps 0–1, every 3rd word at 2–3, every 2nd at 4–5, all from 6. A hidden word is a blank of the same length (punctuation stays); click it to see the word, or Show all.
- At 1×1 and 2×1: the reference and a dot when it's due; click to open the card over the board (Escape closes).

### Prayer List (1×1 to 5×8; default 3×2)

- Add or edit: the request, who it's for, a verse (optional). Each shows the person, the verse (opens in a Passage Reader on the board) and the date added.
- Mark answered: it moves to "Answered (n)", folded, with the date; Undo moves it back. Deleting asks first. Nothing is ever removed by itself.
- "Pray for today" (on by default, a setting): three open requests a day, the same all day, every one in turn over the days; shown when there are more than three.
- At 1×1 and 1×2: how many, and the first to pray for.

### My Verses (2×1 to 8×8; default 3×2)

- Saved verses and highlights in one list, newest first. Highlights next to each other in one accent make one passage (Psalm 23:1–2).
- Filters, remembered per widget: All / Saved / Highlights, book, color, tag (book, color and tag from 5×3 up).
- Each row: the reference, translation or "Highlight", tags, and the text (read when the row scrolls into view; highlights in the accent's wash). Click to open in a Passage Reader. Tags… for saved verses; Remove for either (asks first).

### Checked

541 unit tests, 20 off-screen e2e tests, lint, typecheck, build. Off-screen at every size used above over the busy wallpaper, Regular and Clear, light and dark: adding Psalm 119:11, turning the card, Got it (step 1, due in 2 days), a verse at step 4 with every 2nd word blank, a blank revealed, Missed (two steps back), the 1×1 card, five prayers with today's three, one answered with its date, a prayer's verse opening in the reader, saved and highlighted verses with their text, the filters, opening in the reader. No console errors. Found and fixed on the way: on a 3×2 card Got it / Missed were scrolled out of view; prayer actions took width even while hidden; My Verses' 2×1 lost its second line.

### Doesn't match section 1 yet

- The card turn is a CSS transition with an overshooting curve, not a real spring simulation.
- At 3×2 a long memory verse needs scrolling inside the card.
- My Verses has no text search (the brief asks for tag, book and color only).

## Stage 7: what exists

| What | Where |
| --- | --- |
| Turning the ESV's text and API.Bible's JSON into chapters (verses, paragraphs, poetry lines, headings, psalm titles, words of Jesus), USFM book codes, the notices, the ESV storage limit | `src/shared/bible/online.ts` |
| Keys (encrypted with Windows), requests, the cache, FUMS, Settings' IPC | `src/main/bible/online.ts` |
| Chapters: bundled, or online with a fallback to the bundled translation | `bibleChapter()` in `src/main/bible/service.ts` |
| Online ids `esv` and `api`, `ReadingId`, `Attribution`, `fallback` on a chapter | `src/shared/bible/types.ts` |
| `settings.bible.online` (which are set up; never the keys), names | `src/shared/bible/settings.ts` |
| Settings › Bible › Online translations | `src/renderer/pages/settings/bible.ts` |
| The attribution line and label in widgets; reloading when a key is saved or removed | `attributionLine`, `transLabel`, `onOnlineChange` in `lib-bible.ts` |
| Tests | `tests/unit/bible-online.test.ts`, `tests/e2e/bible-online.spec.ts` (a local stand-in for the three services, placeholder text only) |

### What the providers' terms require, and how Vertex does it

I read the ESV API's documentation and conditions (api.esv.org) and API.Bible's documentation and terms (docs.api.bible, api.bible/terms-and-conditions) on 2026-12-02.

- **ESV** (`GET https://api.esv.org/v3/passage/text/`, `Authorization: Token …`):
  - No more than 500 verses or half of any book stored: Vertex keeps chapters least-recently-shown first within 500 verses and under half of each book, and never stores a chapter that is half its book or more (one- and two-chapter books are fetched each time).
  - "ESV" with each quotation, the copyright notice, a link to www.esv.org on each page: every ESV passage shows "ESV · © · esv.org" (the © opens the notice); the full notice is in Settings › Bible › Copyright notices.
  - At most 60 requests a minute: Vertex allows itself 34.
  - Non-commercial use, no changes to the words: the words are shown as sent (headings and footnotes left out, which the terms allow).
- **API.Bible** (`GET https://rest.api.bible/v1/bibles/{id}/chapters/{BOOK.n}?content-type=json`, `api-key: …`):
  - Content no more than 30 days old: older copies are fetched again, deleted at start, and not shown offline.
  - Removed when access ends: removing the key (or choosing another translation) deletes everything read with it.
  - The Bible's copyright, and a visible link to api.bible on the free plan: every passage shows "NLT · © · api.bible" with the notice from the Bible's own metadata.
  - **FUMS**: their terms ask apps to report each passage read. Vertex calls `https://fums.api.bible/f3?t=<token>&dId=<random id for this computer>&sId=<random id for this run>` after each chapter it fetches, with no user id. Settings says so. This is the only request Vertex makes that isn't for text you asked for.
- **NLT**: API.Bible lists it, under a licence from Tyndale; whether your key can read it depends on your API.Bible plan (up to 3 copyrighted Bibles on the free plan, non-commercial). Not checked with a real key.

### How it works

- Nothing is requested before a key is saved (the e2e test checks the stand-in saw no request).
- Saving a key checks it with one small request (ESV: John 1:1; API.Bible: the list of Bibles), then keeps it in `bible-keys.bin`, encrypted with your Windows account. `settings.json` only says that an ESV key exists and which API.Bible translation you chose.
- API.Bible: after the key, choose one of the English translations your key can read; it appears as its own abbreviation (such as NLT) in every translation list, as "api".
- Widgets and Settings › Bible list the online translations once they're set up; widget settings offer "ESV (online, with your key)" and "Your API.Bible translation (online)".
- Without a key or a connection: the default bundled translation, with a note ("ESV isn't available (not connected). Showing the BSB."), or an asterisk with that note as a tooltip in small widgets. What's stored still shows offline.
- Search always uses a bundled translation (online translations aren't indexed).
- Requests go through the widget network transport (checked addresses, no cookies, no proxy, a timeout and a size cap), only to the three hosts.

### Checked

548 unit tests (the parsers with placeholder replies shaped like the documented ones, the storage limit, settings), 21 off-screen e2e tests. The online test: a wrong key refused, keys saved, the key not in settings.json or readable in its file, both translations in readers with their notices, FUMS called with the token, the ESV cache file written, offline (stored chapter still shown, a new one falls back with the note), removing the ESV key deletes its cache. **Not checked against the real services** (no keys here).

### Doesn't match section 1 yet

- Not tried with real keys or real replies: the ESV's text layout (paragraphs and poetry) and API.Bible's JSON for a whole chapter follow their documentation's examples; small differences may need fixing on first real use.
- API.Bible's documentation names the FUMS token `fumsToken` on one page and lists `fums` / `fumsId` on another; Vertex sends whichever is there.
- One API.Bible translation at a time.
- Several ESV widgets on one page could together show more than 500 verses in theory (each shows a chapter at most).

## Stage 8: what exists

Glass, accessibility and performance, checked against sections 5 to 7 of the brief.

| What | Where |
| --- | --- |
| Hero by size: Verse of the Day at 5×3 or larger is a hero element (radius 34, refraction one step stronger), like the search bar, clock and greeting | `isHero`, `HERO_AT` in `src/shared/glass.ts`; the compositor and `host.ts` (re-styles when a resize makes it one) |
| Words of Jesus follow a widget whose text flipped to suit the wallpaper (`--s-red`, set from the glass legibility's `data-ink`) | `common/scripture.css`, `styles/bible.css` |
| Focus rings 2 px in Accent 1 in every Bible widget, its panels and the plan dialog | `styles/bible.css` |
| The progress ring's motion follows reduced motion | `styles/bible.css` |
| Timings: `performance.measure('bible:…')` for each widget's first paint, reference jumps and searches | `timer()` in `lib-bible.ts` |
| Tests | `tests/unit/bible-glass.test.ts` |

### Section 5, glass

- Every Bible widget uses the page's glass and the platform's per-widget override (right-click › Glass › Custom…), and the 5×3 Verse of the Day is one step stronger in refraction with the hero radius.
- Contrast safety comes from the glass branch's adaptive legibility (merged with main): text flips to dark or light per widget and a dimming layer is added when contrast would fall under 4.5:1. Checked in pixels with Clear glass, dark mode, over a plain white wallpaper: scripture 17.9:1, verse numbers 15.7:1, every Bible widget flipped to dark text, the words of Jesus in the dark red.
- Highlights: a 21% accent wash.

### Section 6, accessibility

- Everything is reachable by keyboard (checked stage by stage), with a 2 px focus ring in Accent 1.
- Reader text zoom: Ctrl + / Ctrl − / Ctrl 0 along 13 → 21 → 34 (Stage 4).
- Screen readers hear references in full ("John chapter 3, verse 16", "Psalm 23, verses 1 to 3"): passages, results, check boxes, cards, rows and the live announcements; the short forms are only visual.
- Reduced motion: the Verse of the Day crossfade and the memory card turn become 89 ms fades (checked: the card's turn is 89 ms with reduced motion on), and the ring doesn't animate.

### Section 7, performance (off-screen, this PC, busy)

| Target | Measured |
| --- | --- |
| First paint under 89 ms warm, 233 ms cold | Cold: Verse of the Day 51 ms, Passage Reader 50–72 ms, Scripture Search 106 ms (until its box is drawn); warm (page reloaded): 25–89 ms. The list widgets (plan, memory, prayers, My Verses) 1–4 ms from their data. |
| Reference jump under 34 ms | 8–16 ms (typing to passage shown) |
| Full-text search under 144 ms | 30–61 ms (typing pause excluded; the index already built) |
| Bundled data under 21 MB | 5.0 MB |
| Only the open chapter in memory per reader | The reader keeps its chapter (and the second translation's in parallel); the page shares a cache of the last 5 chapters read by any Bible widget, so Next and back don't read the book again. |
| No network without an online key | Checked by the e2e test (Stage 7) |

### Checked

585 unit tests, 21 off-screen e2e tests, lint, typecheck, build; the off-screen script for this stage (timings cold and warm, hero radius, focus ring colour, contrast in pixels, red letter under a flip, reduced motion).

### Doesn't match the brief, all stages

- The online translations haven't been tried with real keys (Stage 7).
- The reader's warm first paint was at the 89 ms target on this busy PC (88.6 ms once, 49 ms another time).
- The memory card turn is an overshooting ease, not a spring simulation (Stage 6).
- Chronological plan order is my own (Stage 5).
- Default reader text is 13 px (21 is one Ctrl+= away), because 21 px mono is only about 22 characters a line next to the notes margin at 5×3.

## Later stages need from elsewhere

- From `liquid-glass` (stages 1–3 merged): the contrast dimming layer (its Stage 6) and a size-aware "hero" for refraction.

## Open points

- Main merged up to Vertex 0.2.2 (4903715). All 525 unit and 17 off-screen e2e tests pass on the merged tree; the Bible widgets look right at 1×1 to 8×5 on the 13-column grid.
- **NLT** (you asked for it): it's copyrighted by Tyndale House, so its text can't be bundled. Tyndale's own API (api.nlt.to) closes on January 1, 2027, so it isn't an option either. The remaining way is Stage 7: API.Bible with your own key, if API.Bible offers the NLT for that key (not checked yet).
- Footnotes are not kept (the prompt doesn't ask for them). They explain the left-out verses; the reader could say "not in this translation" instead.
- The marking of words the translators added (KJV italics) is not kept.
