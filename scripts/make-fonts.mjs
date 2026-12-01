// Converts the bundled IBM Plex TTFs (resources/) to woff2 in src/renderer/public/fonts.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import wawoff2 from 'wawoff2'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const src = path.join(root, 'resources')
const out = path.join(root, 'src', 'renderer', 'public', 'fonts')
fs.mkdirSync(out, { recursive: true })

const map = {
  'ibmplexmono_light.ttf': 'IBMPlexMono-Light.woff2',
  'ibmplexmono_regular.ttf': 'IBMPlexMono-Regular.woff2',
  'ibmplexmono_italic.ttf': 'IBMPlexMono-Italic.woff2',
  'ibmplexmono_medium.ttf': 'IBMPlexMono-Medium.woff2',
  'ibmplexmono_semibold.ttf': 'IBMPlexMono-SemiBold.woff2',
  'ibmplexmono_bold.ttf': 'IBMPlexMono-Bold.woff2',
  // Scripture text only (Settings › Bible).
  'ibmplexserif_regular.ttf': 'IBMPlexSerif-Regular.woff2',
  'ibmplexserif_italic.ttf': 'IBMPlexSerif-Italic.woff2',
  'ibmplexserif_semibold.ttf': 'IBMPlexSerif-SemiBold.woff2'
}

for (const [from, to] of Object.entries(map)) {
  const dest = path.join(out, to)
  if (fs.existsSync(dest) && fs.statSync(dest).mtimeMs > fs.statSync(path.join(src, from)).mtimeMs) continue
  const woff2 = await wawoff2.compress(fs.readFileSync(path.join(src, from)))
  fs.writeFileSync(dest, woff2)
  console.log('font', to, (woff2.length / 1024).toFixed(0) + ' KB')
}
fs.copyFileSync(path.join(src, 'OFL-IBMPlexMono.txt'), path.join(out, 'OFL.txt'))
fs.copyFileSync(path.join(src, 'OFL-IBMPlexSerif.txt'), path.join(out, 'OFL-IBMPlexSerif.txt'))
