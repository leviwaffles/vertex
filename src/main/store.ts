// Small JSON file stores with atomic writes (write temp file, then rename) and debounced saving.
import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'

export const dataDir = () => app.getPath('userData')
export const dataPath = (...p: string[]) => path.join(dataDir(), ...p)

export function writeFileAtomic(file: string, data: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`
  fs.writeFileSync(tmp, data, 'utf8')
  fs.renameSync(tmp, file)
}

/** Read JSON; a corrupt file is backed up (file.corrupt-<time>) and `null` is returned. */
export function readJson(file: string): unknown {
  if (!fs.existsSync(file)) return null
  const raw = fs.readFileSync(file, 'utf8')
  try {
    return JSON.parse(raw)
  } catch {
    try {
      fs.renameSync(file, `${file}.corrupt-${Date.now()}`)
    } catch {
      /* ignore */
    }
    return null
  }
}

export class JsonStore<T> {
  private timer: NodeJS.Timeout | null = null
  data: T
  constructor(
    readonly file: string,
    load: (raw: unknown) => T
  ) {
    this.data = load(readJson(file))
  }
  save(delay = 300): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => this.flush(), delay)
  }
  flush(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    try {
      writeFileAtomic(this.file, JSON.stringify(this.data, null, 2))
    } catch (err) {
      console.error('Failed to save', this.file, err)
    }
  }
}
