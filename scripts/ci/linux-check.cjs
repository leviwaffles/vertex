// Vertex's Linux-only parts, on a real Linux machine (GitHub Actions, see .github/workflows/linux-check.yml).
// Usage: node scripts/ci/linux-check.cjs <keyring | no-keyring>
//   keyring:    run inside a D-Bus session with GNOME Keyring unlocked; reports what Vertex does (see below).
//   no-keyring: nothing to keep secrets in; Vertex must refuse (not fall back to Chromium's built-in key).
// Both: other browsers' profiles are found and imported, and "Make default" adds Vertex to the app menu.
const root = require('node:path').join(__dirname, '..', '..')
const { _electron: electron } = require('@playwright/test')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const { DatabaseSync } = require('node:sqlite')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const mode = process.argv[2]
let pass = 0, fail = 0
const check = (n, ok, info = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${info ? ' — ' + info : ''}`) }

;(async () => {
  // A home folder with a Firefox profile and a Chrome profile in their usual Linux places.
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'vx-home-'))
  const ff = path.join(home, '.mozilla', 'firefox')
  fs.mkdirSync(path.join(ff, 'abc.default-release'), { recursive: true })
  fs.writeFileSync(path.join(ff, 'profiles.ini'), '[Profile0]\nName=default-release\nIsRelative=1\nPath=abc.default-release\nDefault=1\n')
  const db = new DatabaseSync(path.join(ff, 'abc.default-release', 'places.sqlite'))
  db.exec(`CREATE TABLE moz_places (id INTEGER PRIMARY KEY, url TEXT, title TEXT);
    CREATE TABLE moz_bookmarks (id INTEGER PRIMARY KEY, type INTEGER, fk INTEGER, parent INTEGER, position INTEGER, title TEXT, dateAdded INTEGER, guid TEXT);
    CREATE TABLE moz_historyvisits (id INTEGER PRIMARY KEY, place_id INTEGER, visit_date INTEGER);
    INSERT INTO moz_places VALUES (1, 'https://example.com/', 'Example'), (2, 'https://news.example/', 'News');
    INSERT INTO moz_bookmarks VALUES (1, 2, NULL, 0, 0, '', 0, 'root________'), (3, 2, NULL, 1, 0, 'toolbar', 0, 'toolbar_____'),
      (10, 1, 1, 3, 0, 'Example', 1700000000000000, 'a'), (11, 1, 2, 3, 1, 'News', 1700000000000000, 'b');
    INSERT INTO moz_historyvisits VALUES (1, 1, 1700000000000000), (2, 2, 1700000001000000);`)
  db.close()
  const chrome = path.join(home, '.config', 'google-chrome')
  fs.mkdirSync(path.join(chrome, 'Default'), { recursive: true })
  fs.writeFileSync(path.join(chrome, 'Local State'), JSON.stringify({ profile: { info_cache: { Default: { name: 'Person 1' } } } }))
  fs.writeFileSync(path.join(chrome, 'Default', 'Bookmarks'), JSON.stringify({ roots: { bookmark_bar: { type: 'folder', name: 'Bookmarks bar', children: [{ type: 'url', name: 'Wiki', url: 'https://wikipedia.org/' }] } } }))
  // "Make default" writes the app-menu entry for this file.
  const appImage = path.join(home, 'My Apps', 'Vertex-9.9.9-x86_64.AppImage')
  fs.mkdirSync(path.dirname(appImage), { recursive: true })
  fs.writeFileSync(appImage, '')

  const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), XDG_DATA_HOME: path.join(home, '.local', 'share'), APPIMAGE: appImage, VERTEX_PROFILE: path.join(home, 'vertex-profile'), VERTEX_TEST_OFFSCREEN: '1' }
  const app = await electron.launch({ args: [root, '--vxtest', '--no-sandbox', ...(process.env.VX_EXTRA_ARGS ? process.env.VX_EXTRA_ARGS.split(' ') : [])], cwd: root, env })
  let c
  while (!(c = app.windows().find((w) => w.url().startsWith('vertex://chrome')))) await sleep(50)
  await c.waitForSelector('.titlebar')
  const backend = await app.evaluate(({ safeStorage }) => safeStorage.getSelectedStorageBackend())
  // Chromium marks what it encrypts: v10 = its built-in key (no keyring), v11 = the keyring.
  const probe = await app.evaluate(async ({ safeStorage }) => {
    const tag = (b) => (b ? Buffer.from(b).subarray(0, 3).toString() : null)
    let sync = null, async = null, asyncOk = null
    try { sync = tag(safeStorage.encryptString('probe')) } catch (e) { sync = 'error ' + e.message }
    try { asyncOk = await safeStorage.isAsyncEncryptionAvailable(); async = tag(await safeStorage.encryptStringAsync('probe')) } catch (e) { async = 'error ' + e.message }
    return { sync, asyncOk, async, after: safeStorage.getSelectedStorageBackend() }
  })
  console.log('   probe ' + JSON.stringify(probe))
  console.log(`   backend ${backend}; desktop ${await app.evaluate(() => process.env.XDG_CURRENT_DESKTOP)}; D-Bus ${await app.evaluate(() => !!process.env.DBUS_SESSION_BUS_ADDRESS)}; args ${process.env.VX_EXTRA_ARGS ?? ''}`)
  await c.evaluate(() => window.vertex.invoke('action.run', 'open.settings', 'advanced'))
  let s
  while (!(s = app.windows().find((w) => w.url().startsWith('vertex://settings')))) await sleep(50)
  await s.waitForLoadState()
  await sleep(800)

  const key = await s.evaluate(() => window.vertex.invoke('ai.key.status'))
  // With Electron 45 the old (sync) calls Vertex uses can't encrypt on Linux, and on this bare machine the new
  // (async) ones also get Chromium's built-in key: whether a real desktop's keyring is used needs a real desktop.
  if (mode === 'keyring') console.log(`INFO with a keyring: Vertex ${key.encryption ? 'stores' : 'refuses to store'} keys and passwords (backend ${backend})`)
  else check('without a keyring: Vertex refuses to store keys and passwords', key.encryption === false, `backend ${backend}`)
  if (mode !== 'keyring') {
    const saved = await s.evaluate(() => window.vertex.invoke('ai.key.set', 'AIza' + 'Q'.repeat(35), 'Test'))
    check('without a keyring: saving a key is refused, with a reason', saved && saved.ok === false && /Secure storage/.test(saved.message ?? ''), JSON.stringify(saved))
  }

  const sources = await s.evaluate(() => window.vertex.invoke('import.sources'))
  const labels = sources.map((x) => x.label)
  check('finds Firefox and Chrome profiles in their Linux folders', labels.includes('Firefox — default-release') && labels.includes('Chrome — Person 1'), JSON.stringify(labels))
  const fox = sources.find((x) => x.browser === 'firefox')
  const got = fox ? await s.evaluate((src) => window.vertex.invoke('import.run', src, { bookmarks: true, history: true }), fox) : null
  check('imports Firefox bookmarks and history', got?.bookmarks === 2 && got?.history === 2, JSON.stringify(got))

  const res = await s.evaluate(() => window.vertex.invoke('defaultBrowser.open'))
  const entry = path.join(env.XDG_DATA_HOME, 'applications', 'vertex.desktop')
  const text = fs.existsSync(entry) ? fs.readFileSync(entry, 'utf8') : ''
  check('"Make default" adds Vertex to the app menu, opening this AppImage', text.includes(`Exec="${appImage}" %U`) && fs.existsSync(path.join(env.XDG_DATA_HOME, 'icons', 'hicolor', '512x512', 'apps', 'vertex.png')), text.split('\n').find((l) => l.startsWith('Exec')))
  console.log(`   Make default said: ${JSON.stringify(res)}`)

  console.log(`${pass}/${pass + fail}`)
  await app.close().catch(() => undefined)
  process.exit(fail ? 1 : 0)
})().catch((e) => { console.error(e); process.exit(1) })
