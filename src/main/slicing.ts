/** Has Bambu Studio slice a project in the background, to learn the print time and filament. */
import { spawn } from 'node:child_process'
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { parseSliceInfo, type PlateEstimate } from '../shared/sliceInfo'

const INFO = 'Metadata/slice_info.config'

export async function slice(
  exe: string,
  project: string,
  workDir: string,
  signal: AbortSignal
): Promise<PlateEstimate[]> {
  await mkdir(workDir, { recursive: true })
  // Null if Bambu Studio finished cleanly, otherwise how it ended
  const failed = await new Promise<string | null>((resolve, reject) => {
    const child = spawn(
      exe,
      ['--slice', '0', '--outputdir', workDir, '--export-3mf', 'sliced.3mf', project],
      { cwd: workDir, stdio: 'ignore', signal }
    )
    child.on('error', reject)
    child.on('close', (code, killedBy) =>
      resolve(code === 0 ? null : killedBy ? `signal ${killedBy}` : `exit ${code}`)
    )
  })
  const unexplained = (): Error =>
    new Error(`Bambu Studio couldn't slice the plates${failed ? ` (${failed})` : ''}.`)

  // Bambu Studio prints nothing; what happened is in the files it leaves behind
  const read = (name: string): Promise<Buffer> =>
    readFile(join(workDir, name)).catch(() => {
      throw unexplained()
    })
  const result = JSON.parse((await read('result.json')).toString('utf8')) as {
    return_code: number
    error_string: string
  }
  // A failed run also exits badly, so Bambu's own reason is looked for first
  if (result.return_code !== 0) throw new Error(`Bambu Studio couldn't slice: ${result.error_string}`)
  if (failed) throw unexplained()

  const files = unzipSync(await read('sliced.3mf'), { filter: (file) => file.name === INFO })
  if (!files[INFO]) throw new Error("Bambu Studio didn't return slice information.")
  return parseSliceInfo(strFromU8(files[INFO]))
}
