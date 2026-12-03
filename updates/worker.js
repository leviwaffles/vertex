// Vertex's update server. Cloudflare serves files up to 25 MB, so release.mjs stores each installer in
// pieces; this joins them into one download. Windows copies read latest.yml, Linux AppImages read
// latest-linux.yml (both signed by release.mjs). Everything else is a small page with download links.
const page = (rel) => {
  const win = rel.files.find((f) => f.file.endsWith('.exe'))
  const linux = rel.files.find((f) => f.file.endsWith('.AppImage'))
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Vertex</title>
<style>:root{color-scheme:light dark}body{font:15px/1.6 'IBM Plex Mono',ui-monospace,Consolas,monospace;max-width:560px;margin:14vh auto;padding:0 20px}a.b{display:inline-block;padding:9px 18px;border-radius:8px;background:#C77398;color:#000;text-decoration:none;margin:0 8px 8px 0}p.s{opacity:.7;font-size:13px}</style>
<h1>Vertex</h1><p>A minimal, deeply customizable browser for Windows and Linux.</p><p>${win ? `<a class="b" href="/download">Windows · ${rel.version}</a>` : ''}${linux ? `<a class="b" href="/download/linux">Linux AppImage · ${rel.version}</a>` : ''}</p>
<p class="s">Windows may say it doesn’t recognise the app, because the installer isn’t code-signed. On Linux, allow the AppImage to run as a program (chmod +x), then open it. Once installed, Vertex keeps itself up to date.</p></html>`
}

const text = (body, type = 'text/plain; charset=utf-8', status = 200, extra = {}) =>
  new Response(body, { status, headers: { 'content-type': type, 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff', ...extra } })

export default {
  async fetch(req, env) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return text('Not allowed', undefined, 405)
    const url = new URL(req.url)
    const asset = (p) => env.ASSETS.fetch(new Request(new URL(p, url.origin)))
    const current = await asset('/release.json')
    if (!current.ok) return text('Nothing published yet', undefined, 404)
    const rel = await current.json() // { version, files: [{ file, size, parts: [{ path, size }] }] }
    const go = (f) => (f ? new Response(null, { status: 302, headers: { location: `/${f.file}`, 'cache-control': 'no-cache' } }) : text('Not found', undefined, 404))

    if (url.pathname === '/latest.yml' || url.pathname === '/latest-linux.yml') {
      const r = await asset(url.pathname)
      if (!r.ok) return text('Not found', undefined, 404)
      return text(req.method === 'HEAD' ? null : await r.text(), 'text/yaml; charset=utf-8')
    }
    if (url.pathname === '/download') return go(rel.files.find((f) => f.file.endsWith('.exe')))
    if (url.pathname === '/download/linux') return go(rel.files.find((f) => f.file.endsWith('.AppImage')))
    if (url.pathname === '/') return text(page(rel), 'text/html; charset=utf-8', 200, { 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" })
    const file = rel.files.find((f) => url.pathname === `/${f.file}`)
    if (!file) return text('Not found', undefined, 404)

    const headers = {
      'content-type': 'application/octet-stream',
      'content-length': String(file.size),
      'content-disposition': `attachment; filename="${file.file}"`,
      'cache-control': 'no-transform',
      'x-content-type-options': 'nosniff'
    }
    if (req.method === 'HEAD') return new Response(null, { headers })
    const { readable, writable } = new FixedLengthStream(file.size)
    const pump = async () => {
      for (const p of file.parts) {
        const r = await asset(p.path)
        if (!r.ok) throw new Error(`missing ${p.path}`)
        await r.body.pipeTo(writable, { preventClose: true })
      }
      await writable.close()
    }
    pump().catch((e) => writable.abort(e).catch(() => undefined))
    return new Response(readable, { headers })
  }
}
