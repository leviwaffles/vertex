// Preload for the browser chrome (title bar, tabs, toolbar), the overlay layer and the AI panel.
import { exposeBridge } from './bridge'

if (location.protocol === 'vertex:' && ['chrome', 'overlay', 'aipanel'].includes(location.hostname)) {
  exposeBridge()
}
