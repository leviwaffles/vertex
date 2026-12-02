// The workspace switch animation. Just before a window changes workspace, the page you're on is
// captured and shown in a small transparent view on top; the switch happens underneath, then the
// captured page glides out in the direction you're going and fades, showing the new workspace.
// The view is plain HTML with no Vertex APIs (no preload, sandboxed, can't navigate or open windows),
// created once per window and reused.
import { WebContentsView, type BaseWindow, type NativeImage, type Rectangle } from 'electron'

const PAGE = `<!doctype html><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<style>
html,body{margin:0;height:100%;overflow:hidden;background:transparent}
img{position:absolute;inset:0;width:100%;height:100%;display:block;will-change:transform,opacity;transform-origin:50% 50%}
img.go{transition:transform var(--d) cubic-bezier(.32,0,.15,1),opacity var(--d) cubic-bezier(.4,0,.2,1)}
</style>
<img id="i" alt="">
<script>
const i = document.getElementById('i')
const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
window.vxShow = async (src) => {
  i.className = ''
  i.style.transform = ''
  i.style.opacity = '1'
  i.src = src
  await i.decode().catch(() => {})
  await frame()
  return true
}
window.vxPlay = (dir, ms) => new Promise((done) => {
  i.style.setProperty('--d', ms + 'ms')
  i.className = 'go'
  i.style.transform = 'translateX(' + (-dir * 7) + '%) scale(.97)'
  i.style.opacity = '0'
  setTimeout(() => { i.removeAttribute('src'); done(true) }, ms + 20)
})
</script>`

export class WorkspaceFx {
  private view: WebContentsView | null = null
  private ready: Promise<void> | null = null
  private run = 0
  /** True while a switch animation is on screen (the window skips its own content fade then). */
  active = false

  constructor(private win: BaseWindow) {}

  private ensure(): Promise<void> {
    if (this.view && this.ready) return this.ready
    const v = new WebContentsView({ webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: true, spellcheck: false, backgroundThrottling: false } })
    v.setBackgroundColor('#00000000')
    v.setVisible(false)
    v.webContents.on('will-navigate', (e) => e.preventDefault())
    v.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    this.win.contentView.addChildView(v)
    this.view = v
    this.ready = new Promise<void>((resolve) => {
      v.webContents.once('did-finish-load', () => resolve())
      v.webContents.once('did-fail-load', () => resolve())
    })
    void v.webContents.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(PAGE)}`)
    return this.ready
  }

  /** Get the view ready ahead of the first switch. */
  warm(): void {
    void this.ensure()
  }

  /**
   * Animate a switch: `capture` gives the current page (or null to skip), `bounds` where it is,
   * `above` what must stay on top (open popups), and `swap` does the switch itself. Returns false if
   * it didn't animate (the caller then switches as usual). A newer switch cancels an older one.
   */
  async play(opts: { capture: () => Promise<NativeImage | null>; bounds: Rectangle; radius: number; dir: 1 | -1; ms: number; above?: WebContentsView | null; swap: () => void }): Promise<boolean> {
    const run = ++this.run
    const late = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), ms))])
    try {
      await late(this.ensure(), 400)
      const img = await late(opts.capture(), 160)
      const v = this.view
      if (run !== this.run || !v || !img || img.isEmpty() || v.webContents.isDestroyed()) return false
      const src = `data:image/jpeg;base64,${img.toJPEG(88).toString('base64')}`
      if (!(await late(v.webContents.executeJavaScript(`window.vxShow(${JSON.stringify(src)})`), 250))) return false
      if (run !== this.run || this.win.isDestroyed()) return false
      v.setBounds(opts.bounds)
      v.setBorderRadius(opts.radius)
      this.win.contentView.addChildView(v)
      if (opts.above) this.win.contentView.addChildView(opts.above)
      v.setVisible(true)
      this.active = true
      opts.swap()
      await late(v.webContents.executeJavaScript(`window.vxPlay(${opts.dir}, ${Math.round(opts.ms)})`), opts.ms + 300)
      return true
    } catch {
      return false
    } finally {
      if (run === this.run) {
        this.active = false
        if (this.view && !this.win.isDestroyed()) this.view.setVisible(false)
      }
    }
  }

  destroy(): void {
    if (this.view && !this.view.webContents.isDestroyed()) this.view.webContents.close()
    this.view = null
  }
}
