// Small shared app state: recently closed tabs.
import type { ClosedTab } from '@shared/types'

class ClosedTabs {
  private list: ClosedTab[] = []
  push(t: ClosedTab): void {
    if (!t.url || t.url.startsWith('data:')) return
    this.list.push(t)
    if (this.list.length > 25) this.list.shift()
  }
  pop(): ClosedTab | undefined {
    return this.list.pop()
  }
  recent(n = 10): ClosedTab[] {
    return this.list.slice(-n).reverse()
  }
  remove(url: string): void {
    const i = this.list.map((t) => t.url).lastIndexOf(url)
    if (i >= 0) this.list.splice(i, 1)
  }
}

export const closedTabs = new ClosedTabs()
