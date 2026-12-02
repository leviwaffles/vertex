// The light on the glass follows the cursor: each glass widget near it gets the cursor's place relative to
// itself (--gl-x, --gl-y), and "lit" while the cursor is over or right beside it. One pass per frame,
// only while the cursor moves. While the board scrolls, only the widgets right by the cursor follow on every frame
// (repainting every rim would cost the 60 fps); the rest catch up when it stops.
import { DURATION, LIGHT } from '@shared/tokens'
import type { Runtime } from './runtime'

export class GlassLight {
  private x = -1e5
  private y = -1e5
  private frame = 0
  private all = false
  private settle: ReturnType<typeof setTimeout> | undefined
  private touched = new Set<HTMLElement[]>()

  constructor(
    private rt: Runtime,
    private still: () => boolean
  ) {
    addEventListener(
      'pointermove',
      (e) => {
        this.x = e.clientX
        this.y = e.clientY
        this.request()
      },
      { passive: true }
    )
    addEventListener(
      'scroll',
      () => {
        this.request(false)
        clearTimeout(this.settle)
        this.settle = setTimeout(() => this.request(), DURATION.short)
      },
      { passive: true }
    )
    document.documentElement.addEventListener('pointerleave', () => {
      this.x = this.y = -1e5
      this.request()
    })
  }

  private request(all = true): void {
    this.all ||= all
    if (this.frame || !this.rt.settings().newTab.glass.enabled) return
    this.frame = requestAnimationFrame(() => {
      this.frame = 0
      const full = this.all
      this.all = false
      this.draw(full)
    })
  }

  private draw(full: boolean): void {
    const keep = new Set<HTMLElement[]>()
    const next = new Map<HTMLElement[], { x: number; y: number; d: number; k: number }>()
    if (!this.still()) {
      // Read every place first, then write.
      for (const host of this.rt.hosts.values()) {
        const box = host.lightBox()
        const r = box?.getBoundingClientRect()
        if (!box || !r) continue
        const dx = Math.max(r.left - this.x, 0, this.x - r.right)
        const dy = Math.max(r.top - this.y, 0, this.y - r.bottom)
        const d = Math.hypot(dx, dy)
        if (!full && d >= LIGHT.near) {
          if (this.touched.has(host.light)) keep.add(host.light)
        } else if (d < LIGHT.far) next.set(host.light, { x: this.x - r.left, y: this.y - r.top, d, k: r.width / Math.max(1, box.offsetWidth) })
      }
    }
    for (const light of this.touched) {
      if (next.has(light)) continue
      if (keep.has(light)) {
        for (const el of light) el.classList.remove('lit')
        continue
      }
      for (const el of light) {
        el.style.removeProperty('--gl-x')
        el.style.removeProperty('--gl-y')
        el.classList.remove('lit')
      }
    }
    for (const [light, p] of next) {
      for (const el of light) {
        el.style.setProperty('--gl-x', `${Math.round(p.x / p.k)}px`)
        el.style.setProperty('--gl-y', `${Math.round(p.y / p.k)}px`)
        el.classList.toggle('lit', p.d < LIGHT.near)
      }
    }
    this.touched = new Set([...next.keys(), ...keep])
  }
}
