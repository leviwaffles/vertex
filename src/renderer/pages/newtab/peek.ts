// Peek: hold a key to hide every widget and see just the background. Never while typing, editing the
// board, or with another key held.

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.getAttribute('role') === 'application')

export function initPeek(key: () => string): void {
  const root = document.documentElement
  const stop = () => root.classList.remove('peek')
  addEventListener('keydown', (e) => {
    const k = key()
    if (!k || e.code !== k) return stop()
    if (e.repeat) return root.classList.contains('peek') ? e.preventDefault() : undefined
    const mods = [e.ctrlKey && !/^Control/.test(k), e.altKey, e.metaKey, e.shiftKey]
    if (mods.some(Boolean) || typing(e.target) || root.classList.contains('board-editing') || root.classList.contains('overlay') || document.querySelector('dialog[open]')) return
    e.preventDefault()
    root.classList.add('peek')
  })
  addEventListener('keyup', (e) => e.code === key() && stop())
  addEventListener('blur', stop)
  document.addEventListener('visibilitychange', stop)
}
