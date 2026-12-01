# Liquid Glass: progress

Read this first when resuming. The request is `LIQUID-GLASS.md`. One stage at a time, on branch `liquid-glass`; the user says when to start the next.

| Stage | State |
| --- | --- |
| 1 Tokens and settings model | done (2026-12-01) |
| 2 Wallpaper layer | not started |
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
| Wallpaper, 0.618 parallax, always fixed | Backgrounds generated or image; per board fixed / scroll / parallax at 0.35 | Proposed for Stage 2: "theme background" is today's generated background; gradient and solid are new kinds; 0.618 only while glass is on, and boards set to Scroll keep it. |
| Text follows the wallpaper's luminance | `--w-ink`, `--w-ink-s` per theme | Proposed for Stage 6: set the same variables per widget, so widgets need no changes. |

## Open points for the user

1. When glass is on, do Ghost and Outline widgets (your clock, search and greeting are Ghost) become glass? Proposed for Stage 3: yes for search, clock and greeting; others stay bare unless they have their own glass setting.
2. Should new profiles start with glass on once it's drawn? Proposed: ask at Stage 3; existing profiles stay off.
3. "1:1.618" could be a tall or a wide cell. The token reads it as width:height. It matters only for size presets.
4. 0.618 parallax: the prompt says the wallpaper moves at 61.8% of scroll speed. That moves faster than today's 0.35, so the background slides less against the widgets.

## Not there yet

- Design intent §1: nothing is drawn, so none of it shows (lensing, highlights, motion, adaptive text, concentric corners).
- No per-widget popover or accent dot: overrides work in the data but have no controls until Stage 3 ("per-widget overrides end to end").
- An older Vertex opening a newer profile drops the glass settings and overrides when it saves.
