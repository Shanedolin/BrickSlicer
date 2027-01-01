import { app } from 'electron'
import { statSync } from 'node:fs'
import { join } from 'node:path'

export const userFile = (name: string): string => join(app.getPath('userData'), name)

/** Where "Update library" puts fresh copies, since an installed app can't write beside itself. */
export const updatedDir = {
  library: (): string => userFile('ldraw-library'),
  data: (): string => userFile('part-data')
}

export const customDir = (): string => userFile('my-parts')

function modified(path: string): number {
  try {
    return statSync(path).mtimeMs
  } catch {
    return 0
  }
}

/** The newer of the copy that came with the app and one fetched by "Update library". */
function newest(folder: 'library' | 'data', probe: string): string {
  // An installed app keeps them beside its code; in development they're in resources/
  const shipped = app.isPackaged ? process.resourcesPath : join(app.getAppPath(), 'resources')
  const bundled = join(shipped, folder)
  const updated = updatedDir[folder]()
  return modified(join(updated, probe)) > modified(join(bundled, probe)) ? updated : bundled
}

export const libraryDir = (): string => newest('library', 'complete.zip')
export const dataDir = (): string => newest('data', 'parts.csv')
/** Found separately, since data fetched by 0.1.0 has no filament list */
export const filamentDir = (): string => newest('data', 'other-filaments.json')

export function libraryDate(): string | null {
  const time = modified(join(libraryDir(), 'complete.zip'))
  return time ? new Date(time).toISOString() : null
}
