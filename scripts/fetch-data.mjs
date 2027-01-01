// Downloads what the app needs into resources/: the LDraw libraries, Rebrickable's
// tables and Bambu's filament colors. Skips files that already exist; pass --force
// to refresh them.
import { fileURLToPath } from 'node:url'
import { downloadData } from '../src/main/download.ts'

const folder = (name) => fileURLToPath(new URL(`../resources/${name}`, import.meta.url))
let current = ''

await downloadData({
  libraryDir: folder('library'),
  dataDir: folder('data'),
  onlyMissing: !process.argv.includes('--force'),
  onProgress: ({ file }) => {
    if (file === current) return
    current = file
    console.log(`Downloading ${file}`)
  }
})
