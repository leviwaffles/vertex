# Liquid Glass: progress

Read this first when resuming. The request is `LIQUID-GLASS.md`. One stage at a time, on branch `liquid-glass`; the user says when to start the next.

| Stage | State |
| --- | --- |
| 1 Tokens and settings model | done (2026-12-01) |
| 2 Wallpaper layer | done (2026-12-01) |
| 3 CSS fallback glass | not started |
| 4 WebGL2 GlassCompositor | not started |
| 5 Liquid merging and motion | not started |
| 6 Adaptive legibility | not started |
| 7 System integration and polish | not started |

## Stage 1: done

- `src/shared/tokens.ts`: every Fibonacci / φ number and glass constant. `tokenVars()` gives CSS its variables; nothing uses them until Stage 3.
- `src/shared/glass.ts`: settings, defaults, variant presets, validation, `effectiveGlass` (`{...global, ...overrides}`), hero refraction. Pure.
- Global settings: `settings.newTab.glass`. Per widget: `WidgetInstance.glass`, overridden keys only, validated on every load, put and import.
- Settings › New Tab › Glass: all nine controls from §5 plus an on/off switch, seven search entries (also in the command palette), and a note that nothing is drawn yet. "Reset this section" covers it.
- No settings or boards migration: both additions are optional and filled with defaults.
- Nothing on the board changes, with glass on or off (compared: each widget's classes, inline style, box and computed look).
- Checks: lint, typecheck, 301 unit tests (18 new), build. Off-screen app check 27/27: defaults for an older profile, every variant, stops, saved and kept after a restart, live in an open new tab, bad values repaired in main, overrides on a board and a duplicate, search, reset, no console errors. Light and dark screenshots. The existing e2e suite: 9 of 9.

## Stage 2: done

- Four wallpapers (Settings › Background › Wallpaper, each board's own background, palette search): **theme shapes** (today's generated background), **image**, **animated gradient**, **solid color** (theme, an accent, or any color). Stored in the existing background settings (two new fields, defaults filled in; boards, exports and share codes validated).
- Gradient: two blobs per accent, 34 s loop, 18 frames a second, drawn at 144 px in floats and scaled up. 38% accent on the theme background, so the theme's main text stays at 4.5:1 or better on every built-in theme and palette (tested). The existing Motion switch, reduced motion and a hidden page stop it.
- `src/renderer/pages/newtab/wallpaper.ts` owns the wallpaper (moved out of `main.ts`); `src/shared/wallpaper.ts` has the pure parts.
- Glass on: fixed and parallax boards move the wallpaper at 0.618 of the scroll; boards set to Scrolls keep that; solid and reduced motion stay still. Images are never taller than 1.618 screens, so on boards longer than two screens they move slower than 0.618 instead of zooming in without end. Glass off: exactly as before (0.35 for Parallax boards).
- Blur levels 0, 2, 3, 5, 8, 13 px: made on demand from an opaque copy of the wallpaper, kept until it changes, at reduced resolution. Nothing asks for them until Stage 4, so they cost nothing now. The new tab may now read background images (CORS header for vertex://newtab only), which drawing them needs.
- Fixed on the way: after switching from shapes to an image on an open page, the old shapes stayed on top; the hidden shapes canvas kept animating under an image.
- Checks: lint, typecheck, 316 unit tests (15 new), build, e2e 9 of 9. Off-screen 41/41: every control, live changes, all seven picture types compared with the page itself (mean difference at most 0.6 of 255), parallax and cover at the bottom of a long board, 0 draws when still, no console errors. Light and dark screenshots.
- Blur levels, 1344 × 814, including finishing the drawing: 14 to 27 ms; the first one in a fresh page 113 to 163 ms on a busy PC (warm-up), so **the very first is sometimes over the 144 ms target**. Not measured on a quiet PC or a 4K screen.

## Where the prompt and Vertex differ

Chosen to keep existing boards as they are.

| Prompt | Vertex today | Choice |
| --- | --- | --- |
| Glass is the page's look, Regular by default | Boards have their own surfaces | **An on/off switch, off by default.** Regular is the variant once it's on. |
| Solid = opaque cards | Surfaces solid / soft / glass / outline / ghost | "Off" and "Solid" are different: off = your surfaces as now, Solid = opaque cards everywhere. The existing `glass` surface stays as it is. |
| `widget.overrides` | `WidgetInstance` with `style` | Own field, `glass`, so Reset style, Paste style and presets don't touch it. |
| Variant table and separate sliders | | Picking a variant also writes its blur, refraction and tint strength (for a widget too, as overrides). So the merge rule stays exactly `{...global, ...overrides}`. Solid writes only the variant. |
| Regular has an 8% tint, no tint given | | Default tint is Auto. Tinted picks Accent 1 unless an accent is chosen. |
| "Same controls" per widget | | Performance is page-wide only: it picks the render path for the whole canvas. Default Balanced (not stated). |
| Hero "one step stronger" | | +20 points (the gap between variants), at most 100. Search, clock, greeting. Only when the widget has no refraction of its own. |
| Sizes 1×1…5×3, 1:1.618 cells, 13 px gutter | 12 columns, 60 px rows, 12 px gaps, free-form sizes and boards | Layout is untouched. The sizes are tokens, for use as optional presets. |
| Radii 34 / 21 / 13 / 8 | `layout.radius`, per-widget and default radius | Proposed: glass uses the tokens unless a widget sets its own radius. Off: nothing changes. |
| Wallpaper, 0.618 parallax, always fixed | Backgrounds generated or image; per board fixed / scroll / parallax at 0.35 | "Theme background" is the generated background; gradient and solid are new kinds. 0.618 only while glass is on; boards set to Scrolls keep that. |
| Text follows the wallpaper's luminance | `--w-ink`, `--w-ink-s` per theme | Proposed for Stage 6: set the same variables per widget, so widgets need no changes. |

## Open points for the user

1. When glass is on, do Ghost and Outline widgets (your clock, search and greeting are Ghost) become glass? Proposed for Stage 3: yes for search, clock and greeting; others stay bare unless they have their own glass setting.
2. Should new profiles start with glass on once it's drawn? Proposed: ask at Stage 3; existing profiles stay off.
3. "1:1.618" could be a tall or a wide cell. The token reads it as width:height. It matters only for size presets.
4. "My launcher themes": read as Vertex’s own themes and shapes. Say so if you mean themes from the Android launcher.
5. Solid accents and strong gradients can make text outside cards hard to read until Stage 6 (secondary text and accent-colored clocks already lose some contrast on the gradient).

Found, not fixed: **a workspace’s own background is dropped whenever settings are saved or loaded** (`normalizeSettings` keeps only simple values there). It was so before glass.

## Not there yet

- Design intent §1: still no glass, so no lensing, highlights, motion, adaptive text or concentric corners. "The wallpaper is never glass" and the moving wallpaper hold.
- No per-widget popover or accent dot: overrides work in the data but have no controls until Stage 3 ("per-widget overrides end to end").
- An older Vertex opening a newer profile drops the glass settings and overrides when it saves.
