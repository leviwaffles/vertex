// About Vertex: logo, versions, updates, licenses.
import { vx } from '../../common/vx'
import { bootTheme } from '../../common/theme'
import { h } from '../../common/dom'
import { logoSvg } from '@shared/logo'
import type { UpdateStatus } from '@shared/ipc'

const app = document.getElementById('app')!

async function main(): Promise<void> {
  const logo = h('div.big-logo')
  await bootTheme((_s, t) => (logo.innerHTML = logoSvg(t.accents.accents, { size: 120, dot: 'var(--text)', stroke: 8 })))
  const info = await vx.invoke('system.info')
  const upd = h('div.upd')
  const renderUpd = (u: UpdateStatus) => {
    upd.replaceChildren(
      h('span.muted', u.state === 'disabled' ? u.message ?? 'Updates disabled' : u.state === 'checking' ? 'Checking for updates…' : u.state === 'downloading' ? `Downloading ${u.version ?? ''} ${u.progress ? Math.round(u.progress * 100) + '%' : ''}` : u.state === 'ready' ? `Version ${u.version} is ready` : u.state === 'none' ? 'Vertex is up to date' : u.state === 'error' ? `Update error: ${u.message}` : ''),
      u.state === 'ready' ? h('button.btn.primary.small', { onclick: () => vx.invoke('updates.install') }, 'Restart to update') : h('button.btn.small', { disabled: u.state === 'disabled' || u.state === 'checking', onclick: () => vx.invoke('updates.check') }, 'Check for updates')
    )
  }
  renderUpd(await vx.invoke('updates.status'))
  vx.on('updates', renderUpd)
  const row = (k: string, v: string) => h('div.kv', h('span.muted', k), h('span', v))
  app.append(
    h(
      'div.page.about',
      logo,
      h('h1', 'Vertex'),
      h('p.tag.muted', 'The point where lines meet.'),
      h('div.card.versions', row('Version', info.appVersion), row('Electron', info.versions.electron), row('Chromium', info.versions.chrome), row('Node.js', info.versions.node), row('V8', info.versions.v8), row('Platform', info.platform)),
      upd,
      h('p.muted.small', 'Interface typeface: IBM Plex Mono, licensed under the SIL Open Font License 1.1. ', h('a', { href: '/fonts/OFL.txt' }, 'Read license'), '. Optional scripture typeface: IBM Plex Serif, same license. ', h('a', { href: '/fonts/OFL-IBMPlexSerif.txt' }, 'Read license'), '.'),
      h('p.muted.small', 'Ad and tracker blocking by Ghostery’s open-source filter engine (MPL-2.0). Built on Electron and Chromium.')
    )
  )
}

void main()
