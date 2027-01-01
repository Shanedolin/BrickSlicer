import { describe, expect, it } from 'vitest'
import { bedFrom } from '../src/main/bambu'
import {
  EDGE,
  filamentSlots,
  packPlates,
  plateOrigin,
  type Bed,
  type Piece,
  type Placement
} from '../src/shared/plates'
import { parseSliceInfo } from '../src/shared/sliceInfo'
import { bambuProject, combineFilaments } from '../src/shared/threemf'

const P1P: Bed = { width: 256, depth: 256, height: 250, keepOut: [{ x: 0, y: 0, width: 18, depth: 28 }] }

const piece = (id: string, width: number, depth: number, count = 1, height = 11): Piece => ({
  id,
  width,
  depth,
  height,
  count
})

const box = (p: Placement, pieces: Piece[]) => {
  const { width, depth } = pieces.find((q) => q.id === p.id)!
  const w = p.turned ? depth : width
  const d = p.turned ? width : depth
  return { left: p.x - w / 2, right: p.x + w / 2, front: p.y - d / 2, back: p.y + d / 2 }
}

describe('packing plates', () => {
  it('places every copy apart, on the bed and clear of the cutter corner', () => {
    const pieces = [piece('brick', 31.8, 15.8, 150), piece('plate', 95.8, 47.8, 9), piece('stud', 7.8, 7.8, 200)]
    const { plates, tooBig } = packPlates(pieces, P1P, 3)

    expect(tooBig).toEqual([])
    expect(plates.length).toBeGreaterThan(1)
    expect(plates.flat()).toHaveLength(359)

    for (const items of plates) {
      const boxes = items.map((item) => box(item, pieces))
      for (const [i, a] of boxes.entries()) {
        expect(a.left).toBeGreaterThanOrEqual(EDGE - 1e-6)
        expect(a.front).toBeGreaterThanOrEqual(EDGE - 1e-6)
        expect(a.right).toBeLessThanOrEqual(256 - EDGE + 1e-6)
        expect(a.back).toBeLessThanOrEqual(256 - EDGE + 1e-6)
        expect(a.left >= 18 + 3 - 1e-6 || a.front >= 28 + 3 - 1e-6).toBe(true)
        for (const b of boxes.slice(i + 1)) {
          const gap = Math.max(a.left - b.right, b.left - a.right, a.front - b.back, b.front - a.back)
          expect(gap).toBeGreaterThanOrEqual(3 - 1e-6)
        }
      }
    }
  })

  it('turns a piece that only fits sideways and reports ones that never fit', () => {
    const narrow: Bed = { width: 50, depth: 150, height: 40, keepOut: [] }
    const packed = packPlates(
      [piece('long', 100, 20), piece('huge', 200, 200), piece('tall', 10, 10, 1, 41)],
      narrow,
      3
    )
    expect(packed.tooBig.sort()).toEqual(['huge', 'tall'])
    expect(packed.plates).toHaveLength(1)
    expect(packed.plates[0][0]).toMatchObject({ id: 'long', turned: true })
  })

  it('centres a part-filled plate', () => {
    const [[only]] = packPlates([piece('one', 16, 16)], P1P, 3).plates
    expect([only.x, only.y]).toEqual([128, 128])
  })

  it('lays plates out the way Bambu Studio does', () => {
    expect(plateOrigin(1, 2, P1P)).toEqual([307.2, 0])
    expect(plateOrigin(2, 3, P1P)).toEqual([0, -307.2])
    expect(plateOrigin(4, 5, P1P)).toEqual([307.2, -307.2])
  })
})

describe('Bambu project', () => {
  // Two triangles sharing an edge
  const positions = [0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 1, 1, 2, 0, 1, 0]
  const files = bambuProject({
    version: '2.0',
    meshes: [{ name: 'Brick <2 x 2>', positions }],
    plates: [
      { name: 'Red 1', items: [{ mesh: 0, x: 10, y: 20, turned: false }] },
      { name: 'Red 2', items: [{ mesh: 0, x: 30, y: 40, turned: true }] }
    ],
    bed: P1P,
    settings: { printer_settings_id: 'x' }
  })

  it('shares corners between triangles', () => {
    expect(files['3D/3dmodel.model'].match(/<vertex /g)).toHaveLength(4)
  })

  it('puts each copy on its plate, in Bambu’s grid', () => {
    const model = files['3D/3dmodel.model']
    expect(model).toContain('<item objectid="1" transform="1 0 0 0 1 0 0 0 1 10 20 1"')
    expect(model).toContain('<item objectid="1" transform="0 1 0 -1 0 0 0 0 1 337.2 40 1"')

    const config = files['Metadata/model_settings.config']
    const instances = [...config.matchAll(/key="instance_id" value="(\d+)"/g)].map((m) => m[1])
    expect(instances).toEqual(['0', '1'])
    expect(config).toContain('Brick &#60;2 x 2&#62;')
  })
})

describe('one project for every color', () => {
  const spool = (name: string) => ({ brand: 'Bambu', type: 'PLA Basic', name, hex: '000000' })
  const colors = ['Red', 'Blue', 'Red', 'Green'].map((name, i) => ({ id: i + 10, filament: spool(name) }))

  it('shares a slot between colors that load the same filament', () => {
    const [only, ...rest] = filamentSlots(colors)
    expect(rest).toEqual([])
    expect(only.filaments.map((f) => f.name)).toEqual(['Red', 'Blue', 'Green'])
    expect(only.slots).toEqual({ 10: 1, 11: 2, 12: 1, 13: 3 })
  })

  it('starts another project only when the slots run out', () => {
    // The second Red still fits in the full first project
    expect(filamentSlots(colors, 2).map((project) => project.slots)).toEqual([
      { 10: 1, 11: 2, 12: 1 },
      { 13: 1 }
    ])
  })

  it('runs filament settings side by side', () => {
    const joined = combineFilaments([
      { temp: ['220', '230'], cost: ['20'], compatible_printers: ['P1P', 'X1'], id: 'A' },
      { temp: ['210', '215'], compatible_printers: ['P1P'], id: 'B' }
    ])
    expect(joined).toEqual({
      temp: ['220', '230', '210', '215'],
      cost: ['20', '20'],
      compatible_printers: ['P1P', 'X1'],
      id: 'A'
    })
  })

  it('gives each model its filament slot', () => {
    const triangle = [0, 0, 0, 1, 0, 0, 0, 1, 1]
    const config = bambuProject({
      version: '2.0',
      meshes: [
        { name: 'a', positions: triangle },
        { name: 'b', positions: triangle, extruder: 2 }
      ],
      plates: [],
      bed: P1P,
      settings: {}
    })['Metadata/model_settings.config']
    expect([...config.matchAll(/key="extruder" value="(\d+)"/g)].map((m) => m[1])).toEqual(['1', '2'])
  })
})

describe('slice results', () => {
  it('reads each plate’s time and filament', () => {
    const xml =
      '<config><header/><plate><metadata key="prediction" value="3600"/>' +
      '<filament id="1" used_m="1.0" used_g="2.50"/></plate>' +
      '<plate><metadata key="prediction" value="90"/><filament id="1" used_g="1.25"/></plate></config>'
    expect(parseSliceInfo(xml)).toEqual([
      { seconds: 3600, grams: 2.5 },
      { seconds: 90, grams: 1.25 }
    ])
  })
})

describe('printer beds', () => {
  it('keeps to what both nozzles can reach', () => {
    const bed = bedFrom({
      printable_area: ['0x0', '350x0', '350x320', '0x320'],
      printable_height: '325',
      extruder_printable_area: ['0x0,325x0,325x320,0x320', '25x0,350x0,350x320,25x320']
    })
    expect(bed).toMatchObject({ width: 350, keepOut: [], reach: { x: 25, width: 300 } })
  })
})
