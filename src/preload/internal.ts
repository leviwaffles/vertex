// Preload attached to tab views. It exposes the bridge ONLY on Vertex's own internal pages;
// on every web page it does nothing at all. Main also verifies the sender URL on every call.
import { INTERNAL_PAGES } from '@shared/url'
import { exposeBridge } from './bridge'

if (
  location.protocol === 'vertex:' &&
  (INTERNAL_PAGES as readonly string[]).includes(location.hostname) &&
  window.top === window
) {
  exposeBridge()
}
