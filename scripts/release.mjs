// Publishes a new version of Vertex to everyone, Windows and Linux together:  npm run release -- 0.2.1
//
// 1. Checks the version is newer than the published one and that everything is committed.
// 2. Sets it in package.json, runs lint, typecheck and unit tests, builds the Windows x64 installer.
// 3. Commits the version, tags it and pushes both to GitHub. The tag builds the Linux AppImage there
//    (.github/workflows/appimage.yml), which attaches it to the version's GitHub release; this waits
//    for that build and downloads the AppImage.
// 4. Signs each installer (version + file name, size and SHA-512) with the release key on this PC:
//    latest.yml for Windows, latest-linux.yml for Linux.
// 5. Splits both into 20 MB pieces in updates/public/ and deploys the vertex-updates Worker, then
//    downloads the live copies and checks them.
// 6. Adds the Windows installer to the GitHub release, next to the AppImage.
// If the Linux build fails, nothing is published: fix it and release the next version number.
//
//   --dry-run   build and sign Windows only; no GitHub, no deploying, no commit (package.json is put back)
//   --new-key   make the release key (once). Refuses to replace one: installed copies trust only the old key.
import { execFileSync, execSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const KEY = path.join(os.homedir(), '.vertex', 'update-key.pem')
const SITE = 'https://vertex-updates.rameninmytrombone.workers.dev'
const PUBLIC = path.join(root, 'updates', 'public')
const SIG_FILE = path.join(root, 'src', 'main', 'updatesig.ts')
const WORKFLOW = 'Linux AppImage'
const PART = 20_000_000
const die = (m) => {
  console.error(m)
  process.exit(1)
}
const run = (cmd, cwd = root) => execSync(cmd, { cwd, stdio: 'inherit' })
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim()
const publicOf = (pem) => crypto.createPublicKey(pem).export({ format: 'der', type: 'spki' }).toString('base64')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const sha512Of = (buf) => crypto.createHash('sha512').update(buf).digest('base64')

const args = process.argv.slice(2)
if (args.includes('--new-key')) {
  if (fs.existsSync(KEY)) die(`${KEY} already exists. Installed copies trust only that key; not replacing it.`)
  const { privateKey } = crypto.generateKeyPairSync('ed25519')
  fs.mkdirSync(path.dirname(KEY), { recursive: true })
  fs.writeFileSync(KEY, privateKey.export({ format: 'pem', type: 'pkcs8' }), { mode: 0o600, flag: 'wx' })
  const src = fs.readFileSync(SIG_FILE, 'utf8')
  fs.writeFileSync(SIG_FILE, src.replace(/UPDATE_PUBLIC_KEY = '[^']*'/, () => `UPDATE_PUBLIC_KEY = '${publicOf(privateKey)}'`))
  console.log(`Made ${KEY}\nKeep a backup somewhere safe: without it, nobody can be updated.`)
  process.exit(0)
}

const dry = args.includes('--dry-run')
const version = args.find((a) => !a.startsWith('--'))
if (!/^\d+\.\d+\.\d+$/.test(version ?? '')) die('Usage: npm run release -- <version, e.g. 0.2.1> [--dry-run]')
const newer = (a, b) => {
  const [x, y] = [a, b].map((s) => s.split('.').map(Number))
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]
  return false
}
if (!fs.existsSync(KEY)) die(`The release key is missing (${KEY}).`)
const pem = fs.readFileSync(KEY, 'utf8')
if (!fs.readFileSync(SIG_FILE, 'utf8').includes(publicOf(pem))) die('The release key doesn’t match the one in src/main/updatesig.ts; installed copies would refuse this update.')
if (!dry && git('status', '--porcelain')) die('There are uncommitted changes. Commit them first, so the release matches the code.')

// GitHub: the repository from the "origin" remote, signed in with the token Git already uses for pushing.
let gh = null
if (!dry) {
  const m = git('remote', 'get-url', 'origin').match(/github\.com[/:]([^/]+)\/([^/.]+)/)
  if (!m) die('The "origin" remote isn’t a GitHub repository.')
  const cred = execFileSync('git', ['credential', 'fill'], { cwd: root, input: 'protocol=https\nhost=github.com\n\n', encoding: 'utf8' })
  const token = cred.match(/^password=(.*)$/m)?.[1]
  if (!token) die('No GitHub sign-in found. Push once by hand (git push) to sign in, then run this again.')
  const api = async (p, init = {}) => {
    const r = await fetch(p.startsWith('https://') ? p : `https://api.github.com/repos/${m[1]}/${m[2]}${p}`, {
      ...init,
      headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', ...init.headers }
    })
    if (!r.ok && r.status !== 404) throw new Error(`GitHub answered ${r.status} for ${p.split('?')[0]}: ${(await r.text()).slice(0, 200)}`)
    return r
  }
  gh = { owner: m[1], repo: m[2], api }
  await api('')
}

const live = await fetch(`${SITE}/latest.yml?t=${Date.now()}`)
if (!live.ok && live.status !== 404) die(`The update server answered ${live.status}; not publishing blind.`)
const published = live.ok ? ((await live.text()).match(/^version: (\S+)/m)?.[1] ?? null) : null
if (published && !newer(version, published)) die(`${published} is already published; give a newer version.`)
const pkgFile = path.join(root, 'package.json')
const lockFile = path.join(root, 'package-lock.json')
const before = [fs.readFileSync(pkgFile, 'utf8'), fs.readFileSync(lockFile, 'utf8')]
const current = JSON.parse(before[0]).version
if (version !== current && !newer(version, current)) die(`Vertex is already at ${current}; give a newer version.`)
const restore = () => {
  fs.writeFileSync(pkgFile, before[0])
  fs.writeFileSync(lockFile, before[1])
}

/** Waits for the Linux build of this commit and returns the AppImage it attached to the release. */
async function linuxBuild(sha) {
  console.log(`== Waiting for GitHub to build the Linux AppImage (Actions › ${WORKFLOW}; about 6 minutes)`)
  const t0 = Date.now()
  let runInfo = null
  for (;;) {
    if (Date.now() - t0 > 45 * 60_000) throw new Error('The Linux build took more than 45 minutes.')
    // A dropped connection while waiting is retried; only GitHub's answer ends the wait.
    const runs = await gh
      .api(`/actions/runs?head_sha=${sha}&event=push&per_page=20`)
      .then(async (r) => (await r.json()).workflow_runs ?? [])
      .catch((e) => (console.log(`   (GitHub didn’t answer: ${String(e?.message ?? e)}; trying again)`), null))
    if (runs) runInfo = runs.find((r) => r.name === WORKFLOW && r.head_branch === `v${version}`) ?? null
    if (runInfo?.status === 'completed') break
    await sleep(15_000)
  }
  if (runInfo.conclusion !== 'success') throw new Error(`The Linux build failed (${runInfo.html_url}). Nothing was published. Fix it, commit, and release the next version.`)
  const rel = await gh.api(`/releases/tags/v${version}`)
  if (!rel.ok) throw new Error('The Linux build finished but made no GitHub release.')
  const release = await rel.json()
  const a = release.assets.find((x) => x.name.endsWith('.AppImage'))
  if (!a) throw new Error('The GitHub release has no AppImage.')
  console.log(`== Downloading ${a.name}`)
  const r = await gh.api(a.url, { headers: { accept: 'application/octet-stream' } })
  const buf = Buffer.from(await r.arrayBuffer())
  if (buf.length !== a.size) throw new Error('The AppImage download was incomplete.')
  return { name: a.name, buf, release }
}

let committed = false
let deployed = false
try {
  console.log(`== Vertex ${version} (published: ${published ?? 'nothing yet'})`)
  fs.writeFileSync(pkgFile, before[0].replace(`"version": "${current}"`, `"version": "${version}"`))
  const lock = JSON.parse(before[1])
  lock.version = lock.packages[''].version = version
  fs.writeFileSync(lockFile, JSON.stringify(lock, null, 2) + '\n')

  console.log('== Checking')
  run('npm run lint')
  run('npm run typecheck')
  run('npm test')
  console.log('== Building Windows')
  run('npm run dist:x64')
  const winName = `Vertex-Setup-${version}-x64.exe`
  const installers = [{ name: winName, buf: fs.readFileSync(path.join(root, 'release', version, winName)), yml: 'latest.yml' }]

  let release = null
  if (!dry) {
    if (git('status', '--porcelain')) {
      git('add', 'package.json', 'package-lock.json')
      git('commit', '-m', `Vertex ${version}`)
    }
    git('tag', '-f', `v${version}`)
    committed = true
    git('push', 'origin', 'HEAD', `v${version}`)
    const linux = await linuxBuild(git('rev-parse', 'HEAD'))
    release = linux.release
    fs.mkdirSync(path.join(root, 'release', version), { recursive: true })
    fs.writeFileSync(path.join(root, 'release', version, linux.name), linux.buf)
    installers.push({ name: linux.name, buf: linux.buf, yml: 'latest-linux.yml' })
  }

  console.log('== Signing')
  for (const f of installers) {
    f.sha512 = sha512Of(f.buf)
    // Keep in step with src/main/updatesig.ts → signedText.
    const signed = ['vertex-update-1', version, `${f.name} ${f.buf.length} ${f.sha512}`].join('\n')
    const signature = crypto.sign(null, Buffer.from(signed), pem).toString('base64')
    f.text = `version: ${version}\nfiles:\n  - url: ${f.name}\n    sha512: ${f.sha512}\n    size: ${f.buf.length}\npath: ${f.name}\nsha512: ${f.sha512}\nreleaseDate: '${new Date().toISOString()}'\nvertexSignature: ${signature}\n`
  }

  console.log('== Publishing')
  fs.rmSync(PUBLIC, { recursive: true, force: true })
  fs.mkdirSync(path.join(PUBLIC, 'parts'), { recursive: true })
  const files = []
  for (const [n, f] of installers.entries()) {
    const parts = []
    for (let at = 0, i = 0; at < f.buf.length; at += PART, i++) {
      const p = `/parts/${version}-${n}-${String(i).padStart(2, '0')}.bin`
      const piece = f.buf.subarray(at, at + PART)
      fs.writeFileSync(path.join(PUBLIC, p), piece)
      parts.push({ path: p, size: piece.length })
    }
    fs.writeFileSync(path.join(PUBLIC, f.yml), f.text)
    files.push({ file: f.name, size: f.buf.length, parts })
  }
  fs.writeFileSync(path.join(PUBLIC, 'release.json'), JSON.stringify({ version, files }, null, 2))
  if (dry) {
    console.log('== Dry run: built and signed, not deployed')
  } else {
    run('npx --yes wrangler@4.160.1 deploy', path.join(root, 'updates'))
    deployed = true
    console.log('== Checking the live server')
    for (const f of installers) {
      for (let i = 0; ; i++) {
        const t = await fetch(`${SITE}/${f.yml}?t=${Date.now()}`).then((r) => (r.ok ? r.text() : '')).catch(() => '')
        if (t === f.text) break
        if (i > 20) throw new Error(`The live server doesn’t show ${f.yml} for this release yet.`)
        await sleep(3000)
      }
      const got = Buffer.from(await (await fetch(`${SITE}/${f.name}`)).arrayBuffer())
      if (sha512Of(got) !== f.sha512) throw new Error(`The live ${f.name} doesn’t match what was built!`)
    }

    console.log('== Adding the Windows installer to the GitHub release')
    const win = installers[0]
    for (const a of release.assets.filter((x) => x.name === win.name)) await gh.api(`/releases/assets/${a.id}`, { method: 'DELETE' })
    await gh.api(`https://uploads.github.com/repos/${gh.owner}/${gh.repo}/releases/${release.id}/assets?name=${encodeURIComponent(win.name)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: win.buf
    })
    console.log(`== Done: Vertex ${version} is live at ${SITE} and on ${release.html_url}`)
  }
} catch (e) {
  if (!committed) restore()
  die(String(e?.message ?? e) + (committed && !deployed ? '\nNothing was published to the update server.' : ''))
}
if (dry) restore()
