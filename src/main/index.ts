import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { readFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import icon from '../../build/icon.png?asset'
import { parseBambuColors, parseSpoolColors } from '../shared/filament'
import { parsePartsCsv } from '../shared/parseCsv'
import { buildProject, SELECT_ALL, summarize, type Catalog } from '../shared/project'
import type { Filament, FilamentSettings, OpenResult } from '../shared/types'
import { registerAbout } from './about'
import { bambuColorsFile } from './bambu'
import { loadCatalog } from './catalog'
import { createGeometry } from './geometry'
import { registerParts } from './parts'
import { customDir, dataDir, filamentDir, libraryDir, userFile } from './paths'
import { registerPlates } from './plateHandlers'
import { registerPrinting } from './printHandlers'
import { addRecent, listRecent } from './recent'
import { readJson, writeJson } from './store'
import { registerUpdates } from './updates'

let catalog: Promise<Catalog> | null = null

function getCatalog(): Promise<Catalog> {
  catalog ??= loadCatalog(dataDir()).catch((error) => {
    catalog = null
    throw error
  })
  return catalog
}

const recentStore = (): string => userFile('recent.json')
const filamentStore = (): string => userFile('filaments.json')

async function openProject(filePath: string): Promise<OpenResult> {
  if (extname(filePath).toLowerCase() !== '.csv') {
    return { ok: false, error: 'That is not a .csv file. Export your parts list from Rebrickable as CSV.' }
  }

  try {
    const text = await readFile(filePath, 'utf8')
    const project = buildProject(parsePartsCsv(text), await getCatalog(), filePath, basename(filePath))

    // A failure to remember the file shouldn't stop it from opening.
    await addRecent(recentStore(), {
      filePath,
      fileName: project.fileName,
      pieces: summarize(project.lines, SELECT_ALL).pieces,
      openedAt: new Date().toISOString()
    }).catch((error) => console.warn('Could not save the recent list', error))

    return { ok: true, project }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    return { ok: false, error: `Could not open ${basename(filePath)}. ${reason}` }
  }
}

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 960,
    minHeight: 640,
    show: false,
    title: 'BrickSlicer',
    icon,
    backgroundColor: '#111417',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true
    }
  })

  window.once('ready-to-show', () => window.show())
  // Links open in the web browser, never in a window of this app
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url)
    return { action: 'deny' }
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    window.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    window.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  const geometry = createGeometry(() => ({
    libraryDir: libraryDir(),
    dataDir: dataDir(),
    customDir: customDir()
  }))

  ipcMain.handle('project:pick', async (event) => {
    const window = BrowserWindow.fromWebContents(event.sender)!
    const { canceled, filePaths } = await dialog.showOpenDialog(window, {
      properties: ['openFile'],
      filters: [{ name: 'Parts list', extensions: ['csv'] }]
    })
    return canceled ? null : openProject(filePaths[0])
  })
  ipcMain.handle('project:open', (_event, filePath: string) => openProject(filePath))
  ipcMain.handle('project:recent', () => listRecent(recentStore()))

  const parts = registerParts(geometry)
  registerAbout()
  const allowShowing = registerPrinting(geometry)
  registerPlates(geometry, allowShowing)
  registerUpdates(geometry.stop, () => {
    catalog = null
    parts.reset()
  })

  ipcMain.handle('filaments:get', async () => {
    // Either list may be missing, for example with no Bambu Studio installed
    const colors = (path: string, parse: (json: string) => Filament[]): Promise<Filament[]> =>
      readFile(path, 'utf8').then(parse).catch(() => [])
    const filaments = [
      ...(await colors(bambuColorsFile(), parseBambuColors)),
      ...(await colors(join(filamentDir(), 'other-filaments.json'), parseSpoolColors))
    ]
    if (filaments.length === 0) {
      throw new Error('Install Bambu Studio to see which filament matches each color.')
    }
    const settings = await readJson<FilamentSettings>(filamentStore(), { picks: {}, owned: [] })
    return { filaments, settings }
  })
  ipcMain.handle('filaments:save', (_event, settings: FilamentSettings) =>
    writeJson(filamentStore(), settings)
  )

  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => app.quit())
