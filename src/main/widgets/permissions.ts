// Widget permissions. Each widget type declares what it uses (catalog.ts). "network" to the type's own
// declared hosts needs no prompt (the gallery lists it before you add the widget); everything sensitive
// asks once through Vertex's own permission popup (drawn by main in the overlay layer, so the page
// can't fake or skip it). Answers live in their own file in main, not in settings, so no page can grant
// itself a permission through settings.set. Settings › New Tab lists and resets them.
import type { WebContents } from 'electron'
import { PERMISSION_ASKS, widgetDef, type WidgetPermission } from '@shared/widgets/catalog'
import { JsonStore, dataPath } from '../store'
import { findInstance } from './boards'
import { hostMatches } from './fetchcore'
import { cleanPermFile, type Grant, type PermFile } from '@shared/widgets/perms'

export type { PermFile }

let store: JsonStore<PermFile> | null = null
const file = () => (store ??= new JsonStore(dataPath('widget-permissions.json'), cleanPermFile))

export function permissionState(): PermFile {
  return file().data
}

export function localHosts(): string[] {
  return file().data.localHosts
}

export function isLocalAllowed(host: string): boolean {
  return localHosts().some((p) => hostMatches(host, p))
}

/** Does this widget type hold `perm` right now (declared and, if sensitive, allowed)? Never asks. */
export function hasPermission(type: string, perm: WidgetPermission): boolean {
  const def = widgetDef(type)
  if (!def || !def.permissions.includes(perm)) return false
  if (perm === 'network') return true
  return file().data.grants[type]?.[perm] === 'allow'
}

function save(next: PermFile, onChange?: () => void): void {
  file().data = cleanPermFile(next)
  file().flush()
  onChange?.()
}

export function setGrant(type: string, perm: WidgetPermission, grant: Grant | null, onChange?: () => void): void {
  const d = file().data
  const g = { ...(d.grants[type] ?? {}) }
  if (grant) g[perm] = grant
  else delete g[perm]
  save({ ...d, grants: { ...d.grants, [type]: g } }, onChange)
}

export function resetGrants(type: string | null, onChange?: () => void): void {
  const d = file().data
  const grants = { ...d.grants }
  if (type) delete grants[type]
  save({ ...d, grants: type ? grants : {} }, onChange)
}

export function setLocalHosts(list: unknown, onChange?: () => void): string[] {
  save({ ...file().data, localHosts: Array.isArray(list) ? list : [] }, onChange)
  return file().data.localHosts
}

export interface AskInfo {
  wc: WebContents
  isPrivate: boolean
  widgetName: string
  label: string
  /** Where the widget is, in window coordinates, so the prompt appears beside it. */
  anchor?: { x: number; y: number; width: number; height: number }
}
export type PermissionPrompter = (info: AskInfo) => Promise<{ allow: boolean; remember: boolean } | null>

let prompter: PermissionPrompter = async () => null
export function setWidgetPrompter(fn: PermissionPrompter): void {
  prompter = fn
}

const pending = new Map<string, Promise<boolean>>()

/** A widget asks for a permission. Asks the user once per type (unless they untick Remember). */
export function requestPermission(instanceId: string, perm: WidgetPermission, wc: WebContents, isPrivate: boolean, anchor?: AskInfo['anchor'], onChange?: () => void): Promise<boolean> {
  const inst = findInstance(instanceId)
  const def = inst && widgetDef(inst.type)
  if (!inst || !def || !def.permissions.includes(perm)) return Promise.resolve(false)
  if (perm === 'network') return Promise.resolve(true)
  const saved = file().data.grants[def.type]?.[perm]
  if (saved) return Promise.resolve(saved === 'allow')
  const key = `${wc.id}:${def.type}:${perm}`
  const open = pending.get(key)
  if (open) return open
  const p = prompter({ wc, isPrivate, widgetName: def.name, label: PERMISSION_ASKS[perm], anchor })
    .then((res) => {
      if (!res) return false
      // Private windows record nothing, so an answer there lasts only for that request.
      if (res.remember && !isPrivate) setGrant(def.type, perm, res.allow ? 'allow' : 'deny', onChange)
      return res.allow
    })
    .finally(() => pending.delete(key))
  pending.set(key, p)
  return p
}
