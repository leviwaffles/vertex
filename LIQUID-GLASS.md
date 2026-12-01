# Vertex — Liquid Glass New Tab (Claude Code prompt)

Paste everything below the line into Claude Code from the Vertex project root.

---

You are adding an Apple-style **Liquid Glass** material to the **New Tab page** of **Vertex**, my Windows desktop browser built on Electron. If the new tab page or widget system doesn't exist yet, build a minimal version first (a scrollable grid of widgets over a wallpaper), then layer the glass on top. Match the existing codebase's language, framework and structure. Don't introduce a new UI framework.

Work in the **stages** at the bottom. Finish and verify each stage before starting the next, and stop after each stage to summarize what changed.

## 1. Design intent

Recreate the look and feel of Apple's Liquid Glass (iOS 26 / macOS Tahoe) as closely as a browser renderer allows. **Do not** settle for ordinary frosted-glass cards. The defining traits are:

1. **Lensing, not blurring.** The glass is mostly clear. Near each element's edges, the background is **refracted and magnified** like light through a thick lens, and the frost stays light.
2. **Specular highlights that respond to input.** A bright rim highlight and a soft glint move with the **mouse cursor** (the desktop stand-in for iPhone tilt).
3. **Liquid motion.** Glass shapes **merge like droplets** when close together, **stretch** when they grow, and settle with spring physics. Nothing pops.
4. **Adaptive appearance.** Each glass element shifts lighter or darker based on the wallpaper beneath it, so text always stays legible.
5. **Concentric shapes.** Inner corner radii equal the outer radius minus the padding, so nested shapes line up.
6. **Glass is the control layer.** The wallpaper is the content, and the glass widgets and search bar float above it. **The wallpaper itself is never glass.**

Typography is **IBM Plex Mono** throughout. Vertex has **three user-defined accent colors**. Glass tints use them.

### Golden ratio / Fibonacci system (required)
All spacing, radii, blur and sizing come from the Fibonacci sequence (1, 2, 3, 5, 8, 13, 21, 34, 55, 89…) and the golden ratio φ = 1.618.
- Corner radii: hero 34, widget 21, inner controls 13, chips 8.
- Spacing and padding: 8 and 13. Grid gutter 13.
- Blur stops (px): 0, 2, 3, 5, 8, 13.
- Widget grid sizes in cells: 1×1, 2×1, 1×2, 3×2, and a hero size of 5×3. The base cell's aspect ratio is 1:1.618.
- Wallpaper parallax factor: 0.618 (1/φ). The wallpaper moves at 61.8% of scroll speed.
- Animation durations (ms): 89, 144, 233, 377.

Put these in one shared tokens file. Do not hard-code values elsewhere.

## 2. Wallpaper (the content behind the glass)

The user can pick any of the following. The wallpaper itself is **solid and never glass**:
- An **image** (user file, scaled cover-fit)
- A **theme background** matching my launcher themes
- An **animated gradient** (slow, 2–3 accent-derived color stops drifting over ~34s)
- A **solid color** (glass still works, but it reads mostly as a tint)

The wallpaper is **fixed** with 0.618 parallax while the widgets scroll over it. That motion is what makes the glass look alive.

## 3. Rendering architecture

### Primary path: WebGL2 "GlassCompositor"
A single full-viewport WebGL2 canvas sits **behind** the DOM. It draws the wallpaper and **all glass shapes** in one pass. Widget content (text, icons, controls) stays in normal DOM layered on top, with transparent backgrounds.

- **Shape sync:** each glass element registers with the compositor. A `ResizeObserver`, scroll listener and drag handlers push each element's rect, radius and glass parameters into a uniform buffer or texture every frame it changes. Use an `IntersectionObserver` to cull elements that are off screen.
- **Signed distance fields (SDFs):** represent each element as a rounded-rectangle SDF. Combine nearby shapes with **smooth-min (smin)** so they merge like liquid when closer than ~21px. This is the droplet effect.
- **Refraction:** compute a height profile from the SDF (flat in the middle, curving down to the rim over a bevel width of ~13–21px, squircle-like falloff). Offset the wallpaper sample along the SDF gradient by an amount from the height slope (approximating Snell's law with refractive index ~1.5). The effect is strongest at the rim and near zero at the center.
- **Chromatic aberration** (subtle, toggleable): sample R, G and B with slightly different refraction scales at the rim only.
- **Frost:** pre-blur the wallpaper into a mip chain or a few Gaussian levels whenever the wallpaper changes. Sample the level that matches the element's blur setting. Never blur per pixel per frame.
- **Specular:** a light direction is derived from the cursor position relative to each element. Add a sharp rim highlight (Fresnel-style, brighter on the edge facing the "light"), a soft broad glint on the surface, and a faint inner shadow on the opposite rim.
- **Tint:** mix in tint color × tint strength after refraction, preserving luminance contrast.
- **Render on demand:** only redraw when something changes (scroll, cursor move over glass, animation, resize, wallpaper animation). Use a dirty flag and `requestAnimationFrame`. Cap the device pixel ratio for the canvas at 2.

### Fallback path: CSS
If WebGL2 is unavailable, a context is lost, or the user chooses the lowest performance mode, use CSS: `backdrop-filter: blur() saturate()`, a gradient rim via mask, and a cursor-driven radial highlight through CSS variables. No refraction or merging in this path, but the same tokens and settings apply. Handle `webglcontextlost` and `webglcontextrestored` cleanly.

## 4. Glass variants (global setting)

| Variant | Blur | Refraction strength | Tint strength | Notes |
|---|---|---|---|---|
| **Clear** | 2px | 100% | 0% (adaptive dimming only) | Showcase look, maximum lensing |
| **Regular** (default) | 5px | 80% | 8% | Balanced readability |
| **Tinted** | 8px | 60% | 21% of the chosen accent | Accent-colored glass |
| **Solid** | n/a | 0% | n/a | Glass off. Opaque cards in the theme surface color |

Hero elements (search bar, clock/greeting) default to one step stronger refraction and a 34px radius.

## 5. Settings: one global setting with per-widget overrides

### Global (Settings → New Tab → Glass)
- Variant: Clear / Regular / Tinted / Solid
- Blur: slider that snaps to the Fibonacci stops (0, 2, 3, 5, 8, 13)
- Refraction strength: 0–100%
- Tint: None / Accent 1 / Accent 2 / Accent 3 / Auto (from wallpaper)
- Tint strength: 0, 5, 8, 13, 21, 34%
- Chromatic edge: on/off
- Cursor highlights: on/off
- Liquid merging: on/off
- Performance: Full / Balanced / Battery saver (CSS fallback)

### Per-widget override
- Right-click a widget, then **Glass → Use page default** (the initial state) or **Custom…**
- Custom opens a small glass popover with the same controls.
- Customized widgets show a tiny 5px accent dot in the top-right corner. The popover has a **Reset to default** button.
- **Storage:** each widget stores only the keys it overrides. Effective settings = `{...global, ...widget.overrides}`. Changing a global value instantly updates every widget that doesn't override that key and never removes overrides.
- Persist with the existing Vertex settings store. Changes apply live with no reload.

## 6. Adaptive legibility

- Keep a small CPU-side copy of the wallpaper (e.g., 89px wide), updated when the wallpaper changes and every ~377ms for animated gradients.
- For each visible glass element, sample the average luminance under its rect (taking parallax and scroll into account).
- Switch that element's content between a **light-on-dark** and a **dark-on-light** text scheme with **hysteresis** (switch at 0.55 going up and 0.45 going down) so text doesn't flicker. Animate the switch over 233ms.
- In Clear mode, add a dimming layer under the glass when contrast for its text would fall below 4.5:1.

## 7. Motion

Use a spring for every glass transition (stiffness ~233, damping ~21; tune by feel). No linear tweens.
- **Search bar focus:** it stretches wider and taller like liquid, the radius stays concentric, and refraction briefly intensifies and then settles.
- **Widget hover:** a slight lift (scale 1.02) with the rim highlight brightening toward the cursor.
- **Widget press:** a brief squash (0.98), then spring back.
- **Drag to rearrange:** the dragged widget's glass merges with neighbors through smin as it passes, and they separate with a droplet "neck" when pulled apart.
- **Add or remove widget:** grows from or shrinks into a droplet at its grid position.
- **Opening the per-widget popover:** it emerges from the widget and merges out of its edge.

## 8. Accessibility and system behavior

- **Windows "Transparency effects" off:** read `HKCU\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize\EnableTransparency` from the main process (and use Electron's `nativeTheme` if your version exposes a reduced-transparency flag). When it's off, default to Solid and say why in Settings.
- **Reduced motion** (`prefers-reduced-motion` / Windows animation setting): disable morphing, parallax and springs, and use 89ms fades instead.
- **On battery** (`powerMonitor.isOnBatteryPower()` plus the `on-battery` / `on-ac` events): if Performance is Balanced, drop to the CSS fallback and pause the animated wallpaper. Restore on AC power.
- All glass content must stay keyboard-focusable, with a visible 2px focus ring in Accent 1.

## 9. Performance targets

- 60fps scrolling with **34 widgets** on screen in Regular mode on integrated graphics.
- The compositor is idle (0 draws) when nothing changes.
- Wallpaper blur levels regenerate in under 144ms on a wallpaper change.
- Add a hidden debug overlay (Ctrl+Shift+G) showing FPS, draw count, active glass elements and the current render path.

## 10. Build stages

1. **Tokens and settings model.** Fibonacci/φ tokens file, glass settings schema (global plus per-widget overrides), persistence, Settings UI controls. No rendering changes yet.
2. **Wallpaper layer.** Image, theme background, animated gradient and solid modes. Fixed position with 0.618 parallax. Blur-level generation.
3. **CSS fallback glass.** Implement all four variants with the CSS path, the cursor highlight and per-widget overrides end to end. This is the safety net.
4. **WebGL2 GlassCompositor.** SDF shapes, refraction, frost sampling, tint, specular, DOM rect syncing, culling, render on demand, context-loss handling.
5. **Liquid merging and motion.** smin merging, springs, search bar stretch, drag-merge, add/remove droplets, popover emergence.
6. **Adaptive legibility.** Luminance sampling, text scheme switching with hysteresis, contrast safety in Clear mode.
7. **System integration and polish.** Transparency, reduced motion, battery handling, debug overlay, performance tuning against the targets in section 9.

After each stage, run the app, check it visually, and list anything that doesn't yet match the design intent in section 1.
