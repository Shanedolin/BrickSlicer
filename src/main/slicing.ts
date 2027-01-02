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
  await new Promise<void>((resolve, reject) => {
    const child = spawn(
      exe,
      ['--slice', '0', '--outputdir', workDir, '--export-3mf', 'sliced.3mf', project],
      { cwd: workDir, stdio: 'ignore', signal }
    )
    child.on('error', reject)
    child.on('close', (code, killedBy) => {
      if (code === 0) resolve()
      else reject(new Error(`Bambu Studio couldn't slice the plates (${killedBy ? `signal ${killedBy}` : `exit ${code}`}).`))
    })
  })

  // Bambu Studio prints nothing; what happened is in the files it leaves behind
  const read = (name: string): Promise<Buffer> =>
    readFile(join(workDir, name)).catch(() => {
      throw new Error("Bambu Studio couldn't slice the plates.")
    })
  const result = JSON.parse((await read('result.json')).toString('utf8')) as {
    return_code: number
    error_string: string
  }
  if (result.return_code !== 0) throw new Error(`Bambu Studio couldn't slice: ${result.error_string}`)

  const files = unzipSync(await read('sliced.3mf'), { filter: (file) => file.name === INFO })
  if (!files[INFO]) throw new Error("Bambu Studio didn't return slice information.")
  return parseSliceInfo(strFromU8(files[INFO]))
}
