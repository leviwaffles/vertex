# Vertex

A minimal, deeply customizable desktop browser for Windows, built on Electron. *Vertex: the point where lines meet.*

- **Three-accent system**: every accent color in the browser comes from Accent 1/2/3 and a per-role assignment (buttons, active tab, progress, focus, toggles, links, badges, command palette, tab groups, site icons, new tab widgets, background shapes). Palettes save, switch, export and import; each workspace can have its own.
- **Geometric backgrounds**: seeded, procedural new-tab backgrounds (Vertices by default, plus circles, triangles, hexagons, squares, lines, arcs, blobs, dot grid, topographic, mixed) with drift animation, favorites, daily reshuffle, or your own image with accent tint / duotone.
- **Everything is live**: themes, tokens, layout (tabs top/left/right/hidden, address bar top/bottom/merged), density, radius, elevation, toolbar editor, UI scale and weight, custom CSS, shortcuts — no restart.
- **Everyday browser**: tabs with groups, pinning, muting, sleeping, hover previews and drag-to-reorder/tear-off; private windows; split view; command palette (Ctrl+K); bookmarks, history, downloads; find, zoom, print, PDF, spellcheck, picture-in-picture; ad and tracker blocking; session restore; zen mode; import from Chrome/Edge.

UI typeface: IBM Plex Mono (bundled, SIL OFL 1.1).

---

## Requirements

- Windows 10 or 11
- Node.js 22 LTS or newer (tested with Node 26 LTS)

## Run in development

```bash
npm install
npm run dev
```

`npm run dev` converts the bundled fonts, starts Vite with hot reload for every Vertex page, and launches Electron.

Useful scripts:

| Command | What it does |
| --- | --- |
| `npm run dev` | Run with hot reload |
| `npm run build` | Build fonts, icons and the app into `out/` |
| `npm start` | Run the built app (`out/`) |
| `npm run typecheck` | TypeScript check |
| `npm test` | Unit tests (Vitest): colors/contrast, accent roles, theme codes, migrations, background determinism, URL safety |
| `npm run test:e2e` | End-to-end smoke test (Playwright + Electron): launch, browse, customize, restart, persistence |
| `npm run lint` | ESLint |

**Separate test profile.** In development you can run a throwaway profile without touching your real data:

```bash
VERTEX_PROFILE=C:\temp\vertex-test npx electron .
```

(PowerShell: `$env:VERTEX_PROFILE='C:\temp\vertex-test'; npx electron .`). `VERTEX_DEBUG=1` prints shutdown steps.

**Debugging.** Web pages and Vertex pages: right-click → Inspect, or F12. The browser chrome and overlay: start with `npx electron . --remote-debugging-port=9222` and open `chrome://inspect` in Chrome (they appear as `vertex://chrome/` and `vertex://overlay/`). Main process: `npx electron-vite dev --inspect`, then attach from `chrome://inspect`.

## Build the installer

```bash
npm run dist          # x64 + arm64 NSIS installers
npm run dist:x64      # x64 only (faster)
```

Output: `release/<version>/Vertex-Setup-<version>-<arch>.exe`.

The installer is per-user (no admin prompt), lets you choose the install folder, creates Start menu and desktop shortcuts, and registers Vertex with Windows as a web browser (see `build/installer.nsh`) so it appears in **Settings → Default apps**. Windows 10/11 don't let apps make themselves default; Vertex's *Make default…* button opens that page.

Packaging also flips Electron **fuses** (`electron-builder.yml → electronFuses`): no `ELECTRON_RUN_AS_NODE`, no `NODE_OPTIONS`/`--inspect`, encrypted cookies, ASAR integrity validation, load only from `app.asar`, and no extra privileges for `file://`.

### Code signing

Unsigned installers work but show a SmartScreen warning. To sign, set before `npm run dist`:

```bash
set CSC_LINK=C:\path\to\certificate.pfx
set CSC_KEY_PASSWORD=your-password
```

or configure Azure Trusted Signing (`win.azureSignOptions` in `electron-builder.yml`). Auto-updates work best with signed builds.

## Auto-updates

Vertex uses `electron-updater` with GitHub Releases.

1. Edit `electron-builder.yml → publish` (and `package.json → repository`) with your GitHub `owner` and `repo`.
2. Create a GitHub token with `repo` scope and set `GH_TOKEN`.
3. Bump `version` in `package.json`, then:

   ```bash
   npm run release
   ```

   This builds and uploads the installers plus `latest.yml` to a GitHub release (publish the draft if needed).
4. Installed copies check on startup and every 4 hours (toggle in Settings → Advanced), download in the background, and offer **Restart to update** in Settings → About and the About page.

Updates are disabled in development builds.

## Update Electron

Vertex pins exact versions so upgrades are deliberate.

1. Read the breaking changes for every major you're crossing: <https://www.electronjs.org/docs/latest/breaking-changes>
2. Update:

   ```bash
   npm install electron@latest --save-dev --save-exact
   npx install-electron        # downloads the binary (Electron 42+ no longer does this on install)
   ```

3. Vertex has no native Node modules (history uses the built-in `node:sqlite`), so no rebuild step is needed. If you add one, run `npx electron-rebuild`.
4. Check `@types/node` matches Electron's Node version (`npx electron -p process.versions.node` with `ELECTRON_RUN_AS_NODE=1`).
5. Run `npm run typecheck && npm test && npm run test:e2e`, then try the app (`npm run build && npm start`).
6. Things most likely to need attention: `WebContentsView`/`View` APIs (`src/main/window.ts`, `src/main/tab.ts`), permission handler names (`src/main/security.ts`), `navigationHistory` (tab sleeping/session restore), the `clipboard` module (main only), and preload sandbox limits (`src/preload/*`).

## Security model

- Every page runs with `contextIsolation`, `sandbox`, `nodeIntegration: false`, `webSecurity`, no `<webview>`.
- **Web pages get no bridge at all.** Tabs share one preload, `src/preload/internal.ts`, which exposes APIs *only* when the top-level page is one of Vertex's own `vertex://` pages. Main re-checks the sender on every call (`src/main/ipc.ts`): the frame must be the main frame, the URL must be the right `vertex://` host, and each method lists the senders allowed to call it (`src/shared/ipc.ts → PERMISSIONS`). Arguments are validated in main.
- **Local files**: web pages can't navigate to `file://`, embed it, or load it as a subresource (`security.ts → onBeforeRequest`); you can still open a file yourself from the address bar. `vertex://` only serves Vertex's own bundled files with a strict CSP and path-traversal protection (`protocol.ts → safeJoin`); your background images are only served to Vertex pages. The File System Access API, USB/HID/serial and other device APIs are denied.
- Navigation guards block web → `vertex://` navigation, dangerous schemes (`javascript:`, most `data:`), and redirects into internal pages. Other app protocols (`mailto:`, `ms-settings:`, …) open only after a styled confirmation.
- `window.open` becomes a tab (keeping `window.opener` for sign-in flows); real popups get the same locked-down preferences.
- Camera, microphone, location, notifications, clipboard read and screen sharing prompt per site (HTTPS only) and can be remembered or reset.
- Ad blocking is network-level (Ghostery engine) — no script is injected into pages.
- **Approve each download** (Settings → Privacy, off by default): every download is held in a temporary folder and a prompt shows its name, size, type, source and connection, warning about program files, names that hide their real type (`invoice.pdf.exe`) and unencrypted downloads. Nothing reaches Downloads until you choose Save; Cancel deletes it.

## Project structure

```
src/
  shared/        Types, defaults, settings schema + migrations, theme engine, color math,
                 IPC contract, URL rules, shortcuts, theme codes, logo
  main/          Electron main process
    index.ts       entry, single-instance, startup
    window.ts      BrowserWin: chrome UI + tab views + overlay layer, layout, split view, zen, workspaces
    tab.ts         Tab: WebContentsView lifecycle, sleeping, navigation guards, site settings
    browser.ts     IPC handlers, session save/restore, tab sleeping timer, theme sync
    actions.ts     every command (shortcuts, menus, palette) + context menu
    security.ts    permissions, request filtering, navigation guards
    protocol.ts    vertex:// scheme
    history.ts bookmarks.ts downloads.ts adblock.ts importer.ts updater.ts defaultBrowser.ts palette.ts
  preload/       chrome.ts (UI), internal.ts (tabs, vertex:// pages only), bridge.ts
  renderer/
    chrome/        title bar, tabs, toolbar, address bar, bookmarks bar, find bar
    overlay/       menus, suggestions, command palette, prompts, site info, previews, downloads
    pages/         newtab, settings, history, bookmarks, downloads, about
    common/        base CSS, theming, background generator, icons, favicons, DOM helpers
scripts/         make-fonts.mjs (TTF → woff2), make-icon.mjs (logo → .ico)
build/           icon.ico, installer.nsh
tests/           unit (Vitest), e2e (Playwright)
```

Data lives in `%APPDATA%\Vertex`: `settings.json`, `bookmarks.json`, `session.json`, `downloads.json`, `history.sqlite`, `backgrounds/`.

### Adding things

- **A setting**: add it to `Settings` (`src/shared/types.ts`) and `defaultSettings()` (`src/shared/defaults.ts`). If it changes the meaning of saved data, bump `SETTINGS_VERSION` and add a migration in `src/shared/settings.ts`. Add a control in `src/renderer/pages/settings/sections.ts` and an entry in `src/shared/settings-index.ts` so search and the command palette find it.
- **An accent role**: add it to `ACCENT_ROLES`/`ROLE_LABELS` (`src/shared/types.ts`) and the palettes in `defaults.ts`. It becomes the CSS variable `--a-<role>` everywhere automatically.
- **A background style**: add it to `ShapeStyle` (`types.ts`), handle it in `generate()`/`draw()` in `src/renderer/common/background.ts`, and list it in `STYLES` in `sections.ts`.
- **A shortcut/command**: add it to `ACTIONS` (`defaults.ts`) and handle it in `runAction()` (`src/main/actions.ts`). It's then remappable and in the command palette.

## Known limitations

- Electron doesn't support Chrome extensions fully, so Vertex has none.
- Ad blocking is network-only (no cosmetic filtering), by design: it keeps web pages free of injected scripts.
- Search-engine suggestions aren't fetched while typing (privacy); suggestions come from your history, bookmarks and open tabs.
- Snap layouts on hover need the native title bar buttons (default). With custom buttons, use Win+Z.
