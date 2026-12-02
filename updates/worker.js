// Vertex's update server. Cloudflare serves files up to 25 MB, so release.mjs stores the installer in
// pieces; this joins them into one download. Everything else is a small page with a download link.
const page = (version) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Vertex</title>
<style>:root{color-scheme:light dark}body{font:15px/1.6 'IBM Plex Mono',ui-monospace,Consolas,monospace;max-width:560px;margin:14vh auto;padding:0 20px}a.b{display:inline-block;padding:9px 18px;border-radius:8px;background:#C77398;color:#000;text-decoration:none}p.s{opacity:.7;font-size:13px}</style>
<h1>Vertex</h1><p>A minimal, deeply customizable browser for Windows.</p><p><a class="b" href="/download">Download ${version}</a></p>
<p class="s">Windows may say it doesn’t recognise the app, because the installer isn’t code-signed. Once installed, Vertex keeps itself up to date.</p></html>`

const text = (body, type = 'text/plain; charset=utf-8', status = 200, extra = {}) =>
  new Response(body, { status, headers: { 'content-type': type, 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff', ...extra } })

export default {
  async fetch(req, env) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return text('Not allowed', undefined, 405)
    const url = new URL(req.url)
    const asset = (p) => env.ASSETS.fetch(new Request(new URL(p, url.origin)))
    const current = await asset('/release.json')
    if (!current.ok) return text('Nothing published yet', undefined, 404)
    const rel = await current.json() // { version, file, size, parts: [{ path, size }] }

    if (url.pathname === '/latest.yml') return text(req.method === 'HEAD' ? null : await (await asset('/latest.yml')).text(), 'text/yaml; charset=utf-8')
    if (url.pathname === '/download') return new Response(null, { status: 302, headers: { location: `/${rel.file}`, 'cache-control': 'no-cache' } })
    if (url.pathname === '/') return text(page(rel.version), 'text/html; charset=utf-8', 200, { 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" })
    if (url.pathname !== `/${rel.file}`) return text('Not found', undefined, 404)

    const headers = {
      'content-type': 'application/octet-stream',
      'content-length': String(rel.size),
      'content-disposition': `attachment; filename="${rel.file}"`,
      'cache-control': 'no-transform',
      'x-content-type-options': 'nosniff'
    }
    if (req.method === 'HEAD') return new Response(null, { headers })
    const { readable, writable } = new FixedLengthStream(rel.size)
    const pump = async () => {
      for (const p of rel.parts) {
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
