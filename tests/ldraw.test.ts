import { existsSync } from 'node:fs'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { loadCatalog, loadRelations } from '../src/main/catalog'
import { openLibrary } from '../src/main/library'
import { createMeshBuilder } from '../src/shared/ldraw/mesh'
import { createResolver } from '../src/shared/ldraw/resolve'
import { memorySource } from '../src/shared/ldraw/source'
import { parsePartsCsv } from '../src/shared/parseCsv'
import { buildProject } from '../src/shared/project'
import { ZONE } from '../src/shared/types'

const part = (title: string, ...lines: string[]): string => [`0 ${title}`, ...lines].join('\n')

describe('part matching', () => {
  const source = memorySource(
    {
      'parts/3003.dat': part('Brick  2 x  2'),
      'parts/3023.dat': part('~Moved to 3023b'),
      'parts/3023b.dat': part('Plate  1 x  2'),
      'parts/3005.dat': part('Brick  1 x  1'),
      'parts/3005pz.dat': part('Brick  1 x  1 with Pattern', '0 !KEYWORDS Rebrickable 3005pr0061'),
      'parts/900.dat': part('=Brick  1 x  1', '0 !KEYWORDS Rebrickable 3005'),
      'parts/3684c.dat': part('Slope 75', '0 !KEYWORDS Rebrickable 98560'),
      'parts/3684.dat': part('Slope 75 older'),
      'parts/7302.dat': part('Slope Curved'),
      'parts/555.dat': part('Other mold')
    },
    ['parts/7302.dat']
  )
  const resolver = createResolver(source, [
    { type: 'P', child: '3005pr0061', parent: '3005' },
    { type: 'M', child: '98560', parent: '3684' },
    { type: 'M', child: '444', parent: '555' }
  ])
  const match = (id: string) => resolver.resolve(id).match

  it('takes the exact part, including unofficial ones', () => {
    expect(match('3003')).toMatchObject({ ldrawId: '3003', kind: 'exact', unofficial: false })
    expect(match('7302')).toMatchObject({ kind: 'exact', unofficial: true })
  })

  it('follows "~Moved to" redirects', () => {
    expect(match('3023')).toMatchObject({ ldrawId: '3023b', kind: 'moved', name: 'Plate 1 x 2' })
  })

  it('uses the plain mold for a printed part', () => {
    expect(resolver.resolve('3005pr0061')).toMatchObject({
      match: { ldrawId: '3005', kind: 'printed' },
      needsCheck: false
    })
    expect(match('3003pr9999')).toMatchObject({ ldrawId: '3003', kind: 'printed' })
  })

  it('asks for a check when more than one part could fit', () => {
    const result = resolver.resolve('98560')
    expect(result.candidates.map((c) => [c.ldrawId, c.kind])).toEqual([
      ['3684c', 'listed'],
      ['3684', 'mold']
    ])
    expect(result.needsCheck).toBe(true)
    expect(resolver.resolve('444')).toMatchObject({ match: { kind: 'mold' }, needsCheck: true })
  })

  it('uses a saved choice, stops asking and keeps the options where they were', () => {
    const result = resolver.resolve('98560', '3684')
    expect(result).toMatchObject({ match: { ldrawId: '3684', kind: 'chosen' }, needsCheck: false })
    expect(result.candidates.map((c) => c.ldrawId)).toEqual(['3684c', '3684'])
  })

  it('accepts the user\u2019s own STL as the choice', () => {
    expect(resolver.resolve('424242', 'stl:424242-1.stl')).toMatchObject({
      match: { ldrawId: 'stl:424242-1.stl', kind: 'custom' },
      needsCheck: false
    })
  })

  it('reports a part that cannot be found', () => {
    expect(resolver.resolve('424242')).toMatchObject({ match: null, needsCheck: false })
  })
})

describe('mesh building', () => {
  // A 20 x 24 x 20 LDU box: one outer wall, one inner face, a stud and a tube
  const source = memorySource({
    'parts/1.dat': part(
      'Test',
      '4 16 -10 0 -10 -10 24 -10 -10 24 10 -10 0 10',
      '4 16 6 4 -6 6 24 -6 6 24 6 6 4 6',
      '1 16 0 0 0 1 0 0 0 1 0 0 0 1 stud.dat',
      '1 16 0 24 0 1 0 0 0 1 0 0 0 1 stud4.dat',
      '4 16 10 24 10 10 24 -10 -10 24 -10 -10 24 10'
    ),
    'p/stud.dat': part('Stud', '3 16 0 -4 0 6 -4 0 0 -4 6'),
    'p/stud4.dat': part('Tube', '3 16 0 -4 0 4 -4 0 0 -4 4')
  })
  const mesh = createMeshBuilder(source).build('1')

  it('sorts triangles into fit zones', () => {
    expect([...mesh.zones]).toEqual([
      ZONE.outer,
      ZONE.outer,
      ZONE.inner,
      ZONE.inner,
      ZONE.stud,
      ZONE.tube,
      ZONE.other,
      ZONE.other
    ])
  })

  it('converts to millimetres with Y up and without mirroring', () => {
    expect(mesh.size[0]).toBeCloseTo(8)
    expect(mesh.size[1]).toBeCloseTo(8)
    expect(mesh.size[2]).toBeCloseTo(11.2)
    // The stud sits at LDraw y = -4, above the part, so it must end up on top
    const stud = 4 * 9
    expect(mesh.positions[stud + 1]).toBeCloseTo(5.6)
    // LDraw +Z becomes -Z: a half turn around X, not a mirror image
    expect(mesh.positions[stud + 8]).toBeCloseTo(-2.4)
  })
})

const root = join(__dirname, '..')
const libraryDir = join(root, 'resources', 'library')
const dataDir = join(root, 'resources', 'data')
const haveData = existsSync(join(libraryDir, 'complete.zip')) && existsSync(join(dataDir, 'parts.csv'))

describe.skipIf(!haveData)('the Game Boy set against the real library', () => {
  let unresolved: string[] = []
  let checks: string[] = []
  let count = 0

  beforeAll(async () => {
    const csv = readFileSync(join(root, 'rebrickable_parts_72046-1-game-boy.csv'), 'utf8')
    const project = buildProject(parsePartsCsv(csv), await loadCatalog(dataDir), '', '')
    const source = await openLibrary(libraryDir)
    const relations = await loadRelations(join(dataDir, 'part_relationships.csv'))
    const resolver = createResolver(source, relations)
    const meshes = createMeshBuilder(source)

    const parts = [...new Set(project.lines.filter((l) => !l.notPrintable).map((l) => l.part))]
    count = parts.length
    for (const id of parts) {
      const result = resolver.resolve(id)
      if (!result.match || meshes.build(result.match.ldrawId).positions.length === 0) unresolved.push(id)
      if (result.needsCheck) checks.push(id)
    }
  }, 120_000)

  it('finds a model for every brick', () => {
    expect(count).toBe(127)
    expect(unresolved).toEqual([])
  })

  it('only asks to check the doubtful ones', () => {
    console.log('Check these:', checks.join(' '))
    expect(checks).toEqual(['98560'])
  })
})
