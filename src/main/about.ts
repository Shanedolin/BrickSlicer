/** What the About screen shows: the version and LDraw's own library agreement. */
import { app, ipcMain } from 'electron'
import StreamZip from 'node-stream-zip'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { About } from '../shared/types'
import { filamentDir, libraryDir } from './paths'

async function ldrawAgreement(): Promise<string> {
  const zip = new StreamZip.async({ file: join(libraryDir(), 'complete.zip') })
  try {
    return (await zip.entryData('ldraw/CAreadme.txt')).toString('utf8')
  } finally {
    await zip.close()
  }
}

export function registerAbout(): void {
  ipcMain.handle('app:about', async (): Promise<About> => ({
    version: app.getVersion(),
    ldrawAgreement: await ldrawAgreement().catch(() => ''),
    filamentLicense: await readFile(join(filamentDir(), 'other-filaments-license.txt'), 'utf8').catch(() => '')
  }))
}
