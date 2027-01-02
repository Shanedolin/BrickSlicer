import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { expect, it } from 'vitest'
import { loadCatalog, loadRelations } from '../src/main/catalog'
import { makeIDither3mf } from '../src/main/idither'
import { openLibrary } from '../src/main/library'
import { createPrinting, loadManifold } from '../src/main/printing'
import { DEFAULT_PROFILE } from '../src/shared/fit'
import { IDITHER_BEDS } from '../src/shared/iditherBeds'
import { designFor } from '../src/shared/ldraw/design'
import { createResolver } from '../src/shared/ldraw/resolve'
import { parsePartsCsv } from '../src/shared/parseCsv'
import { buildProject } from '../src/shared/project'
import type { PlateRequest } from '../src/shared/types'

const real = existsSync('resources/library/complete.zip') && existsSync('resources/data/parts.csv')
it.runIf(real)('makes the example plates with real fitted LDraw solids', async () => {
  const source = await openLibrary('resources/library')
  const resolver = createResolver(source, await loadRelations('resources/data/part_relationships.csv'))
  const catalog = await loadCatalog('resources/data')
  const printing = createPrinting(source, await loadManifold(), '')
  for (const title of ['Six colors', 'Arrow brick', 'Printed bricks']) {
    const path = join('examples', title + '.csv')
    const project = buildProject(parsePartsCsv(readFileSync(path, 'utf8')), catalog, path, title)
    const colors = project.colors.map(({ id, name, rgb }) => ({
      id, name, rgb,
      filament: { brand: 'Ignored', name: 'Same spool', type: 'PLA', hex: '000000' },
      items: project.lines.filter(line => line.colorId === id).map(line => {
        const resolution = resolver.resolve(line.part)
        const artworkId = designFor(line, resolution)
        if (line.printed) expect(artworkId, line.part).toBeTruthy()
        return { ldrawId: resolution.match!.ldrawId, label: line.part, quantity: line.quantity, artworkId }
      })
    }))
    const request: PlateRequest = { title, scale: 100, fit: DEFAULT_PROFILE, printer: 'u1', bedType: '', spacing: 3, colors }
    const made = await makeIDither3mf(request, IDITHER_BEDS.u1, {}, printing.oriented, () => {}, () => false, printing.paintFor(request))
    expect(made).toHaveLength(1)
    const bytes = made![0]
    const files = unzipSync(bytes)
    const settings = JSON.parse(strFromU8(files['Metadata/project_settings.config']))
    expect(settings.filament_colour.slice(0, colors.length)).toEqual(colors.map(c => '#' + c.rgb))
    const model = strFromU8(files['3D/3dmodel.model'])
    expect(model.match(/<item /g)).toHaveLength(colors.length)
    if (title === 'Six colors') {
      expect(settings.filament_colour).toHaveLength(6)
      expect(model).not.toContain('paint_color')
    } else {
      expect(settings.filament_colour.length).toBeGreaterThan(colors.length)
      expect(model).toContain('paint_color')
      // The decorated side of each example tile must be up, away from the bed.
      for (const obj of model.matchAll(/<object [^>]+>(.*?)<\/object>/gs)) {
        const z = [...obj[1].matchAll(/<vertex [^>]*z="([^"]+)"/g)].map(m => Number(m[1]))
        // Objects are centered before the build transform moves them onto the bed.
        const top = Math.max(...z)
        if (top - Math.min(...z) > 3.3) continue
        expect(top - Math.min(...z)).toBeCloseTo(3.2, 3)
        const painted = [...obj[1].matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)" paint_color=/g)]
        expect(painted.length).toBeGreaterThan(0)
        for (const face of painted) for (const i of face.slice(1)) expect(z[Number(i)]).toBeCloseTo(top, 3)
      }
    }
    const output = process.env.BRICKSLICER_EXAMPLES_DIR
    if (output) {
      mkdirSync(output, { recursive: true })
      writeFileSync(join(output, title + '.3mf'), bytes)
    }
  }
}, 60000)
