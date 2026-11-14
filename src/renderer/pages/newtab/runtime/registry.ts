// Widget code registry. Every src/renderer/widgets/<type>.ts is its own lazily loaded chunk: a board
// only downloads and parses the code for the widget types it actually shows.
import type { WidgetModule } from '../../../widgets/api'

const loaders = import.meta.glob<WidgetModule>(['../../../widgets/*.ts', '!../../../widgets/api.ts', '!../../../widgets/channels.ts', '!../../../widgets/lib-*.ts'])

const byType = new Map<string, () => Promise<WidgetModule>>()
for (const [path, load] of Object.entries(loaders)) {
  const type = path.split('/').pop()!.replace(/\.ts$/, '')
  byType.set(type, load)
}

const cache = new Map<string, Promise<WidgetModule>>()

export function hasCode(type: string): boolean {
  return byType.has(type)
}

/** Load a widget type's code once; later calls share the same promise. */
export function loadWidget(type: string): Promise<WidgetModule> {
  let p = cache.get(type)
  if (!p) {
    const load = byType.get(type)
    p = load ? load() : Promise.reject(new Error(`No code for widget type “${type}”`))
    // A failed load (e.g. a broken chunk) can be retried with Reload.
    p.catch(() => cache.delete(type))
    cache.set(type, p)
  }
  return p
}
