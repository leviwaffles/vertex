# Bible widgets — progress

Read this first when resuming. The request is `BIBLE-WIDGETS.md`; the platform is in `WIDGETS.md` and `WIDGETS-GUIDE.md`. Work happens in the worktree `Vertex-bible`, branch `bible-widgets`. Stages are done strictly in order; stop after each one and wait for "next".

## Status

| Stage | State |
| --- | --- |
| 1 Data layer | done |
| 2 User-data store, export/import, Settings › Bible | not started |
| 3 Verse of the Day, Scripture Search | not started |
| 4 Passage Reader | not started |
| 5 Reading Plan | not started |
| 6 Memory Verse, Prayer List, My Verses | not started |
| 7 Online translations | not started |
| 8 Glass, accessibility, polish | not started |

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

## Later stages need from elsewhere

- From `liquid-glass` (not on this branch): the Fibonacci tokens file (type scale 13/21/34, line height 1.618, radii 21/13/8, padding 8/13, durations 89/144/233/377 ms), the glass settings with per-widget overrides, the contrast dimming layer, the "hero one step stronger" rule, and the Fibonacci grid sizes. Stage 3 should start after that branch is merged; don't make a second tokens file.
- IBM Plex Serif font files and license (Stage 2 or 4): a download, so ask first.
- The 377-verse daily list (Stage 3): references only, chosen by hand, checked against all four translations.
- Chronological plan order (Stage 5): needs a source or a hand-made order.

## Open points

- **Cell for the Fibonacci sizes** (Stage 3): `liquid-glass` leaves the platform's 12 columns and 60 px rows as they are and has the sizes only as tokens (`WIDGET_SIZES`, cell 1:1.618, 13 px gutter). Stage 3 must map one Fibonacci cell to grid units. Whether a cell is wide or tall is also open there (the token reads it as tall).
- The tokens file has no type scale or scripture line height (13/21/34, 1.618) yet; Stage 3 adds them to that file after the merge.
- **NLT** (you asked for it): it's copyrighted by Tyndale House, so its text can't be bundled. Tyndale's own API (api.nlt.to) closes on January 1, 2027, so it isn't an option either. The remaining way is Stage 7: API.Bible with your own key, if API.Bible offers the NLT for that key (not checked yet).
- Footnotes are not kept (the prompt doesn't ask for them). They explain the left-out verses; the reader could say "not in this translation" instead.
- The marking of words the translators added (KJV italics) is not kept.
