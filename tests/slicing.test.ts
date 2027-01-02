import { spawn } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { mkdir, readFile } from 'node:fs/promises'
import { strToU8, zipSync } from 'fflate'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { slice } from '../src/main/slicing'

vi.mock('node:child_process', () => ({ spawn: vi.fn() }))
vi.mock('node:fs/promises', () => ({ mkdir: vi.fn(), readFile: vi.fn() }))

let child: EventEmitter
const exe = '/Applications/BambuStudio.app/Contents/MacOS/BambuStudio'
const project = '/Users/test/Projects/My bricks.3mf'
const work = '/Users/test/Library/Application Support/BrickSlicer/slice'
let signal: AbortSignal

beforeEach(() => {
  vi.resetAllMocks()
  child = new EventEmitter()
  signal = new AbortController().signal
  vi.mocked(spawn).mockReturnValue(child as ReturnType<typeof spawn>)
  vi.mocked(mkdir).mockResolvedValue(undefined)
  vi.mocked(readFile).mockImplementation(async (path) => Buffer.from(
    String(path).endsWith('result.json')
      ? JSON.stringify({ return_code: 0 })
      : zipSync({ 'Metadata/slice_info.config': strToU8(
        '<plate><metadata key="prediction" value="90"/><filament used_g="2.5"/></plate>'
      ) })
  ))
})

/** The mocked process never runs Bambu Studio or performs a slice. */
async function finish(code: number | null, killedBy: string | null = null) {
  // Let slice await mkdir and attach the process listeners.
  await Promise.resolve()
  child.emit('close', code, killedBy)
}

describe('background slicing process', () => {
  it('passes Mac paths with spaces as distinct arguments and reads a completed result', async () => {
    const running = slice(exe, project, work, signal)
    await finish(0)
    await expect(running).resolves.toEqual([{ seconds: 90, grams: 2.5 }])
    expect(spawn).toHaveBeenCalledWith(exe,
      ['--slice', '0', '--outputdir', work, '--export-3mf', 'sliced.3mf', project],
      { cwd: work, stdio: 'ignore', signal }
    )
  })

  it('gives Bambu Studio’s own reason when a slice fails', async () => {
    vi.mocked(readFile).mockResolvedValue(
      Buffer.from('{"return_code":-50,"error_string":"One of the plate is empty."}')
    )
    const running = slice(exe, project, work, signal)
    const result = expect(running).rejects.toThrow("couldn't slice: One of the plate is empty.")
    await finish(4294967246)
    await result
  })

  it('reports the exit code when Bambu Studio leaves no result', async () => {
    vi.mocked(readFile).mockRejectedValue(new Error('ENOENT'))
    const running = slice(exe, project, work, signal)
    const result = expect(running).rejects.toThrow('exit 9')
    await finish(9)
    await result
  })

  it('does not trust a good-looking result from a process that was stopped', async () => {
    const running = slice(exe, project, work, signal)
    const result = expect(running).rejects.toThrow('signal SIGTERM')
    await finish(null, 'SIGTERM')
    await result
  })

  it('rejects a result archive without slice information', async () => {
    vi.mocked(readFile).mockResolvedValueOnce(Buffer.from('{"return_code":0}'))
      .mockResolvedValueOnce(Buffer.from(zipSync({ 'unrelated.txt': strToU8('none') })))
    const running = slice(exe, project, work, signal)
    const result = expect(running).rejects.toThrow("didn't return slice information")
    await finish(0)
    await result
  })
})
