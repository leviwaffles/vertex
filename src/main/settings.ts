// The settings service: one validated Settings object, persisted to settings.json and broadcast on change.
import { defaultSettings } from '@shared/defaults'
import { normalizeSettings, setPath } from '@shared/settings'
import type { Settings, SettingsSection } from '@shared/types'
import { JsonStore, dataPath } from './store'

type Listener = (s: Settings, prev: Settings, path: string) => void

class SettingsService {
  private store!: JsonStore<Settings>
  private listeners = new Set<Listener>()

  init(): void {
    this.store = new JsonStore(dataPath('settings.json'), normalizeSettings)
    this.store.save(0)
  }

  get value(): Settings {
    return this.store.data
  }

  /** Set by dotted path. The result is re-normalized so invalid values can't get in. */
  set(path: string, value: unknown): void {
    if (typeof path !== 'string' || !/^[a-zA-Z0-9_.-]+$/.test(path) || path.split('.').some((k) => k === '__proto__' || k === 'constructor' || k === 'prototype')) {
      throw new Error('Bad settings path')
    }
    const prev = this.store.data
    const next = normalizeSettings(setPath(prev, path, value))
    this.store.data = next
    this.store.save()
    this.emit(prev, path)
  }

  replaceAll(raw: unknown): void {
    const prev = this.store.data
    this.store.data = normalizeSettings(raw)
    this.store.save(0)
    this.emit(prev, '*')
  }

  reset(section: SettingsSection | 'all'): void {
    const def = defaultSettings()
    if (section === 'all') return this.replaceAll(def)
    this.set(section, def[section])
  }

  flush(): void {
    this.store.flush()
  }

  onChange(fn: Listener): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private emit(prev: Settings, path: string): void {
    for (const fn of this.listeners) {
      try {
        fn(this.store.data, prev, path)
      } catch (err) {
        console.error(err)
      }
    }
  }
}

export const settings = new SettingsService()
