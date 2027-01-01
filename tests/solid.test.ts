import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import Module, { type ManifoldToplevel } from 'manifold-3d'
import { beforeAll, describe, expect, it } from 'vitest'
import { loadCatalog, loadRelations } from '../src/main/catalog'
import { openLibrary } from '../src/main/library'
import { exportReport, stlPath } from '../src/shared/export'
import {
  DEFAULT_PROFILE,
  DEFAULT_STATE,
  fitAtScale,
  NOMINAL_FIT,
  nudge,
  sizes,
  TEST_BRICKS,
  upgradeFit,
  type Fit,
  type FitState
} from '../src/shared/fit'
import { createResolver } from '../src/shared/ldraw/resolve'
import { createShellBuilder, placeTriangles } from '../src/shared/ldraw/shell'
import { memorySource } from '../src/shared/ldraw/source'
import { parsePartsCsv } from '../src/shared/parseCsv'
import { buildProject } from '../src/shared/project'
import { createSolidBuilder } from '../src/shared/solid/build'
import { autoRotation, onBed, rotate, turn, UPRIGHT } from '../src/shared/solid/orient'
import { testCard } from '../src/shared/solid/testBrick'
import { parseStl, writeStl } from '../src/shared/stl'
import type { ExportRequest } from '../src/shared/types'

let wasm: ManifoldToplevel
beforeAll(async () => {
  wasm = await Module()
  wasm.setup()
})

/** How much of space is inside a surface at a point: 1 inside, 0 outside, even with small gaps. */
function winding(soup: ArrayLike<number>, p: number[]): number {
  let total = 0
  for (let t = 0; t < soup.length; t += 9) {
    const [a, b, c] = [0, 3, 6].map((k) => [0, 1, 2].map((i) => soup[t + k + i] - p[i]))
    const [la, lb, lc] = [a, b, c].map((v) => Math.hypot(...v))
    const dot = (u: number[], v: number[]): number => u[0] * v[0] + u[1] * v[1] + u[2] * v[2]
    const triple =
      a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])
    total += 2 * Math.atan2(triple, la * lb * lc + dot(a, b) * lc + dot(b, c) * la + dot(c, a) * lb)
  }
  return total / (4 * Math.PI)
}

describe('making a solid', () => {
  // A 20 x 8 x 20 box with its bottom face missing and one side split, plus a stud
  const source = memorySource({
    'parts/1.dat': [
      '0 Test',
      '0 BFC CERTIFY CCW',
      '4 16 -10 0 -10 10 0 -10 10 0 10 -10 0 10',
      '4 16 -10 0 -10 -10 8 -10 0 8 -10 0 0 -10',
      '4 16 0 0 -10 0 8 -10 10 8 -10 10 0 -10',
      '4 16 10 0 -10 10 8 -10 10 8 10 10 0 10',
      '4 16 10 0 10 10 8 10 -10 8 10 -10 0 10',
      '4 16 -10 0 10 -10 8 10 -10 8 -10 -10 0 -10',
      '1 16 0 0 0 1 0 0 0 1 0 0 0 1 stud.dat'
    ].join('\n'),
    'p/stud.dat': '0 Stud'
  })

  const build = (fit?: Fit) => {
    const shells = createShellBuilder(source)
    return createSolidBuilder(wasm, shells.primitive).build(shells.part('1'), fit)
  }
  const stud = (radius: number): number => Math.PI * radius * radius * 4

  it('closes the holes, joins the stud on and rebuilds it round', () => {
    const solid = build({ grip: 0, wallGap: 0 })
    expect(solid.pieces).toBe(1)
    expect(solid.hasTopStuds).toBe(true)
    expect(solid.volume / (20 * 8 * 20 + stud(6))).toBeCloseTo(1, 2)
  })

  it('makes studs the fitted size and pulls the side walls in', () => {
    // 4 mm studs are 5 LDraw units in radius; a 0.2 mm gap takes half a unit off each side
    const solid = build({ grip: -0.8, wallGap: 0.2 })
    expect(solid.volume / (19 * 8 * 19 + stud(5))).toBeCloseTo(1, 3)
  })
})

describe('fit', () => {
  it('tests three looser and three tighter around an untouched control', () => {
    expect(TEST_BRICKS.map((brick) => brick.label)).toEqual(['L3', 'L2', 'L1', 'C', 'T1', 'T2', 'T3'])
    expect(TEST_BRICKS.map((brick) => sizes(brick.fit))).toEqual(
      [4.56, 4.64, 4.72, 4.8, 4.88, 4.96, 5.04].map((stud) => ({
        stud,
        tube: expect.closeTo(stud + 1.6)
      }))
    )
    expect(TEST_BRICKS[3].fit).toEqual(NOMINAL_FIT)
  })

  it('nudges one setting at a time', () => {
    expect(nudge(NOMINAL_FIT, 'tooTight')).toEqual({ grip: -0.04, wallGap: 0.1 })
    expect(nudge(NOMINAL_FIT, 'tooLoose')).toEqual({ grip: 0.04, wallGap: 0.1 })
    expect(nudge(NOMINAL_FIT, 'squeezes')).toEqual({ grip: 0, wallGap: 0.15 })
  })

  it('keeps the same clearance in millimetres at another print scale', () => {
    const fit = fitAtScale({ grip: -0.3, wallGap: 0.1 }, 200)
    // Scaled up afterwards, the printed stud is still 0.3 mm under twice LEGO's
    expect((4.8 + fit.grip) * 2).toBeCloseTo(4.8 * 2 - 0.3)
    expect(fit.wallGap * 2).toBeCloseTo(0.1)
  })

  it('starts stud-only settings over, keeping their names', () => {
    const old = {
      activeId: 'a',
      profiles: [
        { id: 'a', name: 'Mine', calibrated: true, studDiameter: 4.5, wallGap: 0.15, printed: null }
      ]
    } as unknown as FitState
    expect(upgradeFit(old).profiles).toEqual([
      { id: 'a', name: 'Mine', calibrated: false, grip: 0, wallGap: 0.15 }
    ])
    expect(upgradeFit(DEFAULT_STATE)).toEqual(DEFAULT_STATE)
  })
})

describe('print orientation', () => {
  // A square lid: flat on top, open underneath, like a tile
  const lid = (): Float32Array => {
    const { Manifold } = wasm
    const mesh = Manifold.cube([16, 16, 3.2], true)
      .subtract(Manifold.cube([12, 12, 3], true).translate([0, 0, -1]))
      .getMesh()
    return Float32Array.from([...mesh.triVerts].flatMap((v) => [...mesh.vertProperties.slice(v * 3, v * 3 + 3)]))
  }

  it('keeps studded parts upright and lays flat-topped ones face down', () => {
    expect(autoRotation(lid(), true)).toEqual(UPRIGHT)
    const flipped = onBed(rotate(lid(), autoRotation(lid(), false)))
    // Face down, the hollow opens upward, so there's no point of it at the very middle top
    expect(flipped.size[2]).toBeCloseTo(3.2)
    expect(autoRotation(lid(), false)).not.toEqual(UPRIGHT)
  })

  it('turns by quarters and rests on the bed', () => {
    const tipped = onBed(rotate(lid(), turn(UPRIGHT, 'x')))
    expect(tipped.size).toEqual([16, expect.closeTo(3.2), 16])
    expect(Math.min(...tipped.positions.filter((_, i) => i % 3 === 2))).toBe(0)
    let again = UPRIGHT
    for (let i = 0; i < 4; i++) again = turn(again, 'y')
    expect(again).toEqual(UPRIGHT)
  })
})

describe('3003 fit test', () => {
  it('lays two of each brick on the bed, marked without changing their size', () => {
    const { Manifold } = wasm
    const mesh = Manifold.cube([15.8, 15.8, 11.2], true).getMesh()
    const positions = [...mesh.triVerts].flatMap((v) => [...mesh.vertProperties.slice(v * 3, v * 3 + 3)])
    const card = onBed(testCard(wasm, TEST_BRICKS.map(({ label }) => ({ label, positions }))))

    expect(card.size[0]).toBeCloseTo(6 * 19 + 15.8)
    expect(card.size[1]).toBeCloseTo(21 + 15.8)
    expect(card.size[2]).toBeCloseTo(11.2)
  })
})

describe('export', () => {
  const item = {
    part: '3003',
    name: 'Brick 2 x 2 / "special": <x>',
    colorName: 'Black',
    quantity: 4,
    ldrawId: '3003',
    printed: false,
    unofficial: false,
    substitute: null
  }

  it('writes safe file names and a report that hides nothing', () => {
    expect(stlPath(item)).toBe('Black/3003 Brick 2 x 2 - -special-- -x- (qty 4).stl')
    const request: ExportRequest = {
      title: 'Set',
      scale: 100,
      fit: DEFAULT_PROFILE,
      items: [item, { ...item, part: '999', ldrawId: 'bad', quantity: 2 }],
      notPrintable: [{ part: '1', name: 'Sticker', quantity: 1, reason: 'A printed sheet' }]
    }
    const report = exportReport(request, new Map([['bad', 'it is broken']]))
    expect(report).toContain('NOT CALIBRATED')
    expect(report).toContain('4 pieces in 1 STL files')
    expect(report).toContain('2 x 999')
    expect(report).toContain('it is broken')
    expect(report).toContain('1 x 1 Sticker: A printed sheet')
  })

  it('writes STL that reads back the same', () => {
    const corners = [0, 0, 0, 1, 0, 0, 0, 1, 0]
    expect([...parseStl(writeStl(corners))]).toEqual(corners)
  })
})

const root = join(__dirname, '..')
const libraryDir = join(root, 'resources', 'library')
const dataDir = join(root, 'resources', 'data')
const haveData = existsSync(join(libraryDir, 'complete.zip')) && existsSync(join(dataDir, 'parts.csv'))

describe.skipIf(!haveData)('the Game Boy set as printable solids', () => {
  it('makes every model watertight, in one piece, and true to the original', async () => {
    const csv = readFileSync(join(root, 'rebrickable_parts_72046-1-game-boy.csv'), 'utf8')
    const project = buildProject(parsePartsCsv(csv), await loadCatalog(dataDir), '', '')
    const source = await openLibrary(libraryDir)
    const resolver = createResolver(source, await loadRelations(join(dataDir, 'part_relationships.csv')))
    const shells = createShellBuilder(source)
    const builder = createSolidBuilder(wasm, shells.primitive)
    const ids = new Set(
      project.lines.filter((l) => !l.notPrintable).map((l) => resolver.resolve(l.part).match!.ldrawId)
    )

    const problems: string[] = []
    // Every part must survive LEGO's sizes, and both a loose and a tight fit
    for (const fit of [NOMINAL_FIT, { grip: -0.4, wallGap: 0.15 }, { grip: 0.4, wallGap: 0 }]) {
      for (const id of ids) {
        try {
          const solid = builder.build(shells.part(id), fit)
          if (solid.pieces !== 1) problems.push(`${id} at ${fit.grip}: ${solid.pieces} pieces`)
        } catch (error) {
          problems.push(`${id} at ${fit.grip}: ${(error as Error).message}`)
        }
      }
    }
    expect(ids.size).toBe(116)
    expect(problems).toEqual([])
    const noGap = { grip: 0, wallGap: 0 }
    expect(builder.build(shells.part('3003'), noGap).volume * 0.4 ** 3).toBeCloseTo(1374.9, 0)

    /** The widest point around an upright axis, in millimetres across, within a height range */
    const across = (id: string, grip: number, x: number, z: number, reach: number, low: number, high: number) => {
      const { positions } = builder.build(shells.part(id), { grip, wallGap: 0.1 })
      let radius = 0
      for (let k = 0; k < positions.length; k += 3) {
        const away = Math.hypot(positions[k] - x, positions[k + 2] - z)
        if (away < reach && positions[k + 1] > low && positions[k + 1] < high) {
          radius = Math.max(radius, away)
        }
      }
      return radius * 2 * 0.4
    }
    // The fit moves the studs and what grips them: the 2x2 brick's tube and the 1x2 plate's pin.
    // LDraw has Y pointing down, with the part's top face at 0.
    for (const grip of [-0.24, 0, 0.24]) {
      expect(across('3003', grip, 10, 10, 9, -5, -3)).toBeCloseTo(4.8 + grip, 2)
      expect(across('3003', grip, 0, 0, 9, 12, 25)).toBeCloseTo(6.4 + grip, 2)
      expect(across('3023', grip, 0, 0, 5, 6, 9)).toBeCloseTo(3.2 + grip, 2)
    }

    // The open stud on a round brick is part of its wall, and must still take the fitted size
    const fit = { grip: -0.3, wallGap: 0.1 }
    const round = builder.build(shells.part('3062b'), fit)
    let studRadius = 0
    for (let k = 0; k < round.positions.length; k += 3) {
      if (round.positions[k + 1] < -3.9) {
        studRadius = Math.max(studRadius, Math.hypot(round.positions[k], round.positions[k + 2]))
      }
    }
    expect(studRadius * 0.4 * 2).toBeCloseTo(4.5, 2)

    // A tire balanced on its edge would topple mid-print, so it has to lie on its side
    const layDown = (id: string): number => {
      const solid = builder.build(shells.part(id))
      const millimetres = new Float32Array(solid.positions.length)
      for (let k = 0; k < millimetres.length; k += 3) {
        const [x, y, z] = solid.positions.slice(k, k + 3)
        millimetres.set([x * 0.4, z * 0.4, -y * 0.4], k)
      }
      const axes = solid.axes.map(([x, y, z]) => [x, z, -y])
      return onBed(rotate(millimetres, autoRotation(millimetres, solid.hasTopStuds, axes))).size[2]
    }
    // Neither a tire nor a round belt may stand on its rim
    expect(layDown('59895')).toBeCloseTo(4.4, 1)
    expect(layDown('85543')).toBeCloseTo(1.7, 1)
    // A small slope stays flat so its grip surfaces aren't printed on their side
    expect(layDown('5404')).toBeLessThan(8)

    // Round parts whose undersides were once sealed shut: compare inside/outside at many points
    for (const id of ['3062b', '98138', '32828', '15397']) {
      const shell = shells.part(id)
      const original = [...shell.triangles]
      for (const stud of shell.studs) {
        placeTriangles(original, shells.primitive(stud.name).triangles, stud.matrix, stud.reverse)
      }
      const solid = builder.build(shell, noGap)
      let seed = 1
      const random = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647
      const span = [0, 1, 2].map((axis) => {
        const values = original.filter((_, i) => i % 3 === axis)
        return [Math.min(...values), Math.max(...values)]
      })
      let differ = 0
      for (let s = 0; s < 300; s++) {
        const p = span.map(([low, high]) => low + random() * (high - low))
        if (Math.abs(winding(original, p)) > 0.5 !== winding(solid.positions, p) > 0.5) differ++
      }
      expect(differ / 300, id).toBeLessThan(0.02)
    }
  }, 300_000)
})
