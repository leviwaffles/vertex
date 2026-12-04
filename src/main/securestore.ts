// Whether passwords and keys can be stored safely. Windows: DPAPI (safeStorage). Linux: the desktop's keyring
// (GNOME Keyring / KWallet through libsecret). Without a keyring, Chromium falls back to "basic_text": a
// key built into every copy of Chromium, which protects nothing, so Vertex treats that as not available.
import { safeStorage } from 'electron'

/** Linux backends that aren't a real keyring. */
const WEAK = new Set(['basic_text', 'unknown'])

export function canEncrypt(): boolean {
  if (!safeStorage.isEncryptionAvailable()) return false
  if (process.platform === 'linux') return !WEAK.has(safeStorage.getSelectedStorageBackend())
  return true
}
