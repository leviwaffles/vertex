// IPC for the widget data layer: fetch, permissions and keys. Every method is new-tab-only (permission
// changes from Settings only) and checks that the instance really exists on a board.
import type { WebContents } from 'electron'
import { PERMISSION_LABELS, registerTestWidgetDef, type WidgetDef, type WidgetPermission } from '@shared/widgets/catalog'
import { offscreen } from '../testmode'

import { broadcast, handle, v } from '../ipc'
import { findInstance, onInstanceCopied, onInstanceGone } from './boards'
import { resetFetchState, setTestCa, widgetFetch } from './fetch'
import { hasPermission, permissionState, requestPermission, resetGrants, setGrant, setLocalHosts } from './permissions'
import { copySecrets, dropSecrets, secretNames, secretsAvailable, setSecret } from './secrets'
import { runWsys, WSYS_OPS } from './system'
import { searchPlaces } from './geo'
import { initBibleIpc, sweepDrops } from '../bible/userstore'

const ID = /^[A-Za-z0-9_-]{1,64}$/
const PERMS = Object.keys(PERMISSION_LABELS) as WidgetPermission[]

const instanceId = (x: unknown): string => {
  const id = v.str(x, 64)
  if (!ID.test(id) || !findInstance(id)) throw new Error('Unknown widget')
  return id
}

export function initWidgetDataIpc(isPrivate: (wc: WebContents) => boolean): void {
  const changed = () => broadcast('widgetPerms', permissionState())
  onInstanceGone((id) => dropSecrets(id))
  onInstanceCopied((from, to) => copySecrets(from, to))

  initBibleIpc(isPrivate)
  handle('wfetch', (_c, id, url, opts) => widgetFetch(instanceId(id), v.str(url, 4096), opts))
  handle('wperm.has', (_c, id, perm) => {
    const inst = findInstance(instanceId(id))
    return !!inst && hasPermission(inst.type, v.oneOf(perm, PERMS))
  })
  handle('wperm.request', (c, id, perm, anchor) =>
    requestPermission(instanceId(id), v.oneOf(perm, PERMS), c.sender, isPrivate(c.sender), anchor ? v.rect(anchor) : undefined, changed)
  )
  handle('wperm.state', () => permissionState())
  handle('wperm.set', (_c, type, perm, grant) => setGrant(v.str(type, 40), v.oneOf(perm, PERMS), grant === null ? null : v.oneOf(grant, ['allow', 'deny'] as const), changed))
  handle('wperm.reset', (_c, type) => resetGrants(type === null ? null : v.str(type, 40), changed))
  handle('wperm.localHosts', (_c, hosts) => setLocalHosts(hosts, changed))
  handle('wsecret.set', (c, id, name, value) => {
    if (isPrivate(c.sender)) throw new Error('Keys can’t be saved in a private window')
    setSecret(instanceId(id), v.str(name, 40), value === null ? null : v.str(value, 4096))
  })
  // Off-screen tests (unpackaged builds with VERTEX_TEST_OFFSCREEN=1) get a hook to set up a test widget
  // type, a local test server and a test certificate. Never present in an installed Vertex.
  if (offscreen) {
    ;(globalThis as Record<string, unknown>).__vxWidgetTest = {
      addType: (d: WidgetDef) => registerTestWidgetDef(d),
      localHosts: (list: string[]) => setLocalHosts(list, changed),
      ca: (pem: string | undefined) => setTestCa(pem),
      reset: () => resetFetchState(),
      sweepBible: (now: number) => sweepDrops(now),
      grant: (type: string, perm: WidgetPermission) => setGrant(type, perm, 'allow', changed)
    }
  }
  handle('wsys', (c, id, op, args) => runWsys(c.sender, instanceId(id), v.oneOf(op, WSYS_OPS), Array.isArray(args) ? args : []))
  handle('geo.search', (_c, q) => searchPlaces(v.str(q, 100)))
  handle('wsecret.names', (_c, id) => ({ names: secretNames(instanceId(id)), encryption: secretsAvailable() }))
}
