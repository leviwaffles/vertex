Vertex — Bible Widgets for the New Tab (Claude Code prompt)
Paste everything below the line into Claude Code from the Vertex project root.
You are adding a family of Bible widgets to the New Tab page of Vertex, my Windows desktop browser built on Electron. Vertex already has, or is getting, a scrollable widget grid on the new tab page plus an Apple-style Liquid Glass material with one global setting and per-widget overrides. Plug into those systems. Do not build a parallel widget system. If something these widgets need is missing (widget registry, settings store, glass tokens), add the smallest version that fits the existing architecture, then continue. Match the codebase's language, framework and file structure, and don't introduce a new UI framework.
Work through the stages at the bottom. Finish and verify each stage before starting the next, and stop after each stage to summarize what changed.
1. Design intent

* These widgets should feel calm and reverent, like opening a well-made study Bible, not like a notification feed. Use generous whitespace, slow motion and no badges shouting for attention.
* Typography is IBM Plex Mono for UI. For scripture text only, offer an optional serif reading face (bundle IBM Plex Serif so the family matches). The default is Plex Mono. Users switch in settings.
* Vertex has three user-defined accent colors. Verse references, highlights and progress use them, and every widget lets the user choose which accent (1, 2 or 3) it uses.
* Every widget sits on the existing Liquid Glass layer and respects the global glass setting plus per-widget overrides. Scripture text must pass the adaptive-legibility rules (4.5:1 contrast minimum).
* Works fully offline by default.

Golden ratio / Fibonacci system (required)
Reuse the existing Vertex tokens file. Don't add hard-coded values. Everything comes from the Fibonacci sequence (1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233, 377…) and φ = 1.618:

* Type scale is a golden-ratio scale: body 13px → verse text 21px → hero verse 34px (each step ≈ ×1.618). Line height for scripture is 1.618.
* Reading measure: scripture lines cap at ~55 characters. In the Passage Reader, the text column and margin split 1 : 0.618.
* Radii, padding and gutters use the existing tokens (widget radius 21, inner 13, chips 8, padding 8/13).
* Widget sizes use the existing Fibonacci grid cells (1×1, 2×1, 1×2, 3×2, hero 5×3).
* Motion durations: 89, 144, 233, 377ms. Verse crossfades use 377ms.
* Reading plans default to Fibonacci-friendly lengths: 21, 34, 89 and 377 days (the last is a full-Bible plan at ~3.2 chapters/day).

2. Scripture data layer
Bundled translations (offline, public domain)
Bundle these as compressed JSON (or a single SQLite file via `better-sqlite3` if the project already uses native modules) under `resources/bible/`:

* BSB: Berean Standard Bible (public domain since 2023). Default.
* KJV: King James Version
* WEB: World English Bible
* ASV: American Standard Version

Schema: `translation → book → chapter → verse → text`, plus a books table (canonical order, OSIS id, full name, common abbreviations, chapter counts). Load lazily: only the open book/chapter goes into memory. Build a full-text search index at first run (SQLite FTS5 or a prebuilt inverted index) in a background worker so the UI never blocks.
Optional online translations
Settings → Bible → Online translations: the user can paste their own API key for ESV API (api.esv.org) or API.Bible. Store keys with Electron `safeStorage`, never in plain JSON. Cache fetched passages on disk with the attribution text each provider requires, and show that attribution under the passage. If offline or the key is missing, fall back to the default bundled translation silently, with a small note.
Reference parser
Write a robust parser that accepts: `John 3:16`, `jn 3 16`, `1 Cor 13:4-7`, `Ps 23`, `Romans 8:28-39`, `Gen 1:1–2:3` (cross-chapter), comma lists (`Mt 5:3,5,7`) and roman numerals (`I John 1:9`). Unit-test it with at least 34 cases.
3. The widgets
Each widget registers with the existing widget registry, declares its allowed sizes, and keeps its own settings (translation, accent 1/2/3, font, glass override).
3.1 Verse of the Day (1×1, 2×1, 3×2, hero 5×3)

* Deterministic daily verse from a bundled curated list of 377 verses, so it's the same all day on every launch. Picked by `dayOfYear % 377`. The user can switch to "random from my saved verses."
* Shows the verse text plus a reference chip in the chosen accent. At 1×1, show the reference plus the first line and expand on hover.
* Actions (hover row): Copy (text + reference), Save to My Verses, Open in Passage Reader, Next (cycles through today's alternates; resets tomorrow).
* Changes at local midnight with a 377ms crossfade.

3.2 Reading Plan (2×1, 1×2, 3×2)

* Built-in plans: Chronological, Gospels in 21 days, New Testament in 89 days, Psalms & Proverbs in 34 days, Whole Bible in 377 days. Users can also build a custom plan (pick books, pick a length).
* Shows today's reading, a check-off per passage, a progress ring in the chosen accent, and a streak counter.
* Missed days: the user chooses catch up (stack missed readings) or shift (push the schedule). No guilt-trip messaging.
* Clicking a passage opens the Passage Reader at that spot.

3.3 Passage Reader (3×2, hero 5×3)

* A compact in-tab reader: book/chapter picker, translation switcher, previous/next chapter, verse numbers as small superscripts in the accent color.
* Text column and margin at 1 : 0.618. The margin shows the user's notes for the visible verses.
* Select verses to highlight (choose accent 1/2/3), note, copy or save.
* Parallel mode: two translations side by side, verse-aligned.
* Remembers the last position per widget instance.

3.4 Scripture Search (2×1, 3×2)

* One input that does both: if the text parses as a reference, jump to it. Otherwise, run a full-text search across the chosen translation.
* Results show reference plus a snippet with the match highlighted in the accent color. Keyboard navigable (↑/↓/Enter). Show the top 13 results, then "show more" in batches of 21.
* Optional: register a Vertex omnibox keyword (`b `, e.g. `b john 3:16`) that routes to this search.

3.5 Memory Verse (1×1, 2×1)

* The user picks verses to memorize. The card flips (spring motion) between the reference and the text.
* Spaced repetition on Fibonacci intervals: review after 1, 2, 3, 5, 8, 13, 21, 34, 55, 89 days. "Got it" advances one step, "Missed" drops back two.
* Fill-in mode: hides every 3rd word, then every 2nd, then all of them, as the user progresses.

3.6 Prayer List (1×2, 3×2)

* A simple list: request, optional person, optional linked verse, date added.
* Mark items Answered (moved to an "Answered" section with the date, kept, never deleted automatically).
* An optional daily "pray for" rotation surfaces 3 items a day.
* Stored locally only. Never synced or sent anywhere.

3.7 My Verses (2×1, 3×2)

* Saved verses and highlights, filterable by tag, book or accent color. Click to open in the reader.

4. Shared data and settings

* Use the existing Vertex settings store for widget settings. Put user content (highlights, notes, saved verses, prayer list, plan progress, memory schedule) in a separate local database or JSON file under the app's userData folder so it survives widget removal.
* Settings → Bible: default translation, scripture font (Plex Mono / Plex Serif), verse number style, red-letter text on/off (only for translations whose data carries it, otherwise hidden), online translation keys, and Export / Import of all Bible user data as one JSON file.
* Removing a widget asks whether to keep its data (default keep).

5. Glass and visual integration

* Every Bible widget uses the global glass setting by default and supports the existing per-widget override (right-click → Glass → Custom…).
* The hero Verse of the Day defaults one step stronger in refraction, like the other hero elements.
* Scripture text in Clear glass mode gets the existing contrast-safety dimming layer whenever contrast would drop below 4.5:1.
* Highlights render as a soft accent wash at 21% opacity. No harsh fills.

6. Accessibility

* All actions are keyboard reachable, with a visible 2px focus ring in Accent 1.
* The reader supports text zoom (Ctrl +/−) along the golden type scale: 13 → 21 → 34.
* Screen-reader labels read references in full ("John chapter 3, verse 16", not "Jn 3:16").
* Reduced motion: card flips and crossfades become 89ms fades.

7. Performance targets

* First paint of any Bible widget is under 89ms with warm data and under 233ms cold.
* Reference jumps are under 34ms. Full-text search returns under 144ms on the full Bible.
* Bundled data stays under 21MB total. Only the open chapter is held in memory per reader.
* No network requests at all unless the user has entered an online-translation key.

8. Build stages

1. Data layer. Bundle BSB, KJV, WEB and ASV. Books table, lazy loader, reference parser with 34+ tests, background search index.
2. Shared user-data store. Highlights, notes, saved verses, prayer list, plan progress, memory schedule. Export/Import. Settings → Bible panel.
3. Verse of the Day + Scripture Search. Register with the widget registry, all sizes, actions, omnibox keyword.
4. Passage Reader. Picker, navigation, highlights, notes margin at 1 : 0.618, parallel mode.
5. Reading Plan. Built-in Fibonacci-length plans, custom plan builder, catch-up/shift, progress ring, streak.
6. Memory Verse + Prayer List + My Verses. Fibonacci spaced repetition, fill-in mode, answered prayers.
7. Online translations (optional). ESV / API.Bible with user keys in `safeStorage`, caching, attribution, offline fallback.
8. Glass, accessibility and polish. Glass overrides, contrast safety, reduced motion, screen-reader labels, performance checks against section 7.

After each stage, run Vertex, add the new widgets to a new tab, check them in at least two glass variants (Regular and Clear) over a busy wallpaper, and list anything that doesn't yet match section 1.
