// Shared by the app's "Update library" button and scripts/fetch-data.mjs, which
// runs this file directly with Node. Keep it to Node built-ins and erasable types.
import { createWriteStream, existsSync } from 'node:fs'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream } from 'node:stream/web'
import { gunzipSync } from 'node:zlib'
import type { DownloadProgress } from '../shared/types'

export interface Download {
  folder: 'library' | 'data'
  file: string
  url: string
  /** Rewrites the downloaded (and unzipped) bytes before they're saved */
  convert?: (body: Buffer) => Buffer | string
}

const REBRICKABLE = 'https://cdn.rebrickable.com/media/downloads/'

/** Keeps one picture per part from the much larger inventory table. */
function partImages(csv: Buffer): string {
  const images: Record<string, string> = {}
  for (const line of csv.toString('utf8').split('\n').slice(1)) {
    const fields = line.trim().split(',')
    const part = fields[1]
    const url = fields[fields.length - 1]
    if (url?.startsWith('https://') && !images[part]) images[part] = url
  }
  return JSON.stringify(images)
}

/** Just the plain PLA of the brands offered alongside Bambu's, to keep the file small. */
function otherBrands(body: Buffer): string {
  const brands = ['Overture', 'Sunlu', 'eSun']
  const all = JSON.parse(body.toString('utf8')) as { manufacturer: string; material: string }[]
  return JSON.stringify(
    all.filter((f) => brands.includes(f.manufacturer) && (f.material === 'PLA' || f.material === 'PLA+'))
  )
}

const SPOOLMAN_LICENSE = 'https://raw.githubusercontent.com/Donkie/SpoolmanDB/main/LICENSE'

const table = (file: string): Download => ({
  folder: 'data',
  file,
  url: `${REBRICKABLE}${file}.gz`,
  convert: (body) => body
})

export const DOWNLOADS: Download[] = [
  {
    folder: 'library',
    file: 'complete.zip',
    url: 'https://library.ldraw.org/library/updates/complete.zip'
  },
  {
    folder: 'library',
    file: 'ldrawunf.zip',
    url: 'https://library.ldraw.org/library/unofficial/ldrawunf.zip'
  },
  table('colors.csv'),
  table('parts.csv'),
  table('part_relationships.csv'),
  { folder: 'data', file: 'part-images.json', url: `${REBRICKABLE}inventory_parts.csv.gz`, convert: partImages },
  {
    folder: 'data',
    file: 'other-filaments.json',
    url: 'https://donkie.github.io/SpoolmanDB/filaments.json',
    convert: otherBrands
  },
  // SpoolmanDB is MIT licensed, so its notice travels with the colors
  { folder: 'data', file: 'other-filaments-license.txt', url: SPOOLMAN_LICENSE }
]

interface Options {
  libraryDir: string
  dataDir: string
  onlyMissing?: boolean
  signal?: AbortSignal
  onProgress?: (progress: DownloadProgress) => void
  /** Runs after everything has arrived and before any old file is replaced */
  beforeSwap?: () => Promise<void>
  downloads?: Download[]
}

/** Everything is downloaded before anything is replaced, so a cancelled update changes nothing. */
export async function downloadData(options: Options): Promise<void> {
  const { signal, onProgress } = options
  await mkdir(options.libraryDir, { recursive: true })
  await mkdir(options.dataDir, { recursive: true })

  const wanted = (options.downloads ?? DOWNLOADS)
    .map((download) => {
      const dir = download.folder === 'library' ? options.libraryDir : options.dataDir
      const target = join(dir, download.file)
      return { ...download, target, temp: `${target}.tmp` }
    })
    .filter((download) => !(options.onlyMissing && existsSync(download.target)))

  try {
    for (const [index, download] of wanted.entries()) {
      const response = await fetch(download.url, { signal })
      if (!response.ok || !response.body) {
        throw new Error(`Download failed (${response.status}) for ${download.url}`)
      }

      const total = Number(response.headers.get('content-length') ?? 0)
      let received = 0
      let reported = 0
      const report = (): void =>
        onProgress?.({ file: download.file, index, count: wanted.length, received, total })
      report()

      const counter = new Transform({
        transform(chunk: Buffer, _encoding, done) {
          received += chunk.length
          if (Date.now() - reported > 100) {
            reported = Date.now()
            report()
          }
          done(null, chunk)
        }
      })
      await pipeline(
        Readable.fromWeb(response.body as ReadableStream),
        counter,
        createWriteStream(download.temp),
        { signal }
      )

      if (download.convert) {
        let body = await readFile(download.temp)
        // fetch may already have unzipped it, depending on the server's headers
        if (body[0] === 0x1f && body[1] === 0x8b) body = gunzipSync(body)
        await writeFile(download.temp, download.convert(body))
      }
    }

    signal?.throwIfAborted()
    await options.beforeSwap?.()
    for (const download of wanted) await rename(download.temp, download.target)
  } finally {
    await Promise.all(wanted.map((download) => rm(download.temp, { force: true })))
  }
}
