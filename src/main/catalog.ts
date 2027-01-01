import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import Papa from 'papaparse'
import type { Relation } from '../shared/ldraw/resolve'
import type { Catalog } from '../shared/project'
import type { ColorInfo } from '../shared/types'

async function readTable(path: string): Promise<Record<string, string>[]> {
  let text: string
  try {
    text = await readFile(path, 'utf8')
  } catch {
    throw new Error('Part and color data is missing. Click "Update library" to download it.')
  }
  return Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: true }).data
}

export async function loadRelations(path: string): Promise<Relation[]> {
  return (await readTable(path)).map((row) => ({
    type: row.rel_type,
    child: row.child_part_num,
    parent: row.parent_part_num
  }))
}

export async function loadCatalog(dir: string): Promise<Catalog> {
  const [colorRows, partRows] = await Promise.all([
    readTable(join(dir, 'colors.csv')),
    readTable(join(dir, 'parts.csv'))
  ])

  const colors = new Map<number, ColorInfo>(
    colorRows.map((row) => [
      Number(row.id),
      { id: Number(row.id), name: row.name, rgb: row.rgb, isTrans: row.is_trans === 'True' }
    ])
  )
  const names = new Map(partRows.map((row) => [row.part_num, row.name]))

  return {
    color: (id) => colors.get(id),
    partName: (part) => names.get(part)
  }
}
