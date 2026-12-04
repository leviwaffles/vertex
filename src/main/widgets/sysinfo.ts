// System monitor data, read in main (widgets never touch the OS): CPU load from os.cpus() deltas,
// memory from os, the system drive's free space from fs.statfs, network throughput from byte counters
// (Windows: `netstat -e`; Linux: /proc/net/dev), and the battery (Windows: one cached PowerShell CIM query
// per minute; Linux: /sys/class/power_supply). None on desktops.
// Everything is sampled only while a System monitor widget asks, and nothing is stored.
import os from 'node:os'
import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { powerMonitor } from 'electron'

export interface SysStats {
  at: number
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

let lastCpu: { idle: number; total: number } | null = null
function cpuTimes(): { idle: number; total: number } {
  let idle = 0
  let total = 0
  for (const c of os.cpus()) {
    idle += c.times.idle
    total += c.times.user + c.times.nice + c.times.sys + c.times.irq + c.times.idle
  }
  return { idle, total }
}

/** Busy share between two cpu-time samples (0–100). */
export function cpuPercent(a: { idle: number; total: number }, b: { idle: number; total: number }): number {
  const dt = b.total - a.total
  if (dt <= 0) return 0
  return Math.max(0, Math.min(100, Math.round((1 - (b.idle - a.idle) / dt) * 100)))
}

/** Received/sent byte totals from `netstat -e` output (the "Bytes" row). */
export function parseNetstat(out: string): { rx: number; tx: number } | null {
  const m = /^\s*Bytes\s+(\d+)\s+(\d+)/m.exec(out)
  return m ? { rx: Number(m[1]), tx: Number(m[2]) } : null
}

const run = (file: string, args: string[], timeout = 4000) =>
  new Promise<string>((res) => execFile(file, args, { windowsHide: true, timeout }, (err, stdout) => res(err ? '' : String(stdout))))

/** Received/sent byte totals from /proc/net/dev, every interface but loopback. */
export function parseProcNetDev(text: string): { rx: number; tx: number } | null {
  let rx = 0, tx = 0, seen = false
  for (const line of text.split('\n')) {
    const m = /^\s*([^:\s]+):\s*(.*)$/.exec(line)
    if (!m || m[1] === 'lo') continue
    const n = m[2].trim().split(/\s+/).map(Number)
    if (n.length < 9 || n.some((x) => !Number.isFinite(x))) continue
    rx += n[0]
    tx += n[8]
    seen = true
  }
  return seen ? { rx, tx } : null
}

/** A battery from /sys/class/power_supply/<name>/{type,capacity,status}; null for chargers and the like. */
export function linuxBattery(type: string, capacity: string, status: string): SysStats['battery'] {
  if (type.trim() !== 'Battery') return null
  const percent = Number(capacity.trim())
  if (!Number.isFinite(percent)) return null
  return { percent: Math.max(0, Math.min(100, Math.round(percent))), charging: status.trim() !== 'Discharging' }
}

/** Memory in use on Linux: what isn't available (free memory alone leaves out the reclaimable cache). */
function linuxMemUsed(): number | null {
  try {
    const kb = /^MemAvailable:\s+(\d+) kB/m.exec(fs.readFileSync('/proc/meminfo', 'utf8'))?.[1]
    return kb ? os.totalmem() - Number(kb) * 1024 : null
  } catch {
    return null
  }
}

const read = (p: string) => {
  try {
    return fs.readFileSync(p, 'utf8')
  } catch {
    return ''
  }
}

let lastNet: { rx: number; tx: number; at: number } | null = null
async function network(): Promise<SysStats['net']> {
  const n = process.platform === 'win32' ? parseNetstat(await run('netstat', ['-e'])) : process.platform === 'linux' ? parseProcNetDev(read('/proc/net/dev')) : null
  if (!n) return null
  const now = Date.now()
  const prev = lastNet
  lastNet = { ...n, at: now }
  if (!prev || now - prev.at < 500 || n.rx < prev.rx) return { down: 0, up: 0 }
  const s = (now - prev.at) / 1000
  return { down: Math.round((n.rx - prev.rx) / s), up: Math.round((n.tx - prev.tx) / s) }
}

let battery: { value: SysStats['battery']; at: number } | null = null
async function batteryInfo(): Promise<SysStats['battery']> {
  if (battery && Date.now() - battery.at < 60_000) return battery.value
  if (process.platform === 'linux') {
    const dir = '/sys/class/power_supply'
    let value: SysStats['battery'] = null
    try {
      for (const name of fs.readdirSync(dir)) {
        value = linuxBattery(read(path.join(dir, name, 'type')), read(path.join(dir, name, 'capacity')), read(path.join(dir, name, 'status')))
        if (value) break
      }
    } catch {
      value = null
    }
    battery = { value, at: Date.now() }
    return value
  }
  if (process.platform !== 'win32') return null
  const out = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Get-CimInstance Win32_Battery | Select-Object -First 1 EstimatedChargeRemaining,BatteryStatus | ConvertTo-Json -Compress'], 8000)
  let value: SysStats['battery'] = null
  try {
    const j = out.trim() ? (JSON.parse(out) as { EstimatedChargeRemaining?: number; BatteryStatus?: number }) : null
    // BatteryStatus 2 = on AC; 6–9 = charging.
    if (j && typeof j.EstimatedChargeRemaining === 'number') value = { percent: j.EstimatedChargeRemaining, charging: j.BatteryStatus === 2 || (j.BatteryStatus ?? 0) >= 6 }
  } catch {
    value = null
  }
  battery = { value, at: Date.now() }
  return value
}

function disk(): SysStats['disk'] {
  try {
    const root = path.parse(process.env.SystemDrive ? `${process.env.SystemDrive}\\` : os.homedir()).root
    const s = fs.statfsSync(root)
    return { free: s.bavail * s.bsize, total: s.blocks * s.bsize, name: root.replace(/\\$/, '') }
  } catch {
    return null
  }
}

export async function sysStats(): Promise<SysStats> {
  const now = cpuTimes()
  const cpu = lastCpu ? cpuPercent(lastCpu, now) : 0
  lastCpu = now
  const cpus = os.cpus()
  const [net, bat] = await Promise.all([network(), batteryInfo()])
  return {
    at: Date.now(),
    cpu,
    cores: cpus.length,
    cpuName: (cpus[0]?.model ?? '').replace(/\s+/g, ' ').trim(),
    mem: { used: (process.platform === 'linux' ? linuxMemUsed() : null) ?? os.totalmem() - os.freemem(), total: os.totalmem() },
    disk: disk(),
    net,
    battery: bat,
    onBattery: powerMonitor.isOnBatteryPower(),
    uptime: os.uptime()
  }
}
