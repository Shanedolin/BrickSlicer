/** Print checks, previews, STL export, the fit test and handing files to Bambu Studio. */
import { BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { spawn } from 'node:child_process'
import { safeName } from '../shared/export'
import { DEFAULT_STATE, upgradeFit, type Fit, type FitState } from '../shared/fit'
import { turn } from '../shared/solid/orient'
import type {
  ExportRequest,
  ExportResult,
  PrintCheck,
  PrintModel,
  TurnAxis
} from '../shared/types'
import type { createGeometry } from './geometry'
import type { Rotations } from './geometryMessages'
import { bambuStudio } from './bambu'
import { userFile } from './paths'
import { readJson, writeJson } from './store'

const orientationStore = (): string => userFile('orientations.json')
const fitStore = (): string => userFile('fit.json')

/** Returns a way to let the window show other files this app writes. */
export function registerPrinting(geometry: ReturnType<typeof createGeometry>): (path: string) => void {
  // Only files this app just wrote may be opened from the window
  const saved = new Set<string>()

  async function askWhere(
    sender: Electron.WebContents,
    defaultName: string,
    name: string,
    extension: string
  ): Promise<string | null> {
    const window = BrowserWindow.fromWebContents(sender)!
    const { canceled, filePath } = await dialog.showSaveDialog(window, {
      defaultPath: defaultName,
      filters: [{ name, extensions: [extension] }]
    })
    return canceled || !filePath ? null : filePath
  }

  ipcMain.handle('print:check', (event, ldrawIds: string[]) =>
    geometry.run<PrintCheck[]>({ type: 'check', ldrawIds }, (progress) =>
      event.sender.send('print:checkProgress', progress)
    )
  )

  ipcMain.handle(
    'print:model',
    async (_event, ldrawId: string, fit: Fit, how?: TurnAxis): Promise<PrintModel> => {
      const rotations = await readJson<Rotations>(orientationStore(), {})
      if (how === 'auto') delete rotations[ldrawId]
      const build = (rotation: number[] | null) =>
        geometry.run<PrintModel & { rotation: number[] }>({ type: 'printModel', ldrawId, fit, rotation })

      let model = await build(rotations[ldrawId] ?? null)
      if (how && how !== 'auto') {
        rotations[ldrawId] = turn(model.rotation, how)
        model = await build(rotations[ldrawId])
      }
      if (how) await writeJson(orientationStore(), rotations)
      return model
    }
  )

  ipcMain.handle('fit:get', async () => upgradeFit(await readJson<FitState>(fitStore(), DEFAULT_STATE)))
  ipcMain.handle('fit:save', (_event, state: FitState) => writeJson(fitStore(), state))

  ipcMain.handle('print:export', async (event, request: ExportRequest): Promise<ExportResult | null> => {
    const filePath = await askWhere(event.sender, `${safeName(request.title)} STLs.zip`, 'Zip', 'zip')
    if (!filePath) return null
    const rotations = await readJson<Rotations>(orientationStore(), {})
    const result = await geometry.run<{ files: number; failed: number } | null>(
      { type: 'export', request, rotations, filePath },
      (progress) => event.sender.send('print:exportProgress', progress)
    )
    if (!result) return null
    saved.add(filePath)
    return { filePath, ...result }
  })
  ipcMain.handle('print:cancelExport', () => geometry.run({ type: 'cancelExport' }))

  ipcMain.handle('print:testCard', async (event) => {
    const filePath = await askWhere(event.sender, '3003 fit test.stl', 'STL model', 'stl')
    if (!filePath) return null
    await geometry.run({ type: 'testCard', filePath })
    saved.add(filePath)
    return filePath
  })

  ipcMain.handle('bambu:installed', () => bambuStudio() !== null)
  ipcMain.handle('bambu:open', (_event, filePath: string) => {
    const bambu = bambuStudio()
    if (!bambu || !saved.has(filePath)) throw new Error("Couldn't open that in Bambu Studio.")
    spawn(bambu, [filePath], { detached: true, stdio: 'ignore' }).unref()
  })
  ipcMain.handle('file:show', (_event, filePath: string) => {
    if (saved.has(filePath)) shell.showItemInFolder(filePath)
  })

  return (path) => saved.add(path)
}
