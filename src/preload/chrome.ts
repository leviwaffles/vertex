// Preload for the browser chrome (title bar, tabs, toolbar) and the overlay layer.
import { exposeBridge } from './bridge'

if (location.protocol === 'vertex:' && (location.hostname === 'chrome' || location.hostname === 'overlay')) {
  exposeBridge()
}
