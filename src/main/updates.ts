import { ipcMain } from 'electron'
import { downloadData } from './download'
import { libraryDate, updatedDir } from './paths'

/** The "Update library" button: fresh LDraw parts, Rebrickable tables and filament colors. */
export function registerUpdates(beforeSwap: () => Promise<void>, onUpdated: () => void): void {
  let running: AbortController | null = null

  ipcMain.handle('library:info', () => ({ updated: libraryDate() }))
  ipcMain.handle('library:cancel', () => running?.abort())
  ipcMain.handle('library:update', async (event) => {
    if (running) throw new Error('An update is already running.')
    running = new AbortController()
    const { signal } = running
    try {
      await downloadData({
        libraryDir: updatedDir.library(),
        dataDir: updatedDir.data(),
        signal,
        beforeSwap,
        onProgress: (progress) => event.sender.send('library:progress', progress)
      })
      onUpdated()
      return true
    } catch (error) {
      if (signal.aborted) return false
      const reason = error instanceof Error ? error.message : String(error)
      throw new Error(`The update didn't finish. Check your internet connection. (${reason})`)
    } finally {
      running = null
    }
  })
}
