import { BrowserWindow, dialog, ipcMain } from 'electron'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { CUSTOM } from '../shared/ldraw/resolve'
import { parseStl } from '../shared/stl'
import type { PartMesh, Progress, Resolution, ResolveResult } from '../shared/types'
import type { createGeometry } from './geometry'
import { customDir, dataDir, userFile } from './paths'
import { readJson, writeJson } from './store'

const choiceStore = (): string => userFile('choices.json')

const readChoices = () => readJson<Record<string, string>>(choiceStore(), {})

export function registerParts(geometry: ReturnType<typeof createGeometry>) {
  let images: Record<string, string> | null = null

  async function partImages(parts: string[]): Promise<Record<string, string>> {
    images ??= await readJson<Record<string, string>>(join(dataDir(), 'part-images.json'), {})
    return Object.fromEntries(parts.filter((part) => images![part]).map((part) => [part, images![part]]))
  }

  const match = (
    parts: string[],
    choices: Record<string, string>,
    onProgress?: (progress: Progress) => void
  ): Promise<Resolution[]> => geometry.run<Resolution[]>({ type: 'resolve', parts, choices }, onProgress)

  async function choose(part: string, ldrawId: string | null): Promise<Resolution> {
    const choices = await readChoices()
    if (!ldrawId) delete choices[part]
    else if (ldrawId.startsWith(CUSTOM)) choices[part] = ldrawId
    else choices[part] = ldrawId.trim().toLowerCase().replace(/\.dat$/, '')

    const [resolution] = await match([part], choices)
    if (ldrawId && !['chosen', 'custom'].includes(resolution.match?.kind ?? '')) {
      throw new Error(`The LDraw library has no part "${ldrawId.trim()}".`)
    }
    await writeJson(choiceStore(), choices)
    return resolution
  }

  ipcMain.handle('parts:resolve', async (event, parts: string[]): Promise<ResolveResult> => {
    const resolutions = await match(parts, await readChoices(), (progress) =>
      event.sender.send('parts:progress', progress)
    )
    return { resolutions, images: await partImages(parts) }
  })

  ipcMain.handle('parts:choose', (_event, part: string, ldrawId: string | null) =>
    choose(part, ldrawId)
  )

  ipcMain.handle('parts:importStl', async (event, part: string) => {
    const window = BrowserWindow.fromWebContents(event.sender)!
    const { canceled, filePaths } = await dialog.showOpenDialog(window, {
      title: `Your STL for ${part}`,
      properties: ['openFile'],
      filters: [{ name: 'STL model', extensions: ['stl'] }]
    })
    if (canceled) return null

    const bytes = await readFile(filePaths[0])
    parseStl(bytes) // refuses an unreadable file before it's saved
    // A copy is kept, so moving or deleting the original doesn't break the part
    const file = `${part.replace(/[^\w-]/g, '_')}-${Date.now()}.stl`
    await mkdir(customDir(), { recursive: true })
    await writeFile(join(customDir(), file), bytes)
    return choose(part, `${CUSTOM}${file}`)
  })

  ipcMain.handle('parts:mesh', (_event, ldrawId: string) =>
    geometry.run<PartMesh>({ type: 'mesh', ldrawId })
  )

  return {
    reset: (): void => {
      images = null
    }
  }
}
