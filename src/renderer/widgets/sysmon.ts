// System monitor: CPU, memory, battery, disk and network, read by main (wsys 'system.stats') only
// while this widget is showing. Sparklines keep the last couple of minutes; nothing is stored.
import { h, bytes } from '../common/dom'
import type { WidgetContext, WidgetHandle } from './api'
import { sparkline } from './lib-ui'
import './styles/tools.css'

type S = { every: '1' | '2' | '5'; show: 'all' | 'cpu' }
interface Stats {
  cpu: number
  cores: number
  cpuName: string
  mem: { used: number; total: number }
  disk: { free: number; total: number; name: string } | null
  net: { down: number; up: number } | null
  battery: { percent: number; charging: boolean } | null
  onBattery: boolean
  uptime: number
}

const KEEP = 60

export function rate(bps: number): string {
  if (bps < 1024) return `${Math.round(bps)} B/s`
  if (bps < 1024 ** 2) return `${(bps / 1024).toFixed(bps < 10240 ? 1 : 0)} KB/s`
  return `${(bps / 1024 ** 2).toFixed(1)} MB/s`
}

export function mount(ctx: WidgetContext): WidgetHandle {
  const root = h('div.wsys')
  ctx.el.append(root)
  const hist = { cpu: [] as number[], mem: [] as number[], down: [] as number[] }
  let last: Stats | null = null
  let allowed = false
  const s = () => ctx.settings as S
  const push = (k: keyof typeof hist, v: number) => {
    hist[k].push(v)
    if (hist[k].length > KEEP) hist[k].shift()
  }

  const meter = (label: string, value: string, pct: number | null, spark?: number[], sub?: string) =>
    h(
      'div.smet',
      h('div.sh', h('span.wk-sub', label), h('b.wk-num', value)),
      pct !== null ? h('div.sbar', h('i', { style: `width:${Math.max(0, Math.min(100, pct)).toFixed(1)}%` })) : null,
      spark && spark.length > 1 ? h('div.sspark', { html: sparkline(spark, { fill: true, label }) }) : null,
      sub ? h('div.wk-sub.ssub', sub) : null
    )

  const draw = () => {
    const x = last
    if (!x) return
    const memPct = (x.mem.used / x.mem.total) * 100
    const parts = [meter('CPU', `${x.cpu}%`, x.cpu, hist.cpu, `${x.cores} threads`), meter('Memory', `${Math.round(memPct)}%`, memPct, hist.mem, `${bytes(x.mem.used)} of ${bytes(x.mem.total)}`)]
    if (s().show === 'all') {
      if (x.battery) parts.push(meter('Battery', `${x.battery.percent}%`, x.battery.percent, undefined, x.battery.charging ? 'Charging' : x.onBattery ? 'On battery' : 'Plugged in'))
      if (x.disk) parts.push(meter(`Disk ${x.disk.name}`, `${bytes(x.disk.free)} free`, ((x.disk.total - x.disk.free) / x.disk.total) * 100, undefined, `of ${bytes(x.disk.total)}`))
      if (x.net) parts.push(meter('Network', `↓ ${rate(x.net.down)}`, null, hist.down, `↑ ${rate(x.net.up)}`))
    }
    root.replaceChildren(...parts)
  }

  const tick = async () => {
    if (ctx.preview) {
      const t = Date.now() / 1000
      last = { cpu: Math.round(30 + Math.sin(t) * 20), cores: 16, cpuName: 'CPU', mem: { used: 11e9, total: 32e9 }, disk: { free: 412e9, total: 1e12, name: 'C:' }, net: { down: 240_000, up: 31_000 }, battery: null, onBattery: false, uptime: 3600 }
    } else {
      if (!allowed) return
      last = await ctx.sys<Stats>('system.stats')
    }
    push('cpu', last.cpu)
    push('mem', (last.mem.used / last.mem.total) * 100)
    push('down', last.net?.down ?? 0)
    ctx.state.ready()
    draw()
  }

  let stop = () => {}
  const start = () => {
    stop()
    stop = ctx.every(Number(s().every) * 1000, () => void tick().catch(() => {}), { immediate: true })
  }
  if (ctx.preview) start()
  else
    void ctx.permission('system').then((ok) => {
      allowed = ok
      if (!ok) return ctx.state.empty('System monitor needs permission to read system info', { label: 'Allow', run: () => void ctx.permission('system').then((y) => ((allowed = y), y && start())) })
      start()
    })
  return { update: () => (start(), draw()) }
}
