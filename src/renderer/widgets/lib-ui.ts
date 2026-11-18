// Small drawing helpers shared by widgets: sparklines and bar charts (SVG, in the theme's accents),
// a soft chime (Web Audio, no files), and a host-name helper.

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** A sparkline as an SVG string, scaled to its box (viewBox 100×30). */
export function sparkline(values: number[], opts: { fill?: boolean; label?: string } = {}): string {
  const n = values.length
  if (!n) return ''
  const max = Math.max(1, ...values)
  const pts = values.map((v, i) => [n === 1 ? 50 : (i / (n - 1)) * 100, 28 - (v / max) * 25] as const)
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('')
  const area = opts.fill ? `<path d="${line}L100 30L0 30Z" fill="var(--a-widgetData)" opacity=".14"/>` : ''
  const [lx, ly] = pts[n - 1]
  return `<svg class="spark" viewBox="0 0 100 30" preserveAspectRatio="none" role="img" aria-label="${esc(opts.label ?? 'Trend')}">${area}<path d="${line}" fill="none" stroke="var(--a-widgetData)" stroke-width="1.6" vector-effect="non-scaling-stroke" stroke-linejoin="round"/><circle cx="${lx.toFixed(1)}" cy="${ly.toFixed(1)}" r="1.8" fill="var(--a-widgetHighlight)"/></svg>`
}

/** Vertical bars with labels under them; the highlighted index uses the highlight accent. */
export function bars(values: number[], labels: string[], opts: { highlight?: number; title?: (v: number, i: number) => string } = {}): HTMLElement {
  const max = Math.max(1, ...values)
  const wrap = document.createElement('div')
  wrap.className = 'wbars'
  wrap.setAttribute('role', 'img')
  values.forEach((v, i) => {
    const col = document.createElement('div')
    col.className = 'wbar' + (i === opts.highlight ? ' hi' : '')
    col.title = opts.title?.(v, i) ?? String(v)
    const fill = document.createElement('div')
    fill.className = 'fill'
    fill.style.height = `${Math.max(v > 0 ? 3 : 0, (v / max) * 100)}%`
    const lab = document.createElement('div')
    lab.className = 'lab'
    lab.textContent = labels[i] ?? ''
    col.append(fill, lab)
    wrap.append(col)
  })
  wrap.setAttribute('aria-label', values.map((v, i) => `${labels[i]}: ${opts.title?.(v, i) ?? v}`).join(', '))
  return wrap
}

let audio: AudioContext | null = null
/** A soft two-note chime, made with Web Audio (no sound files). */
export function chime(): void {
  try {
    audio ??= new AudioContext()
    const t = audio.currentTime
    for (const [i, f] of [880, 1318.5].entries()) {
      const o = audio.createOscillator()
      const g = audio.createGain()
      o.type = 'sine'
      o.frequency.value = f
      g.gain.setValueAtTime(0, t + i * 0.18)
      g.gain.linearRampToValueAtTime(0.18, t + i * 0.18 + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.18 + 1.2)
      o.connect(g).connect(audio.destination)
      o.start(t + i * 0.18)
      o.stop(t + i * 0.18 + 1.3)
    }
  } catch {
    /* no audio */
  }
}

/** "example.com" from a URL (no www.). */
export function host(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/** Compact number: 950, 1.2k, 34k, 1.5M. */
export function compact(n: number): string {
  if (n < 1000) return String(n)
  if (n < 10_000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`
  if (n < 1_000_000) return `${Math.round(n / 1000)}k`
  return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`
}
