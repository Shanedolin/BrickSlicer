import StreamZip from 'node-stream-zip'
import { join } from 'node:path'
import type { LdrawSource } from '../shared/ldraw/source'

function openZip(file: string): Promise<InstanceType<typeof StreamZip>> {
  return new Promise((resolve, reject) => {
    const zip = new StreamZip({ file, storeEntries: true })
    zip.on('ready', () => resolve(zip))
    zip.on('error', () =>
      reject(new Error('The part library is missing or damaged. Click "Update library" to download it again.'))
    )
  })
}

/** Reads parts straight out of the two bundled zips. Official files win over unofficial ones. */
export async function openLibrary(dir: string): Promise<LdrawSource> {
  const unofficial = await openZip(join(dir, 'ldrawunf.zip'))
  const official = await openZip(join(dir, 'complete.zip'))

  const files = new Map<string, { zip: InstanceType<typeof StreamZip>; name: string }>()
  for (const zip of [unofficial, official]) {
    for (const name of Object.keys(zip.entries())) {
      const key = name.toLowerCase().replace(/^ldraw\//, '')
      if (/^(parts|p)\/.+\.dat$/.test(key) || key === 'ldconfig.ldr') files.set(key, { zip, name })
    }
  }

  return {
    has: (key) => files.has(key),
    read: (key) => {
      const file = files.get(key)!
      return file.zip.entryDataSync(file.name).toString('utf8')
    },
    isUnofficial: (key) => files.get(key)?.zip === unofficial,
    keys: () => files.keys()
  }
}
