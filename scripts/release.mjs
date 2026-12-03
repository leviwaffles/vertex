// Publishes a new version of Vertex to everyone:  npm run release -- 0.2.1
//
// 1. Checks the version is newer than the published one and that everything is committed.
// 2. Sets it in package.json, runs lint, typecheck and unit tests, builds the x64 installer.
// 3. Signs the release (version + file name, size and SHA-512) with the release key on this PC.
// 4. Splits the installer into 20 MB pieces in updates/public/ and deploys the vertex-updates Worker.
// 5. Downloads the live copy and checks it, then commits the version and tags it.
// 6. Pushes both to GitHub, where the tag builds the Linux AppImage (.github/workflows/appimage.yml).
//
//   --dry-run   everything but deploying and committing (package.json is put back)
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
const PART = 20_000_000
const die = (m) => {
  console.error(m)
  process.exit(1)
}
const run = (cmd, cwd = root) => execSync(cmd, { cwd, stdio: 'inherit' })
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim()
const publicOf = (pem) => crypto.createPublicKey(pem).export({ format: 'der', type: 'spki' }).toString('base64')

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
  console.log('== Building')
  run('npm run dist:x64')

  console.log('== Signing')
  const name = `Vertex-Setup-${version}-x64.exe`
  const exe = fs.readFileSync(path.join(root, 'release', version, name))
  const sha512 = crypto.createHash('sha512').update(exe).digest('base64')
  // Keep in step with src/main/updatesig.ts → signedText.
  const signed = ['vertex-update-1', version, `${name} ${exe.length} ${sha512}`].join('\n')
  const signature = crypto.sign(null, Buffer.from(signed), pem).toString('base64')
  const yml = `version: ${version}\nfiles:\n  - url: ${name}\n    sha512: ${sha512}\n    size: ${exe.length}\npath: ${name}\nsha512: ${sha512}\nreleaseDate: '${new Date().toISOString()}'\nvertexSignature: ${signature}\n`

  console.log('== Publishing')
  fs.rmSync(PUBLIC, { recursive: true, force: true })
  fs.mkdirSync(path.join(PUBLIC, 'parts'), { recursive: true })
  const parts = []
  for (let at = 0, i = 0; at < exe.length; at += PART, i++) {
    const p = `/parts/${version}-${String(i).padStart(2, '0')}.bin`
    const piece = exe.subarray(at, at + PART)
    fs.writeFileSync(path.join(PUBLIC, p), piece)
    parts.push({ path: p, size: piece.length })
  }
  fs.writeFileSync(path.join(PUBLIC, 'latest.yml'), yml)
  fs.writeFileSync(path.join(PUBLIC, 'release.json'), JSON.stringify({ version, file: name, size: exe.length, parts }, null, 2))
  if (dry) {
    console.log('== Dry run: built and signed, not deployed')
  } else {
    run('npx --yes wrangler@4.160.1 deploy', path.join(root, 'updates'))
    deployed = true
    console.log('== Checking the live server')
    for (let i = 0; ; i++) {
      const t = await fetch(`${SITE}/latest.yml?t=${Date.now()}`).then((r) => (r.ok ? r.text() : '')).catch(() => '')
      if (t === yml) break
      if (i > 20) throw new Error('The live server doesn’t show this release yet.')
      await new Promise((r) => setTimeout(r, 3000))
    }
    const got = Buffer.from(await (await fetch(`${SITE}/${name}`)).arrayBuffer())
    if (crypto.createHash('sha512').update(got).digest('base64') !== sha512) throw new Error('The live download doesn’t match what was built!')
    if (git('status', '--porcelain')) {
      git('add', 'package.json', 'package-lock.json')
      git('commit', '-m', `Vertex ${version}`)
    }
    git('tag', '-f', `v${version}`)
    try {
      git('push', 'origin', 'HEAD', `v${version}`)
      console.log('== Pushed to GitHub: the Linux AppImage builds there (Actions › Linux AppImage)')
    } catch (e) {
      console.log(`!! Not pushed to GitHub (${String(e?.message ?? e).split('\n')[0]}). Run: git push origin HEAD v${version}`)
    }
    console.log(`== Done: Vertex ${version} is live at ${SITE}`)
  }
} catch (e) {
  if (!deployed) restore()
  die(String(e?.message ?? e))
}
if (dry) restore()
