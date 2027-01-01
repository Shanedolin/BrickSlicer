import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { downloadData, type Download } from '../src/main/download'

describe('updating the library', () => {
  let server: Server
  let base = ''
  let dir = ''

  beforeAll(async () => {
    server = createServer((request, response) => {
      if (request.url === '/table.gz') return response.end(gzipSync('new table'))
      if (request.url === '/missing') return response.writeHead(404).end()
      // "/slow" sends a little and then never finishes
      response.writeHead(200, { 'content-length': '1000' })
      response.write('partial')
      if (request.url !== '/slow') response.end()
    })
    await new Promise<void>((resolve) => server.listen(0, resolve))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })
  afterAll(() => {
    server.closeAllConnections()
    server.close()
  })
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'brickslicer-'))
    await writeFile(join(dir, 'table.csv'), 'old table')
    return () => rm(dir, { recursive: true, force: true })
  })

  const table = (): Download => ({
    folder: 'data',
    file: 'table.csv',
    url: `${base}/table.gz`,
    convert: (body) => body
  })
  const other = (path: string): Download => ({ folder: 'library', file: 'big.zip', url: base + path })
  const update = (downloads: Download[], signal?: AbortSignal) =>
    downloadData({ libraryDir: dir, dataDir: dir, downloads, signal })

  it('unzips and replaces the old files', async () => {
    await update([table()])
    expect(await readFile(join(dir, 'table.csv'), 'utf8')).toBe('new table')
    expect(await readdir(dir)).toEqual(['table.csv'])
  })

  it('changes nothing when a later download fails', async () => {
    await expect(update([table(), other('/missing')])).rejects.toThrow(/404/)
    expect(await readFile(join(dir, 'table.csv'), 'utf8')).toBe('old table')
    expect(await readdir(dir)).toEqual(['table.csv'])
  })

  it('changes nothing when cancelled', async () => {
    const controller = new AbortController()
    const running = update([table(), other('/slow')], controller.signal)
    setTimeout(() => controller.abort(), 200)
    await expect(running).rejects.toThrow()
    expect(await readFile(join(dir, 'table.csv'), 'utf8')).toBe('old table')
    expect(await readdir(dir)).toEqual(['table.csv'])
  })
})
