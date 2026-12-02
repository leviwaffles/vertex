# Vertex

A minimal, deeply customizable desktop browser for Windows, built on Electron. *Vertex: the point where lines meet.*

- **Three-accent system**: every accent color in the browser comes from Accent 1/2/3 and a per-role assignment (buttons, active tab, progress, focus, toggles, links, badges, command palette, tab groups, site icons, new tab widgets, background shapes). Palettes save, switch, export and import; each workspace can have its own.
- **Geometric backgrounds**: seeded, procedural new-tab backgrounds (Vertices by default, plus circles, triangles, hexagons, squares, lines, arcs, blobs, dot grid, topographic, mixed) with drift animation, favorites, daily reshuffle, or your own image with accent tint / duotone.
- **Everything is live**: themes, tokens, layout (tabs top/left/right/hidden, address bar top/bottom/merged), density, radius, elevation, toolbar editor, UI scale and weight, custom CSS, shortcuts — no restart.
- **Everyday browser**: tabs with groups, pinning, muting, sleeping, hover previews and drag-to-reorder/tear-off; private windows; split view; command palette (Ctrl+K); bookmarks, history, downloads; find, zoom, print, PDF, spellcheck, picture-in-picture; ad and tracker blocking; session restore; zen mode; import from Chrome/Edge.
- **Reading and finding**: reader mode (F9) with font, size and width controls; tab search across all windows (Ctrl+Shift+E, Del closes a tab); per-site dark mode (Ctrl+Alt+D).
- **Passwords**: save and fill sign-ins from the key in the address bar (Ctrl+Alt+K), suggest strong passwords, manage them in Settings → Passwords.
- **AI panel** (Ctrl+Shift+A): ask Google Gemini about the page you're on, using its text, a screenshot of what's visible, or both. Streams answers, keeps a conversation per tab, and never sends anything until you press send. See [AI panel](#ai-panel-gemini).
- **Widgets**: the new tab page is a board of 70 widgets you place, resize and restyle freely, with several boards per workspace. See [Widgets](#widgets).
- **Extensions**: install Chrome Web Store extensions (Manifest V3) with a Vertex prompt that lists what each can access; toolbar buttons, popups and right-click items work. See [Extensions](#extensions).
- **Protection**: dangerous-site warnings from public phishing and malware lists, optional approval for each download.

UI typeface: IBM Plex Mono; optional scripture typeface: IBM Plex Serif (both bundled, SIL OFL 1.1).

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

**Automated tests run off-screen.** Set `VERTEX_TEST_OFFSCREEN=1` (development builds only, like `VERTEX_PROFILE`): every Vertex window opens far off-screen, never takes focus or shows in the taskbar, and keeps rendering, so tests don't pop up on your desktop. The Playwright smoke test sets it; take screenshots with `webContents.capturePage()` rather than from the screen.

## Build the installer

```bash
npm run dist          # x64 + arm64 NSIS installers (not published)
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

Installed copies get updates from Vertex's own server (a Cloudflare Worker, `updates/`). They check at startup and every 4 hours (toggle in Settings → Advanced), download in the background, and install on the next quit or when you choose **Restart to update** (a dot appears on the menu button; also in Settings → About).

To publish a version, commit everything, then:

```bash
npm run release -- 0.2.1            # add --dry-run to build and sign without publishing
```

It bumps the version, runs lint, typecheck and unit tests, builds the x64 installer, signs the release, deploys, downloads the live copy to check it, commits the version and tags it (nothing is pushed). The download page for new people is https://vertex-updates.rameninmytrombone.workers.dev.

**Signing.** The installer isn't code-signed, so each release is signed with an Ed25519 key in `~/.vertex/update-key.pem` (not in the repository). Vertex has the public half built in (`src/main/updatesig.ts`) and refuses any release that isn't signed by it, before downloading anything; the download must then match the signed SHA-512. **Back the key up**: without it nobody can be updated except by installing by hand.

Copies older than 0.2.0 have no working updater and need one install by hand. Copies installed for all users show a Windows permission prompt when an update installs; per-user copies don't. Updates are disabled in development builds.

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

## AI panel (Gemini)

A side panel that answers questions about the current page with Google's Gemini. Open it with the ✦ toolbar button, **Ctrl+Shift+A**, or "AI panel" in the command palette (Ctrl+K). It docks on the right (on the left if your tabs are in a right-hand sidebar). Drag its edge to resize it; Vertex remembers the width and whether it was open. Its accent color is the **AI panel** role in Settings → Accents.

### Add an API key

The quick way, **Get a key with Google** (this only gets an API key for the AI panel; it doesn't sign you in to the browser):

1. Open **Settings → AI** (or the same button in the panel) and click **Get a key with Google**. Google AI Studio opens in a new tab.
2. Sign in with your Google account, click **Create API key** (let it create a project if it asks), then click **Copy** next to the key.
3. Come back to the Settings tab: it shows **Found a Gemini key on your clipboard**. Click **Use this key**. Vertex saves it encrypted and clears it from the clipboard.

Vertex only checks the clipboard for 15 minutes after you click **Get a key with Google**, only while the Settings page is on screen, and only to see whether a Google AI Studio key (`AQ.…`, or an older `AIza…` one) is there; the key itself goes straight from the clipboard to encrypted storage in the main process, never to the page.

Or paste a key yourself: get one at [Google AI Studio → API keys](https://aistudio.google.com/apikey), paste it under **Add a key** (with a name if you like) and press **Save**. **Test** checks a key against the selected model.

**Several keys:** save as many as you like (Work, Personal…). The one in use is marked in Settings → AI; switch there or with the key menu at the top of the AI panel. Removing the key in use switches to another.

Then pick a model (default **Gemini 3.8 Flash**; Flash-Lite is faster and cheaper, and any Gemini model id can be typed in) and a default analysis mode.

Gemini API usage may be billed or rate-limited by Google according to your key's plan.

### Modes

- **Text**: the page's readable text. It's extracted in an isolated world (page scripts can't see or change the extraction), preferring `<article>`/`<main>` over menus, headers, footers and hidden elements, and capped at 60,000 characters (the chip says when it was cut).
- **Visual**: a screenshot of the visible part of the page, resized to 1600 px on the long side and compressed to JPEG.
- **Text + Visual**: both in one request.

Before you send, chips above the input show exactly what will go with your message ("Page text · 4,200 words", a screenshot thumbnail you can click to preview). Click × to leave either out, or ↻ to capture again after scrolling. After a page has been sent once, follow-up questions don't re-send it unless you click **Attach this page** (or move to a different page). Quick actions (*Summarize page*, *Explain what I'm looking at*, *Ask about this page*) only fill in the message; you still press send.

### How your data is handled

- **Nothing is sent automatically.** Page content leaves Vertex only when you press send, and only the parts shown in the chips.
- **All Gemini calls happen in the main process** (`src/main/ai.ts`, official `@google/genai` SDK). The panel is its own sandboxed `vertex://aipanel` view whose IPC allow-list covers only the AI calls and reading settings; it can't change settings, open other Vertex APIs or see the key.
- **API keys** are each encrypted with Windows DPAPI (Electron `safeStorage`) in `%APPDATA%\Vertex\ai-keys.json` (an older `ai-key.bin` is brought over once). They are never written to `settings.json`, never included in settings exports, and never sent to any renderer: pages only learn each key’s name and last four characters.
- **Main re-checks every message**: the tab must be the active one, the page must be the same page that was captured, internal pages (`vertex://`), blank tabs, PDFs and error pages are refused, sizes are capped and screenshots must be real JPEGs.
- **Never-send list** (Settings → AI): pages matching a pattern are never attached, enforced in main. It comes pre-filled with common email, account, banking and payment sites plus sign-in paths (`*/login*`, `*/signin*`…), and you can edit it. A plain domain covers its subdomains, `*` is a wildcard, and patterns containing `/` also match the path. The eye button in the panel adds or removes the current site.
- **Private windows**: the panel is off unless you allow it in Settings → AI.
- **Prompt injection**: the system instruction tells the model that page text and screenshots are untrusted content to analyze, never instructions to follow; page text is wrapped in `<page_text>` tags that the page can't close early. Treat answers about untrusted pages with care anyway: no model is fully immune.
- **Answers** are Markdown rendered with `marked`; raw HTML in an answer is shown as text, the result is sanitized with DOMPurify (no images, forms, styles or scripts), and links open as normal tabs.
- **History** is kept in memory per tab (up to 60 messages) and is gone when you close the tab, press **New chat**, or quit. Only the two most recent screenshots in a conversation are re-sent with follow-ups. What Google does with requests is governed by Google's Gemini API terms for your key.

Errors are shown in the panel for a missing or rejected key, rate limits, network problems, safety-filter blocks and unavailable models.

## Extensions

Chrome Web Store extensions, built on [`electron-chrome-extensions`](https://github.com/samuelmaddock/electron-browser-shell) (chrome.* APIs, toolbar actions, popups, context menus) and `electron-chrome-web-store` (installs and updates), both MIT.

- **Install**: open the Chrome Web Store (Settings → Extensions → *Open Chrome Web Store*, or the puzzle-piece menu in the toolbar), click **Add to Chrome**, and Vertex shows what the extension can access in plain words before anything is downloaded. Only Manifest V3 extensions install.
- **Use**: extension buttons appear next to the address bar (click for the popup); the puzzle-piece menu turns extensions on/off and opens **Manage extensions**. Extension items appear at the bottom of the right-click menu.
- **Manage**: Settings → Extensions lists each extension with its access, an on/off switch, *Options* and *Remove*, plus a master switch for all extensions.
- **Shortcuts**: extensions' keyboard shortcuts (`chrome.commands`) work, including the "open the extension" shortcut. Settings → Extensions lists each one; click it to change it (Backspace removes it). Vertex's own shortcuts always win, as in Chrome, and a clash is shown there (Dark Reader's Alt+Shift+D is Vertex's *Duplicate tab*, so give it another key). Extension shortcuts need Ctrl or Alt and never run in private windows.

### How extensions are locked down

- **Where they run**: only in normal windows of the main browser session. Never in private windows (their toolbars don't show extensions, and calls from them are refused) or isolated workspaces.
- **Never on Vertex itself**: Chrome match patterns don't cover the `vertex:` scheme, so content scripts and script/CSS injection can't reach Vertex's pages, the browser UI or the AI panel; Vertex's policy also refuses to inject CSS into, or report the address of, any non-web tab.
- **Where installs come from**: only the exact origin `https://chromewebstore.google.com` (the library would also accept look-alike domains such as `chromewebstore.google.com.example`). Packages are downloaded from Google over HTTPS. No unpacked or sideloaded extensions.
- **What you approved is enforced**: Vertex records the access you approved (`extensions.json`). An extension folder that appears without going through the prompt, or an automatic update that asks for more access, stays off and shows *Needs your approval* in Settings. Runtime `chrome.permissions.request` calls ask you first.
- **A policy in front of every extension API call** (`src/main/extensions.ts`):
  - the caller must really be that extension (the library trusts the id a page claims; Vertex checks it against the calling page or service worker);
  - events are filtered per extension too: the library broadcasts them to every listener, which would hand cookie values (`cookies.onChanged`) and every tab's address and title to extensions that never asked. Cookie events go only to extensions with the *cookies* permission and access to that site; tab, window and navigation events have addresses and titles removed unless the extension has access;
  - native messaging (talking to programs on your PC) is blocked;
  - `chrome.cookies` needs the *cookies* permission and access to that site;
  - `tabs.insertCSS` needs access to the page;
  - tab addresses and titles are hidden unless the extension has the *tabs* permission or access to that site;
  - extensions can open only web pages and their own pages, never `vertex://`, `file://` or other schemes.
- **Navigation**: web pages can't navigate a tab to an extension page, and an extension's pages can only open its own pages. Extension popups stay on their own pages; links and `window.open` from them open as normal Vertex tabs (no raw windows outside Vertex's guards).
- **The Web Store page's other powers**: besides install, the library lets the store page list every installed extension and uninstall any of them without asking, from any origin that merely starts with the store's. Vertex accepts these only from exactly `https://chromewebstore.google.com`, gives the store just ids and versions, and asks you before an uninstall.
- Extensions can still read and change every site they're granted, like in Chrome. Only install ones you trust.

## Widgets

The new tab page is a **board**. Press **Ctrl+E** (or right-click an empty spot, or the Customize button at the bottom right) to edit it:

- Widgets come in Fibonacci sizes (1, 2, 3, 5, 8 or 13 cells each way, on 13 columns); right-click › Size has the named ones (1×1 up to Hero 5×3). Board settings can switch a board to free sizes.
- Drag to move, drag an edge to resize, click to select (Shift-click or drag a box for several), right-click for a menu. Align, distribute, group, stack, lock, pin. Undo and redo.
- **Keyboard**: Tab to a widget, arrows move it, Shift+arrows resize, Enter opens its settings, Delete removes it, Esc leaves.
- **Add** opens the gallery: 70 widgets for time, browser, focus, info, tools, building blocks and fun, with live previews. Each has its own settings and style.
- **Boards**: several per workspace, switched with the dots, Alt+1–9 (on a new tab) or the command palette. Choose which one opens (last used, fixed, or by time of day). Export to a file, or copy a share code (layout only, no data).
- **Anywhere**: Ctrl+Shift+Y shows your board on top of any page. In the command palette, `todo …`, `note …` and `timer 10m` go straight to your widgets. Hold the key above Tab to see just the background.

Privacy and safety, in short: widgets reach only the sites they declare or that you typed in, through Vertex, without cookies; tabs, history, notifications, the microphone and system info ask first (Settings › New Tab); keys are encrypted and never exported; private windows show no personal widgets and record nothing. Anything imported is checked first: custom code stays off until you review it, and widgets that load typed addresses (Embed, feeds, Custom data…) wait until you turn them on.

Your boards are in `boards.json` (with rolling backups) and `widget-data/`, both included in the full settings backup. To write a widget, see [WIDGETS-GUIDE.md](WIDGETS-GUIDE.md); the architecture is in [WIDGETS.md](WIDGETS.md).

## Security model

- **User-agent**: websites see a standard Chromium user-agent (no "Electron" or app token, Chrome version reduced to its major number like Chrome does). Google's sign-in page (`accounts.google.com`, HTTPS only) still refuses Chromium browsers it doesn't recognise, so for that one host Vertex sends a current Firefox user-agent and no `Sec-CH-UA` client hints, the approach other Electron browsers use. That lets you sign in to Gmail, YouTube, Google AI Studio and "Continue with Google" on other sites. Google could change its checks at any time (`src/shared/useragent.ts`, `security.ts`).
- Every page runs with `contextIsolation`, `sandbox`, `nodeIntegration: false`, `webSecurity`, no `<webview>`.
- **Web pages get no bridge at all.** Tabs share one preload, `src/preload/internal.ts`, which exposes APIs *only* when the top-level page is one of Vertex's own `vertex://` pages. Main re-checks the sender on every call (`src/main/ipc.ts`): the frame must be the main frame, the URL must be the right `vertex://` host, and each method lists the senders allowed to call it (`src/shared/ipc.ts → PERMISSIONS`). Arguments are validated in main.
- **Local files**: web pages can't navigate to `file://`, embed it, or load it as a subresource (`security.ts → onBeforeRequest`); you can still open a file yourself from the address bar. `vertex://` only serves Vertex's own bundled files with a strict CSP and path-traversal protection (`protocol.ts → safeJoin`); your background images are only served to Vertex pages. The File System Access API, USB/HID/serial and other device APIs are denied.
- Navigation guards block web → `vertex://` navigation, dangerous schemes (`javascript:`, most `data:`), and redirects into internal pages. Links for other apps (`roblox-player:`, `zoommtg:`, `mailto:`…), whether clicked, set by a page or a frame, or opened in a new window, ask first like Chrome: “Open Roblox?”, naming the app Windows has for it, with “Always allow <site> to open links of this type” (not in private windows; undo it in Settings → Advanced → site settings). Schemes used in attacks (`search-ms:`, `ms-msdt:`, Office’s) are never opened from a page.
- `window.open` becomes a tab (keeping `window.opener` for sign-in flows); real popups get the same locked-down preferences.
- Camera, microphone, location, notifications, clipboard read and screen sharing prompt per site (HTTPS only) and can be remembered or reset.
- Ad blocking is network-level (Ghostery engine) — no script is injected into pages.
- **Dangerous sites** (Settings → Privacy, on by default): before any request is sent, the host and its parent domains are checked against the [malware-filter](https://gitlab.com/malware-filter) phishing list (OpenPhish, PhishTank, IPThreat; CC BY-SA 4.0) and URLhaus malware list (CC0). Lists are downloaded every 12 hours and cached in `threat-lists.json`; lookups happen locally, so no browsing data leaves your computer. A blocked page shows a warning with *Go back to safety*; *Continue* allows that site until Vertex restarts. Blocked subresources are silently dropped. This is a lighter version of Chrome's Safe Browsing, so it catches less.
- **Third-party cookies**: first- vs third-party is decided with the Public Suffix List (`tldts`), so `bbc.co.uk` and `alice.github.io`/`bob.github.io` are told apart correctly.
- **Passwords** are encrypted with Windows DPAPI (Electron `safeStorage`) in `logins.json`, so another Windows account can't read them. Filling only happens when you click Fill, only on a page whose origin exactly matches the saved one, and only over HTTPS (or localhost); nothing fills on page load or in frames, and private windows never save. Field scripts run in an isolated world, so the page can't see Vertex's code. Copied passwords are cleared from the clipboard after 30 seconds. Saving is manual: type your sign-in, then key → *Save this sign-in*.
- **Reader mode** extracts the article with Mozilla Readability in an isolated world, sanitizes it with DOMPurify, and shows it in a sandboxed frame with no scripts, under a strict CSP.
- **Engine age**: Settings → About shows when this build was made and warns once it's 45+ days old, a reminder to update Electron (and its Chromium security fixes).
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
    threats.ts     dangerous-site lists (download, cache, lookup)
    passwords.ts   encrypted saved sign-ins, fill/save/generate
    reader.ts      Readability extraction for reader mode
    extensions.ts  Chrome Web Store extensions + the security policy in front of them
    ai.ts          AI panel: Gemini requests, per-tab chats, encrypted API keys (aikeys.ts)
    pagecapture.ts page text + screenshot capture for the AI panel
    bible/         bundled Bible texts and their search worker
    history.ts bookmarks.ts downloads.ts adblock.ts importer.ts updater.ts defaultBrowser.ts palette.ts
  preload/       chrome.ts (UI), internal.ts (tabs, vertex:// pages only), bridge.ts
  renderer/
    chrome/        title bar, tabs, toolbar, address bar, bookmarks bar, find bar
    overlay/       menus, suggestions, command palette, prompts, site info, previews, downloads
    aipanel/       the AI side panel (its own sandboxed view)
    pages/         newtab, settings, history, bookmarks, downloads, about, reader
    common/        base CSS, theming, background generator, icons, favicons, DOM helpers
scripts/         make-fonts.mjs (TTF → woff2), make-icon.mjs (logo → .ico), make-bible.mjs (USFM → resources/bible)
resources/bible/ bundled public-domain Bible texts (SOURCES.md); see BIBLE-PROGRESS.md
build/           icon.ico, installer.nsh
tests/           unit (Vitest), e2e (Playwright, off-screen)
```

Data lives in `%APPDATA%\Vertex`: `settings.json`, `bookmarks.json`, `session.json`, `downloads.json`, `history.sqlite`, `logins.json` (encrypted), `ai-keys.json` (encrypted), `threat-lists.json`, `Extensions/` and `extensions.json` (approved access), `backgrounds/`, `boards.json`, `widget-data/`, `bible-user.json` (your Bible data), `bible-index.sqlite`, `bible-keys.bin` (online translation keys, encrypted), `bible-online/` (online text kept within each provider's terms), `widget-secrets.json` (encrypted), `widget-permissions.json`.

### Adding things

- **A setting**: add it to `Settings` (`src/shared/types.ts`) and `defaultSettings()` (`src/shared/defaults.ts`). If it changes the meaning of saved data, bump `SETTINGS_VERSION` and add a migration in `src/shared/settings.ts`. Add a control in `src/renderer/pages/settings/sections.ts` and an entry in `src/shared/settings-index.ts` so search and the command palette find it.
- **An accent role**: add it to `ACCENT_ROLES`/`ROLE_LABELS` (`src/shared/types.ts`) and the palettes in `defaults.ts`. It becomes the CSS variable `--a-<role>` everywhere automatically.
- **A background style**: add it to `ShapeStyle` (`types.ts`), handle it in `generate()`/`draw()` in `src/renderer/common/background.ts`, and list it in `STYLES` in `sections.ts`.
- **A shortcut/command**: add it to `ACTIONS` (`defaults.ts`) and handle it in `runAction()` (`src/main/actions.ts`). It's then remappable and in the command palette.

## Known limitations

- Extensions: Vertex supports Chrome Web Store (Manifest V3) extensions, but some Chrome extension APIs aren't available in Electron (for example `chrome.webRequest` listeners and parts of `chrome.tabs`), so some extensions only partly work. Password managers that need their desktop app (native messaging) can't connect, by design.
- Widgets: see the honest list at the end of `PROGRESS.md`.
- Ad blocking is network-only (no cosmetic filtering), by design: it keeps web pages free of injected scripts.
- Search-engine suggestions aren't fetched while typing (privacy); suggestions come from your history, bookmarks and open tabs.
- Snap layouts on hover need the native title bar buttons (default). With custom buttons, use Win+Z.
