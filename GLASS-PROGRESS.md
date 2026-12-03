# Liquid Glass: progress

Read this first when resuming. The request is `LIQUID-GLASS.md`. One stage at a time, on branch `liquid-glass`; the user says when to start the next. **All seven stages are done**; the branch is local only (never pushed), with main merged in at Stage 6.

| Stage | State |
| --- | --- |
| 1 Tokens and settings model | done (2026-12-01) |
| 2 Wallpaper layer | done (2026-12-01) |
| 3 CSS fallback glass | done (2026-12-01) |
| 4 WebGL2 GlassCompositor | done (2026-12-01) |
| 5 Liquid merging and motion | done (2026-12-01) |
| 6 Adaptive legibility | done (2026-12-02) |
| 7 System integration and polish | done (2026-12-02) |

## Stage 1: done

- `src/shared/tokens.ts`: every Fibonacci / φ number and glass constant. `tokenVars()` gives CSS its variables.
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

## Stage 3: done

- The four variants in CSS (`newtab/glass.css`): frost (`backdrop-filter` blur and φ saturation), tint, a thin veil of the theme surface, lit rim, glint, Solid as opaque cards. It's the only path for now, in every Performance mode.
- Pure part in `src/shared/glass.ts` (`isGlass`, `glassStyle`); applied in `runtime/host.ts`. A Search widget's glass is its bar; every other widget's is its frame.
- Which widgets: cards. Ghost and Outline ones stay bare, except search, clock and greeting (the proposal from Stage 1, not answered yet) and any widget given its own glass. Not inside groups and stacks (the container is the glass), in gallery previews, or on the board over a page.
- Radii 34 / 21, padding 13, inner corners = radius less padding, unless the widget sets its own radius or padding.
- Auto tint = the wallpaper's average color, followed live.
- Cursor light (`runtime/light.ts`): rim and glint follow the cursor. Still with reduced motion; nothing runs while the cursor rests.
- Per widget: right-click › Glass › Use page default / Custom…; popover with the same controls (no Performance), marks on the keys the widget sets, Reset to default, 5 px Accent 1 dot. Undo, Esc, click away, keyboard, live updates from other pages. The menu shows only while glass is on.
- The search bar shows a 2 px Accent 1 ring when focused (§8).
- Fixed on the way: sliders in the new tab's panels didn't fill up to the knob.
- Checks: lint, typecheck, 321 unit tests (5 new), build, e2e 9 of 9, Stage 2's 41 of 41. Off-screen 46 of 46, including: with glass off again, every widget exactly as before; no console errors. Screenshots of every variant on an image in light and dark, Regular on shapes and gradient.
- Scrolling 34 widgets with the cursor over them: 63 ms a frame at first, now 4 ms, the same as glass off (off-screen, this PC's GPU). The causes: variables set on the page and on each frame that restyled everything in them, and repainting every rim on every frame. **Not measured on integrated graphics or a visible window.**

### Doesn't match the design intent yet

- Lensing, chromatic edge, merging: not in the CSS path (Stages 4, 5). Refraction strength only makes the rim brighter here.
- It is frosted glass with a lit rim, so "don't settle for ordinary frosted-glass cards" isn't met until Stage 4.
- Nothing springs, lifts or stretches yet (Stage 5).
- Text doesn't adapt (Stage 6): over a busy picture, secondary text and accent-colored text are hard to read, and **Clear in dark mode over a bright picture is barely readable**. A soft halo behind text (the existing Readability switch) is all there is.
- "Performance" changes nothing yet; Windows transparency, battery and the focus ring everywhere are Stage 7.
- While scrolling, only rims near the cursor follow the light; the rest catch up when scrolling stops.

## Stage 4: done

- `src/shared/lens.ts` (pure: bevel 13 to 21 px, glass depth, `bend()` = Snell's law at index 1.5 on a squircle edge, shape packing, canvas placement, overlap). `newtab/glass/`: `shaders.ts`, `gl.ts` (WebGL2: programs, blur levels, drawing), `compositor.ts` (what, when, fallback).
- One WebGL2 canvas behind the board draws every glass widget as a rounded-rectangle SDF, one instanced quad each, read from a float texture: lens refraction at the rim (strongest at the edge, none in the middle), chromatic edge (B bends 8% more than R, rim only), frost from the blur level that matches, φ-ish saturation, the theme's surface veil (thinner at the rim), tint that keeps the brightness contrast, hairline, rim light facing the light (top left, or the cursor within 377 px), a faint shade on the far rim, a soft glint under the cursor.
- **Choice:** the canvas draws only the glass, not the wallpaper (the prompt says both). It scrolls with the page, 144 px taller than the window at each end, so glass can't lag behind the text on it while Chromium scrolls on its own thread; the wallpaper keeps its own elements and its parallax. Only what's seen through the glass is redrawn while scrolling.
- Blur levels are now made in WebGL (mipmapped source, two Gaussian passes per level, only the levels in use). `Wallpaper.picture()` replaces `blurLevels()`. Gradient and solid wallpapers skip blurring: they're a 144 px picture.
- Render on demand: a frame only for scroll, a cursor near glass, layout, a widget's look, wallpaper frames, and while transitions, animations or a drag run. 0 draws at rest. DPR at most 2.
- Shapes follow ResizeObserver, layout, transitions and animations (their end times), dragging, the edit panel; widgets the runtime's IntersectionObserver has out of view aren't drawn.
- CSS glass stays for: no WebGL2 (or only a software one), Battery saver, a lost context (until it's restored; after 3 losses for good), an error. And per widget: Solid, pinned (it must blur the widgets passing under it), hover-only (fades by itself), on freeform boards a widget lying on another one. The canvas fades with peek and board switching.
- `window.vxGlass`: `stats` (draws, shapes on screen, path, why) for the Stage 7 overlay.
- Settings note updated.
- Checks: lint, typecheck, 327 unit tests (6 new), build, e2e 9 of 9. Off-screen `glass-s4.cjs` 32 of 32: path, which widgets, frames clear, 0 idle draws, cursor redraws only near glass, reduced motion keeps the light still, canvas covers the window and glass sits on its widget at top / middle / bottom (0 px off), refraction and chromatic change the edge's pixels, per-widget overrides, drag, scaled to fit, freeform overlap, animated gradient (18 a s) and shapes (31 a s), Battery saver, lost and restored context, glass off again exactly as before, no console errors. Stage 3's 46 of 46 now run in Battery saver (the CSS path); Stage 2's 40 of 40 (the blur checks now on the WebGL levels).
- Timings (off-screen, this PC's GPU): blur levels for a new wallpaper 1.4 to 4.3 ms (target 144); scrolling 34 widgets 4.2 ms a frame, the same as CSS and glass off; one draw of 30 shapes 0.5 ms; one animated-shapes wallpaper frame for glass 1.3 ms. **Not measured on integrated graphics or a visible window.**

### Doesn't match the design intent yet

- No merging, no springs, no stretch (Stage 5). The edge's shadow is still CSS, per widget.
- Text doesn't adapt (Stage 6): **Clear in dark mode over a bright picture is unreadable**, and clear glass on a busy picture is busy behind text.
- The lens is only in the bevel; Apple's glass also magnifies a little across the middle of small controls.
- Pinned and hover-only widgets, and a widget on another one, have no lens.
- Battery/Balanced and Windows transparency are Stage 7; Balanced and Full draw the same for now.
- Many open new tabs share a limit of WebGL contexts per process; a tab whose context is taken away shows CSS glass until it reloads.

## Stage 5: done

- `src/shared/spring.ts`: one spring for everything (stiffness 233, damping 21, fixed 1/240 s sub-steps, so it's the same at any frame rate; overshoots under 10%). `src/shared/lens.ts`: `mergeNeighbors`, `smin`, `droplet`, `gap`. `newtab/glass/motion.ts`: the motions. The shader gained smooth-min merging and the focus ring.
- **Merging:** shapes flow together with a polynomial smooth-min over 21 px. Each pixel of a merged shape is drawn once, by whichever shape it's closer to; up to 4 neighbors each, read from the shapes texture. The lens bends along the merged edge, so a neck forms as shapes pull apart.
- **Choice:** only shapes where one is moving merge (dragged, growing, shrinking, the emerging popover). The board's gaps (12 px, 13 on main) are narrower than 21 px, so merging everything at rest would make every board one blob. Liquid merging off (page or widget) stops it.
- **Hover** lifts a glass widget to 1.02 (the CSS `scale` property, so the editor's drag transform is untouched) and brightens its rim. **Press** squashes to 0.98, then springs back. Not in edit mode, nor on the search widget.
- **Search focus:** the bar's glass stretches 13 px each side and 5 px up and down. The radius grows with it (concentric), and refraction kicks up about 15% for a moment, then settles. On the canvas only the glass stretches, not the text, and the 2 px Accent 1 focus ring is drawn on the stretched glass. On the CSS path the bar scales.
- **Add / remove:** a new widget grows from a droplet (a circle of 1/φ² its short side) while its content fades in. A removed one shrinks into a droplet and fades. Not on another board, nor for more than 3 at once (clean mode, another tab's changes), nor in the first second of the page.
- **Popover:** comes out of the widget's edge nearest to it. On the canvas a droplet merges out of the widget and grows into the popover's shape, then the real popover fades in on top. On the CSS path the popover grows out of the widget.
- Reduced motion: no springs, lift, stretch or droplets; the popover fades in over 89 ms. Glass off: none of it.
- Fixed on the way: the CSS light measured the cursor in the wrong units on a lifted widget.
- Checks: lint, typecheck, 335 unit tests (8 new), build, e2e 9 of 9. Off-screen `glass-s5.cjs` 34 of 34: hover lift on a spring and its glass with it, press, release, leave, 0 draws once settled, search stretch, boost, ring, unscaled text, droplets in and out, none on a board switch, drag merges with a neighbor and separates when pulled away, nothing merged at rest, merging off, popover emergence on both paths, Battery saver, reduced motion, glass off exactly as before, no console errors. Stage 4's 32/32, Stage 3's 46/46, Stage 2's 40/40 again.
- Timings: unchanged (34 widgets scroll at 4.2 ms a frame; a draw 0.5 ms). Not measured on integrated graphics.

### Doesn't match the design intent yet

- Merged shapes take each side's own look, so two widgets with different tints show a seam in the neck. The neck has no shadow (shadows are still CSS, per widget).
- While dragging, a widget's glass merges with neighbors, but their text shows through it where they overlap: the canvas is behind all text.
- Text doesn't adapt yet (Stage 6).
- The CSS rim light lags up to 3 px behind a widget springing back until the cursor moves.

## Stage 6: done

- Main merged in first (`b2ba9c7`: Fibonacci sizes, 0.2.2, smooth workspace switching). Clean merge; nothing of the grid changed here.
- `src/shared/legibility.ts` (pure): luminance map, what's under a box (mean, darkest and brightest tenth), the glass over it (veil, tint, as the shader), `nextScheme` (switch at 0.55 up / 0.45 down, measured as perceived lightness L*/100), `dimFor`. `newtab/glass/legibility.ts` applies it; `Wallpaper.lumaMap()` is the 89 px copy (made when the wallpaper changes; an animated one at most every 377 ms).
- Each glass widget in view (both paths, not Solid) reads the wallpaper under its glass with the parallax and scroll, on every scroll or layout frame (0.3 to 0.4 ms for the whole board).
- **Text scheme:** dark text on light or light on dark. The other scheme's colors are the theme's own other mode (text, secondary text, accent ink, hover, border, surface, background), set on the widget's frame only when it differs from the theme. Text colors fade over 233 ms (`--text` and `--text-2` are now registered as colors on the new tab). The glass's veil stays the theme's surface, so the switch can't feed back into the measurement.
- **Contrast safety:** where the wallpaper under it is busy, a layer of the scheme's background is laid under the content, in 5% steps, until text reads at 4.5:1 and secondary text at 3:1, at most 89%. Measured on black and white stripes in Clear: worst 2% of the glass is 10:1. **Choice:** the prompt asks for this in Clear; it's on for every see-through variant, because Regular fails the same way on a busy picture. It engages only when needed.
- Fixed on the way (Stage 5): a widget already lifted kept its lift when reduced motion came on; and with reduced motion the search bar on the canvas would have lost its focus ring.
- Checks: lint, typecheck, 359 unit tests (7 new), build, e2e 13 of 13 (with main's new ones). Off-screen `glass-s6.cjs` 20 of 20: light text over dark and dark text over bright in both modes, nothing set when the theme's own scheme fits, accent and secondary colors follow, the 233 ms fade, hysteresis at mid gray, dimming on both paths with the contrast checked in pixels, no dimming where text already reads, widgets following the wallpaper while scrolling (checked against the page's own pixels at three scroll positions), Regular / Tinted / Solid, the animated gradient's copy every 377 ms, 0 draws at rest, glass off exactly as before, no console errors. Stages 5 (35/35), 4 (32/32), 3 (46/46) and 2 (40/40) again on the merged branch.

### Doesn't match the design intent yet

- Only glass adapts. Text drawn straight on the wallpaper (Ghost and Outline widgets, pinned site names, board dots) doesn't: in dark mode over a bright picture, pinned site names are unreadable.
- A widget half over a dark and half over a bright area gets one scheme and enough dimming for both; it can look grayer than you'd expect.
- The board's own palette (a board can have its own accents) isn't used for the other scheme's accent ink.
- Stage 7 still to do: Windows transparency, battery, the debug overlay, tuning on integrated graphics.

## Stage 7: done

- `src/main/glasssys.ts`: Windows' "Transparency effects" (the `EnableTransparency` registry value, read with `reg query`, plus Electron's reduced-transparency flag where it has one) and battery (`powerMonitor`, `on-battery` / `on-ac`). Read again when the theme changes or Vertex comes to the front. Sent with the rest of the system state (`system.info` waits for the first read up to 1.5 s, so glass never flashes on). One line in `src/main/browser.ts` wires it; nothing in `index.ts` or workspace switching.
- `systemGlass()` in `src/shared/glass.ts`: the glass drawn now. **Transparency off → Solid** for every widget (own variants too), unless the new switch **"Keep glass with transparency off"** is on. **Balanced on battery → the CSS path** and the animated wallpaper rests; restored on AC. Full keeps everything. Your stored settings never change.
- Settings › New Tab › Glass says why, live: "Windows' transparency effects are off, so glass is drawn as Solid…" or "On battery: simpler glass and a resting wallpaper…". The note in Settings no longer says merging comes later.
- Reduced motion (Vertex's setting or Windows'): no morphing, parallax or springs (Stages 2 and 5); glass fades (text scheme, dimming, glint) take 89 ms instead of 233.
- Keyboard focus on anything in glass: a 2 px ring in Accent 1 (Tab-tested), the notes field included; the search bar's on the canvas.
- Debug overlay, **Ctrl+Shift+G**: FPS, draws per second and in all, glass widgets on the canvas and on CSS, the render path and why (on battery, Battery saver, transparency off, context lost), mode, DPR. It measures only while open.
- **Targets (§9), off-screen on this PC's GPU:**
  - 34 widgets, Regular, scrolling: 4.2 ms median a frame at DPR 1 and at DPR 2 (p95 8.4 and 16.7 ms); one draw costs 0.3 ms CPU and 0.13 ms GPU (DPR 1) or 0.27 ms (DPR 2). Integrated graphics weren't available to measure; at these costs even a GPU 20 times slower stays inside a 60 fps frame, but that's an estimate.
  - 0 draws when nothing changes (also with the overlay closed: no frames at all).
  - Blur levels for a new wallpaper: 1.2 to 5 ms (target 144).
- No tuning was needed beyond what the earlier stages did; Balanced and Full differ only on battery.
- Checks: lint, typecheck, 363 unit tests (4 new), build, e2e 13 of 13. Off-screen `glass-s7.cjs` 26 of 26 (Windows and the battery played from the main process): transparency off → all Solid, Settings says why, your variant kept, "keep glass" brings it back; battery → CSS glass and a resting gradient, Settings and the overlay say why, Full unaffected, AC restores; 89 ms fades; Accent 1 focus ring; overlay; timings at DPR 1 and 2; glass off exactly as before; no console errors. Stages 6 (20), 5 (35), 4 (32), 3 (46) and 2 (40) again.

### Still not as the design intent says (all stages)

- Merging is only for shapes on the move (see Stage 5); at rest on the grid, widgets keep their own edges.
- Only glass adapts its text; text straight on the wallpaper (Ghost / Outline widgets, pinned site names) doesn't.
- Merged shapes with different tints show a seam in the neck; the neck has no shadow.
- Pinned, hover-only and overlapping freeform widgets use CSS glass (no lens).
- Not measured on integrated graphics or in a visible window.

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
| Radii 34 / 21 / 13 / 8 | `layout.radius`, per-widget and default radius | Glass uses the tokens unless the widget sets its own radius (the global default radius doesn't count). Off: nothing changes. |
| Wallpaper, 0.618 parallax, always fixed | Backgrounds generated or image; per board fixed / scroll / parallax at 0.35 | "Theme background" is the generated background; gradient and solid are new kinds. 0.618 only while glass is on; boards set to Scrolls keep that. |
| Text follows the wallpaper's luminance | `--w-ink`, `--w-ink-s` per theme | Proposed for Stage 6: set the same variables per widget, so widgets need no changes. |

## Open points for the user

1. Ghost and Outline widgets: built as proposed (only search, clock and greeting become glass). Still yours to change.
2. Should new profiles start with glass on once it's drawn? Proposed: ask at Stage 3; existing profiles stay off.
3. "1:1.618" could be a tall or a wide cell. The token reads it as width:height. It matters only for size presets.
4. "My launcher themes": read as Vertex’s own themes and shapes. Say so if you mean themes from the Android launcher.
5. Solid accents and strong gradients can make text outside cards hard to read until Stage 6 (secondary text and accent-colored clocks already lose some contrast on the gradient).

Found, not fixed: **a workspace’s own background is dropped whenever settings are saved or loaded** (`normalizeSettings` keeps only simple values there). It was so before glass.

## Not there yet

- An older Vertex opening a newer profile drops the glass settings and overrides when it saves.

## After Stage 7: more warp, like Lanes (2026-12-02)

- The user asked for the glass to warp more of what's behind it, like Lanes (Haze Liquid Glass). Haze bends the whole surface as a shallow dome on top of the rim; Vertex bent only a 13–21 px rim. The shader now adds a dome (`LENS.dome` 0.382 of the shape's smaller half-size at full refraction): strongest halfway to each edge, nothing at the center, with the chromatic split following it.
- Regular was too frosted for any of that to show (5 px blur and a 34% veil erased the wallpaper): Regular is now 3 px / 89% refraction / 8% tint with a 13% veil; Clear's veil is 5%. Settings still on exactly the old Regular (5 px, 80%) move to the new one. This departs from LIQUID-GLASS.md §4's table on purpose.
- Checked with before/after captures over a dense wallpaper, 588 unit tests, 21 end-to-end tests.
