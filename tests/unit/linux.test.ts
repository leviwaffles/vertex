import { describe, expect, it } from 'vitest'
import { linuxBattery, parseProcNetDev } from '../../src/main/widgets/sysinfo'
import { desktopEntry, execArg } from '../../src/main/linuxdesktop'

describe('Linux: system monitor', () => {
  const dev = `Inter-|   Receive                                                |  Transmit
 face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed
    lo: 9000000   1000    0    0    0     0          0         0  9000000    1000    0    0    0     0       0          0
  eth0: 1500   10    0    0    0     0          0         0     700     5    0    0    0     0       0          0
 wlan0:500 3 0 0 0 0 0 0 300 2 0 0 0 0 0 0
`
  it('adds up network bytes from /proc/net/dev, leaving out loopback', () => {
    expect(parseProcNetDev(dev)).toEqual({ rx: 2000, tx: 1000 })
    expect(parseProcNetDev('nothing here')).toBeNull()
  })
  it('reads a battery from /sys/class/power_supply', () => {
    expect(linuxBattery('Battery\n', '87\n', 'Discharging\n')).toEqual({ percent: 87, charging: false })
    expect(linuxBattery('Battery', '100', 'Full')).toEqual({ percent: 100, charging: true })
    expect(linuxBattery('Battery', '40', 'Charging')).toEqual({ percent: 40, charging: true })
    expect(linuxBattery('Mains', '', '')).toBeNull()
    expect(linuxBattery('Battery', 'x', 'Charging')).toBeNull()
  })
})

describe('Linux: app-menu entry', () => {
  it('quotes the AppImage path as the Desktop Entry spec asks', () => {
    expect(execArg('/home/a/Apps/Vertex-0.3.1-x86_64.AppImage')).toBe('/home/a/Apps/Vertex-0.3.1-x86_64.AppImage')
    expect(execArg('/home/a/My Apps/Vertex.AppImage')).toBe('"/home/a/My Apps/Vertex.AppImage"')
    expect(execArg('/home/a/$x "q".AppImage')).toBe('"/home/a/\\\\$x \\\\"q\\\\".AppImage"')
    expect(execArg('/home/a/100%/V.AppImage')).toBe('/home/a/100%%/V.AppImage')
  })
  it('is a web browser that opens links and pages, with its own marker', () => {
    const e = desktopEntry('/opt/Vertex.AppImage', 'Vertex')
    expect(e).toMatch(/^\[Desktop Entry\]\n/)
    expect(e).toContain('Exec=/opt/Vertex.AppImage %U\n')
    expect(e).toContain('Categories=Network;WebBrowser;')
    expect(e).toContain('x-scheme-handler/http;x-scheme-handler/https;')
    expect(e).toContain('StartupWMClass=Vertex')
    expect(e).toContain('X-Vertex-AppImage=true')
  })
})
