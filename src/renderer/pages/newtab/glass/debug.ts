// The hidden glass debug overlay (LIQUID-GLASS.md §9), Ctrl+Shift+G: frames a second, draws, glass widgets
// and the render path. It measures only while it's open, and costs nothing otherwise.
import { h } from '../../../common/dom'
import type { Runtime } from '../runtime/runtime'
import type { GlassCompositor } from './compositor'

export function initGlassDebug(rt: Runtime, gc: GlassCompositor): void {
  let el: HTMLElement | null = null
  let raf = 0
  let timer: ReturnType<typeof setInterval> | undefined
  const close = () => {
    cancelAnimationFrame(raf)
    clearInterval(timer)
    el?.remove()
    el = null
  }
  const open = () => {
    el = h('aside.g-debug', { role: 'status', 'aria-label': 'Glass debug' })
    document.body.append(el)
    let frames = 0
    const count = () => {
      frames++
      raf = requestAnimationFrame(count)
    }
    raf = requestAnimationFrame(count)
    let t0 = performance.now()
    let d0 = gc.stats.draws
    const show = () => {
      const now = performance.now()
      const secs = (now - t0) / 1000
      const fps = frames / secs
      const draws = (gc.stats.draws - d0) / secs
      frames = 0
      t0 = now
      d0 = gc.stats.draws
      const g = rt.glass()
      const all = [...rt.hosts.values()].filter((x) => x.glassLook)
      const sys = rt.system()
      const rows: [string, string][] = [
        ['FPS', fps.toFixed(0)],
        ['Draws', `${draws.toFixed(1)}/s · ${gc.stats.draws} total`],
        ['Glass', `${gc.stats.shapes} on canvas · ${all.length - document.querySelectorAll('section.w.g-lens').length} CSS · ${all.length} in all`],
        ['Path', !g.enabled ? 'off' : g.forced ? 'solid (Windows transparency off)' : gc.stats.path === 'webgl' ? 'WebGL2' : `CSS${gc.stats.why ? ` (${gc.stats.why})` : g.performance === 'saver' ? (rt.settings().newTab.glass.performance === 'balanced' ? ' (on battery)' : ' (Battery saver)') : ''}`],
        ['Mode', `${g.variant} · ${rt.settings().newTab.glass.performance}${sys.onBattery ? ' · on battery' : ''}${sys.reduceTransparency ? ' · transparency off' : ''}`],
        ['DPR', `${Math.min(2, devicePixelRatio)} (screen ${devicePixelRatio})`]
      ]
      el?.replaceChildren(...rows.map(([k, v]) => h('div', h('b', k), h('span', v))))
    }
    show()
    timer = setInterval(show, 500)
  }
  addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || !e.shiftKey || e.altKey || e.code !== 'KeyG') return
    e.preventDefault()
    if (el) close()
    else open()
  })
}
