/** Build plate settings, plans, and the Bambu projects and STLs made from them. */
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { safeName } from '../shared/export'
import { DEFAULT_SPACING, type Bed } from '../shared/plates'
import type { PlateEstimate } from '../shared/sliceInfo'
import type {
  PlateEstimates,
  PlateExport,
  PlatePlan,
  PlateRequest,
  PlateSettings,
  PlateSetup
} from '../shared/types'
import { BED_TYPES, bambuChoices, bambuStudio, loadBambu, type Bambu } from './bambu'
import type { createGeometry } from './geometry'
import type { Rotations } from './geometryMessages'
import { userFile } from './paths'
import { slice } from './slicing'
import { readJson, writeJson } from './store'

const settingsStore = (): string => userFile('plates.json')
const orientationStore = (): string => userFile('orientations.json')

/** Used to show plates when Bambu Studio isn't installed */
const PLAIN_BED: Bed = { width: 256, depth: 256, height: 250, keepOut: [] }

const FIRST_PRINTER = 'Bambu Lab P1P 0.4 nozzle'

export function registerPlates(geometry: ReturnType<typeof createGeometry>, allow: (path: string) => void): void {
  let bambu: Promise<Bambu | null> | null = null
  const getBambu = (): Promise<Bambu | null> => {
    bambu ??= loadBambu().catch((error) => {
      bambu = null
      throw error
    })
    return bambu
  }

  async function bedFor(printer: string): Promise<Bed> {
    return (await getBambu())?.printers.find((p) => p.name === printer)?.bed ?? PLAIN_BED
  }

  async function job(request: PlateRequest) {
    return {
      request,
      bed: await bedFor(request.printer),
      rotations: await readJson<Rotations>(orientationStore(), {})
    }
  }

  async function writeProjects(
    request: PlateRequest,
    folder: string,
    onProgress: (progress: { done: number; total: number }) => void
  ): Promise<{ files: string[]; plates: number } | null> {
    const installed = await getBambu()
    const printer = installed?.printers.find((p) => p.name === request.printer)
    if (!installed || !printer) throw new Error('Bambu Studio is needed to make a Bambu project.')

    const settings: Record<number, Record<string, unknown>> = {}
    for (const color of request.colors) {
      const { type, hex } = color.filament
      settings[color.id] = await installed.settings(printer, type, hex, request.bedType)
    }
    await mkdir(folder, { recursive: true })
    return geometry.run(
      { type: 'projects', ...(await job(request)), settings, version: installed.version, folder },
      onProgress
    )
  }

  ipcMain.handle('plates:setup', async (): Promise<PlateSetup> => {
    const installed = await getBambu()
    const printers = installed?.printers.map(({ name, bed }) => ({
      name,
      label: name.replace(' 0.4 nozzle', ''),
      bed
    })) ?? [{ name: '', label: '256 × 256 mm bed', bed: PLAIN_BED }]

    const saved = await readJson<Partial<PlateSettings>>(settingsStore(), {})
    const theirs = await bambuChoices()
    const known = (name?: string): string | undefined => printers.find((p) => p.name === name)?.name
    return {
      printers,
      bedTypes: BED_TYPES,
      bambu: installed !== null,
      settings: {
        printer:
          known(saved.printer) ?? known(theirs.printer) ?? known(FIRST_PRINTER) ?? printers[0].name,
        bedType: saved.bedType ?? theirs.bedType ?? 'Textured PEI Plate',
        spacing: saved.spacing ?? DEFAULT_SPACING
      }
    }
  })
  ipcMain.handle('plates:save', (_event, settings: PlateSettings) => writeJson(settingsStore(), settings))

  ipcMain.handle('plates:plan', async (_event, request: PlateRequest) =>
    geometry.run<PlatePlan>({ type: 'plan', ...(await job(request)) })
  )

  ipcMain.handle('plates:projects', async (event, request: PlateRequest): Promise<PlateExport | null> => {
    const window = BrowserWindow.fromWebContents(event.sender)!
    const { canceled, filePaths } = await dialog.showOpenDialog(window, {
      title: 'Where should the Bambu projects go?',
      buttonLabel: 'Save here',
      properties: ['openDirectory', 'createDirectory']
    })
    if (canceled) return null
    const folder = join(filePaths[0], `${safeName(request.title)} Bambu projects`)
    const made = await writeProjects(request, folder, (progress) =>
      event.sender.send('plates:progress', progress)
    )
    if (!made) return null
    allow(folder)
    return { filePath: folder, plates: made.plates }
  })

  ipcMain.handle('plates:stls', async (event, request: PlateRequest): Promise<PlateExport | null> => {
    const window = BrowserWindow.fromWebContents(event.sender)!
    const { canceled, filePath } = await dialog.showSaveDialog(window, {
      defaultPath: `${safeName(request.title)} plates.zip`,
      filters: [{ name: 'Zip', extensions: ['zip'] }]
    })
    if (canceled || !filePath) return null
    const made = await geometry.run<{ plates: number } | null>(
      { type: 'plateStls', ...(await job(request)), filePath },
      (progress) => event.sender.send('plates:progress', progress)
    )
    if (!made) return null
    allow(filePath)
    return { filePath, plates: made.plates }
  })

  ipcMain.handle('plates:open', async (event, request: PlateRequest) => {
    const exe = bambuStudio()
    if (!exe) throw new Error("Couldn't find Bambu Studio.")
    const folder = userFile(join('bambu-projects', safeName(request.title)))
    const made = await writeProjects(request, folder, (progress) =>
      event.sender.send('plates:progress', progress)
    )
    if (!made) return
    if (made.files.length === 0) throw new Error('None of these parts fit on this printer.')
    spawn(exe, [made.files[0]], { detached: true, stdio: 'ignore' }).unref()
    // Only the first part of a split color opens; show the rest
    if (made.files.length > 1) shell.showItemInFolder(made.files[0])
  })

  ipcMain.handle('plates:cancel', () => geometry.run({ type: 'cancelPlates' }))

  let estimating: AbortController | null = null
  ipcMain.handle('plates:cancelEstimate', () => estimating?.abort())
  ipcMain.handle('plates:estimate', async (event, request: PlateRequest): Promise<PlateEstimates | null> => {
    const exe = bambuStudio()
    if (!exe) throw new Error("Couldn't find Bambu Studio.")
    estimating?.abort()
    estimating = new AbortController()
    const { signal } = estimating
    const folder = await mkdtemp(join(app.getPath('temp'), 'brickslicer-slice-'))
    try {
      const estimates: PlateEstimates = {}
      // A color at a time, so there's progress to show and Bambu Studio doesn't swamp the PC
      for (const [index, color] of request.colors.entries()) {
        event.sender.send('plates:estimateProgress', { done: index, total: request.colors.length })
        const work = join(folder, String(color.id))
        const made = await writeProjects({ ...request, colors: [color] }, work, () => {})
        const plates: PlateEstimate[] = []
        for (const [n, file] of (made?.files ?? []).entries()) {
          signal.throwIfAborted()
          plates.push(...(await slice(exe, file, join(work, String(n)), signal)))
        }
        estimates[color.id] = plates
      }
      return estimates
    } catch (error) {
      if (signal.aborted) return null
      throw error
    } finally {
      // A cancelled Bambu Studio can hold its files for a moment
      await rm(folder, { recursive: true, force: true, maxRetries: 5 }).catch(() => {})
    }
  })
}
