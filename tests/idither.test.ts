import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it, vi } from 'vitest'
import { makeIDither3mf } from '../src/main/idither'
import type { Oriented } from '../src/main/plating'
import { fitAtScale } from '../src/shared/fit'
import { packPlates, type Bed } from '../src/shared/plates'
import { onBed, rotate, turn, UPRIGHT } from '../src/shared/solid/orient'
import { bambuProject } from '../src/shared/threemf'
import type { PlateColor, PlateRequest, PrintModel } from '../src/shared/types'

const bed: Bed = { width: 120, depth: 100, height: 100, keepOut: [] }
const spool = { brand: 'Mapped spool', name: 'Black', type: 'PETG', hex: '000000' }
const color = (id = 4, rgb = 'C91A09', quantity = 1, ldrawId = 'brick'): PlateColor => ({
  id, name: `Color ${id}`, rgb, filament: spool,
  items: [{ ldrawId, label: ldrawId, quantity }]
})
const request = (colors = [color()]): PlateRequest => ({
  title: 'Small <set>', scale: 100, fit: { grip: 0, wallGap: 0 },
  printer: 'A printer name should not become a profile', bedType: 'Textured PEI Plate', spacing: 3, colors
})

/** Twelve outward triangles, with widths deliberately different on each axis. */
function box(width = 12, depth = 8, height = 6): Float32Array {
  const vertices = [
    [-width / 2, -depth / 2, 0], [width / 2, -depth / 2, 0],
    [width / 2, depth / 2, 0], [-width / 2, depth / 2, 0],
    [-width / 2, -depth / 2, height], [width / 2, -depth / 2, height],
    [width / 2, depth / 2, height], [-width / 2, depth / 2, height]
  ]
  const faces = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4],
    [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]]
  return Float32Array.from(faces.flatMap((face) => face.flatMap((v) => vertices[v])))
}

const build = vi.fn<Oriented>(async (_id, fit, chosen, scale) =>
  onBed(rotate(box(12 + fit.wallGap * 2, 8, 6 + fit.grip), chosen ?? UPRIGHT, scale / 100)))

async function exported(req = request(), target = bed, oriented: Oriented = build) {
  const made = await makeIDither3mf(req, target, {}, oriented, () => {}, () => false)
  expect(made).toHaveLength(1)
  return Object.fromEntries(Object.entries(unzipSync(made![0])).map(([name, content]) => [name, strFromU8(content)]))
}

/** Decode triangle corners and apply the actual archive's build transforms. */
function objects(model: string): number[][][] {
  const result = new Map<string, number[][]>()
  for (const match of model.matchAll(/<object id="(\d+)" type="model">(.*?)<\/object>/gs)) {
    const vertices = [...match[2].matchAll(/<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"\/>/g)]
      .map((m) => m.slice(1).map(Number))
    const corners = [...match[2].matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)"\/>/g)]
      .flatMap((m) => m.slice(1).map((i) => vertices[Number(i)]))
    result.set(match[1], corners)
  }
  return [...model.matchAll(/<item objectid="(\d+)" transform="([^"]+)"/g)].map((match) => {
    const m = match[2].split(' ').map(Number)
    return result.get(match[1])!.map(([x, y, z]) => [
      x * m[0] + y * m[3] + z * m[6] + m[9],
      x * m[1] + y * m[4] + z * m[7] + m[10],
      x * m[2] + y * m[5] + z * m[8] + m[11]
    ])
  })
}

const sorted = (points: number[][]): string[] => points.map((p) => p.map((v) => v.toFixed(4)).join(',')).sort()

describe('iDither source 3MF', () => {
  it('rejects more base objects than iDither can import', async () => {
    await expect(exported(request(Array.from({ length: 257 }, (_, id) => color(id))))).rejects.toThrow(/256 base color/)
  })

  it('never silently discards requested artwork when the reader is missing', async () => {
    const a = color()
    a.items[0].artworkId = 'printed-brick'
    await expect(exported(request([a]))).rejects.toThrow(/printed design reader/)
  })

  it('packs all colors together with exact fit, rotation, scale and quantities', async () => {
    const req = request([color(4, 'C91A09', 2), color(1, '0055BF', 1, 'other')])
    req.scale = 175
    req.fit = { grip: 0.2, wallGap: 0.3 }
    req.spacing = 7
    const chosen = turn(UPRIGHT, 'x')
    const oriented = vi.fn<Oriented>(build)
    const progress = vi.fn()
    const bytes = (await makeIDither3mf(req, bed, { brick: chosen }, oriented, progress, () => false))![0]
    const files = Object.fromEntries(Object.entries(unzipSync(bytes)).map(([name, data]) => [name, strFromU8(data)]))
    expect(oriented).toHaveBeenCalledTimes(2)
    const fit = fitAtScale(req.fit, req.scale)
    expect(oriented).toHaveBeenCalledWith('brick', fit, chosen, 175)
    expect(oriented).toHaveBeenCalledWith('other', fit, null, 175)
    const sources = [await build('brick', fit, chosen, 175), await build('other', fit, null, 175)]
    const packed = packPlates(sources.map((source, c) => ({
      id: `${c}:0`, width: source.size[0], depth: source.size[1], height: source.size[2], count: c === 0 ? 2 : 1
    })), bed, 7)
    const actual = objects(files['3D/3dmodel.model'])
    expect(actual).toHaveLength(2)
    for (let c = 0; c < 2; c++) {
      const expected: number[][] = []
      for (const p of packed.plates[0].filter((p) => p.id === `${c}:0`)) {
        const source = sources[c].positions
        for (let k = 0; k < source.length; k += 3) expected.push([
          p.x + (p.turned ? -source[k + 1] : source[k]),
          p.y + (p.turned ? source[k] : source[k + 1]), source[k + 2]
        ])
      }
      expect(sorted(actual[c])).toEqual(sorted(expected))
    }
    expect(files['Metadata/model_settings.config'].match(/<plate>/g)).toHaveLength(1)
    expect(files['3D/3dmodel.model'].match(/<object /g)).toHaveLength(2)
    const last = progress.mock.calls.at(-1)![0]
    expect(last.done).toBe(last.total)
  })

  it('bakes a packer quarter-turn into the mesh without altering the original chosen orientation', async () => {
    const narrow: Bed = { width: 30, depth: 120, height: 50, keepOut: [] }
    const oriented = vi.fn<Oriented>(async () => ({ positions: box(80, 10, 4), size: [80, 10, 4] }))
    const files = await exported(request(), narrow, oriented)
    const points = objects(files['3D/3dmodel.model'])[0]
    const extent = (axis: number) => Math.max(...points.map((p) => p[axis])) - Math.min(...points.map((p) => p[axis]))
    expect(extent(0)).toBe(10)
    expect(extent(1)).toBe(80)
    expect(Math.min(...points.map((p) => p[0]))).toBeGreaterThanOrEqual(5)
    expect(Math.min(...points.map((p) => p[2]))).toBe(0)
  })

  it('keeps equal RGB colors and identical mapped spools as separate unmixed original slots', async () => {
    const files = await exported(request([color(4, 'abcdef', 2), color(5, 'abcdef')]))
    const settings = JSON.parse(files['Metadata/project_settings.config'])
    expect(settings.filament_colour).toEqual(['#ABCDEF', '#ABCDEF'])
    expect(settings.filament_type).toEqual(['PLA', 'PLA'])
    expect(settings.filament_diameter).toEqual(['1.75', '1.75'])
    expect(settings.filament_self_index).toEqual(['1', '2'])
    expect(settings.printer_settings_id).toBeUndefined()
    expect(files['Metadata/model_settings.config']).toContain('Color 4 (LEGO 4)')
    expect([...files['Metadata/model_settings.config'].matchAll(/key="extruder" value="(\d+)"/g)].map((m) => m[1])).toEqual(['1', '2'])
    expect(objects(files['3D/3dmodel.model']).map((points) => points.length / 3)).toEqual([24, 12])
    expect(JSON.stringify(settings)).not.toContain('Mapped spool')
  })

  it('combines repeated item rows within their color and reuses geometry across original colors', async () => {
    const a = color()
    a.items.push({ ...a.items[0], quantity: 2 })
    const oriented = vi.fn<Oriented>(build)
    const files = await exported(request([a, color(5)]), bed, oriented)
    expect(oriented).toHaveBeenCalledTimes(1)
    expect(objects(files['3D/3dmodel.model']).map((points) => points.length / 3)).toEqual([36, 12])
  })

  it('records accurate attribution and original part provenance', async () => {
    const files = await exported()
    const model = files['3D/3dmodel.model']
    expect(model).toContain('<metadata name="Application">BrickSlicer</metadata>')
    expect(model).not.toContain('BambuStudio-')
    expect(model).toContain('LDraw parts library contributors')
    expect(model).toContain('CC BY 4.0')
    const provenance = JSON.parse(files['Metadata/brickslicer_source.json'])
    expect(provenance.purpose).toContain('not a slicer profile')
    expect(provenance.colors[0]).toMatchObject({ legoColorId: 4, extruder: 1, rgb: 'C91A09' })
    expect(provenance.colors[0].items[0]).toMatchObject({ ldrawId: 'brick', quantity: 1 })
    expect(provenance.attribution).toContain('https://creativecommons.org/licenses/by/4.0/')
  })

  it('preserves printed triangle selectors across copies and keeps base slots separate', async () => {
    const a = color(4, 'abcdef', 2)
    a.items[0].artworkId = 'printed-brick'
    a.items.push({ ...a.items[0], quantity: 1 })
    const req = request([a, color(5, 'abcdef')])
    const paint = vi.fn(async (_item, slotFor: (rgb: string, name: string) => number) => {
      expect(slotFor('ABCDEF', 'Existing base')).toBe(1)
      expect(slotFor('123456', 'Ink')).toBe(3)
      expect(slotFor('123456', 'Same ink again')).toBe(3)
      return ['1', '3', ...Array<string>(10).fill('')]
    })
    const bytes = (await makeIDither3mf(req, bed, { brick: turn(UPRIGHT, 'x') }, build, () => {}, () => false, paint))![0]
    const files = unzipSync(bytes)
    const settings = JSON.parse(strFromU8(files['Metadata/project_settings.config']))
    expect(settings.filament_colour).toEqual(['#ABCDEF', '#ABCDEF', '#123456'])
    expect(settings.filament_type).toEqual(['PLA', 'PLA', 'PLA'])
    expect(paint).toHaveBeenCalledTimes(1)
    const model = strFromU8(files['3D/3dmodel.model'])
    const selectors = [...model.matchAll(/<triangle [^>]*?\/>/g)].map((m) => m[0].match(/paint_color="([^"]+)"/)?.[1] ?? '')
    expect(selectors).toEqual([
      ...Array.from({ length: 3 }, () => ['1', '3', ...Array<string>(10).fill('')]).flat(),
      ...Array<string>(12).fill('')
    ])
    expect(model.match(/<object /g)).toHaveLength(2)
  })

  it('leaves a part plain, and says which, when its design cannot be drawn', async () => {
    const a = color()
    a.items[0].artworkId = 'metallic-print'
    const plain = vi.fn()
    const unsupported = async (): Promise<never> => { throw new Error('unsupported non-solid color') }
    const made = await makeIDither3mf(request([a]), bed, {}, build, () => {}, () => false, unsupported, plain)
    expect(made).toHaveLength(1)
    expect(strFromU8(unzipSync(made![0])['3D/3dmodel.model'])).not.toContain('paint_color')
    expect(plain).toHaveBeenCalledWith('brick')
  })

  it('does not request artwork for ordinary parts', async () => {
    const paint = vi.fn(async () => null)
    expect(await makeIDither3mf(request(), bed, {}, build, () => {}, () => false, paint)).toHaveLength(1)
    expect(paint).not.toHaveBeenCalled()
  })

  it('keeps printed tiles upright by default and respects an explicit orientation', async () => {
    const tile = color()
    tile.items[0].artworkId = 'tile-pattern'
    const req = request([tile])
    const orient = vi.fn<Oriented>(build)
    const ink = async () => ['8', ...Array<string>(11).fill('')]
    await makeIDither3mf(req, bed, {}, orient, () => {}, () => false, ink)
    expect(orient.mock.calls[0][2]).toEqual(UPRIGHT)
    const chosen = turn(UPRIGHT, 'x')
    await makeIDither3mf(req, bed, { brick: chosen }, orient, () => {}, () => false, ink)
    expect(orient.mock.calls[1][2]).toEqual(chosen)
  })

  it.each([null, ['1']])('rejects unavailable or mismatched printed designs', async (selectors) => {
    const a = color()
    a.items[0].artworkId = 'printed-brick'
    await expect(makeIDither3mf(request([a]), bed, {}, build, () => {}, () => false, async () => selectors))
      .rejects.toThrow(/printed design.*uncheck "Include printed designs"/)
  })

  it('preserves the normal Bambu application metadata default and escapes custom attribution', () => {
    const project = { version: '2.0', meshes: [], plates: [], bed, settings: {} }
    expect(bambuProject(project)['3D/3dmodel.model']).toContain('BambuStudio-2.0')
    expect(bambuProject({ ...project, application: '<Brick & test>' })['3D/3dmodel.model']).toContain('&#60;Brick &#38; test&#62;')
  })

  it('makes a file for each plate, listing only the colors on it', async () => {
    const oriented: Oriented = async () => ({ positions: box(70, 70, 5), size: [70, 70, 5] })
    const progress = vi.fn()
    const req = request([color(4, 'C91A09'), color(1, '0055BF')])
    const made = await makeIDither3mf(req, bed, {}, oriented, progress, () => false)
    expect(made).toHaveLength(2)
    const read = made!.map((bytes) => unzipSync(bytes))
    const colors = read.map((files) => JSON.parse(strFromU8(files['Metadata/project_settings.config'])).filament_colour)
    expect(colors.map((list) => list.length)).toEqual([1, 1])
    expect(colors.flat().sort()).toEqual(['#0055BF', '#C91A09'])
    for (const files of read) {
      expect(strFromU8(files['Metadata/model_settings.config'])).toContain('key="extruder" value="1"')
      expect(strFromU8(files['3D/3dmodel.model']).match(/<object /g)).toHaveLength(1)
    }
    const last = progress.mock.calls.at(-1)![0]
    expect(last.done).toBe(last.total)
  })

  it('reports oversized and failed parts together, without returning a partial file', async () => {
    const req = request([color(), color(5, 'ffffff', 2, 'huge'), color(6, '123456', 1, 'broken')])
    const oriented: Oriented = async (id) => {
      if (id === 'broken') throw new Error('cannot make a solid')
      return id === 'huge' ? { positions: box(500, 8, 6), size: [500, 8, 6] } : build(id, req.fit, null, 100)
    }
    await expect(exported(req, bed, oriented)).rejects.toThrow(/oversized: 2 × huge.*failed: broken: cannot make a solid.*no parts were exported/)
  })

  it.each([
    ['no colors', () => request([])],
    ['empty color', () => ({ ...request(), colors: [{ ...color(), items: [] }] })],
    ['zero quantity', () => request([color(4, 'ffffff', 0)])],
    ['fractional quantity', () => request([color(4, 'ffffff', 1.2)])],
    ['huge quantity', () => request([color(4, 'ffffff', Number.MAX_SAFE_INTEGER)])],
    ['invalid RGB', () => request([color(4, '#ffffff')])],
    ['duplicate original color', () => request([color(), color()])],
    ['invalid scale', () => ({ ...request(), scale: NaN })],
    ['negative spacing', () => ({ ...request(), spacing: -1 })]
  ])('rejects %s before building geometry', async (_name, input) => {
    const oriented = vi.fn<Oriented>(build)
    await expect(exported(input(), bed, oriented)).rejects.toThrow('Cannot export')
    expect(oriented).not.toHaveBeenCalled()
  })

  it('rejects invalid beds and rotations', async () => {
    await expect(exported(request(), { ...bed, height: NaN })).rejects.toThrow('valid build bed')
    await expect(makeIDither3mf(request(), bed, { brick: [1, NaN] }, build, () => {}, () => false)).rejects.toThrow('saved rotation')
  })

  it('rejects expanded geometry beyond the memory budget before allocating copies', async () => {
    const positions = new Float32Array(90_000)
    positions.set(box(1, 1, 1))
    const oriented: Oriented = async () => ({ positions, size: [1, 1, 1] })
    await expect(exported(request([color(4, 'ffffff', 400)]), bed, oriented))
      .rejects.toThrow(/expanded plate exceeds.*memory budget; reduce quantities/)
  })

  it.each([
    { positions: new Float32Array(), size: [1, 1, 1] },
    { positions: new Float32Array([NaN, 0, 0, 1, 0, 0, 1, 1, 1]), size: [1, 1, 1] },
    { positions: box(), size: [0, 1, 1] }
  ])('rejects empty or invalid mesh data', async (model) => {
    await expect(exported(request(), bed, async () => model as PrintModel)).rejects.toThrow(/failed: brick/)
  })

  it('honors cancellation before doing work', async () => {
    const oriented = vi.fn<Oriented>(build)
    expect(await makeIDither3mf(request(), bed, {}, oriented, () => {}, () => true)).toBeNull()
    expect(oriented).not.toHaveBeenCalled()
  })

  it('honors cancellation while awaiting a model', async () => {
    let cancel = false
    const oriented: Oriented = async (...args) => { cancel = true; return build(...args) }
    expect(await makeIDither3mf(request(), bed, {}, oriented, () => {}, () => cancel)).toBeNull()
  })

  it('yields to worker cancellation after geometry preparation', async () => {
    let cancel = false
    const progress = ({ done }: { done: number }) => { if (done === 1) setImmediate(() => { cancel = true }) }
    expect(await makeIDither3mf(request(), bed, {}, build, progress, () => cancel)).toBeNull()
  })

  it('yields to worker cancellation before copying printed mesh coordinates', async () => {
    const a = color()
    a.items[0].artworkId = 'printed-brick'
    let cancel = false
    const paint = async () => { setImmediate(() => { cancel = true }); return Array<string>(12).fill('') }
    expect(await makeIDither3mf(request([a]), bed, {}, build, () => {}, () => cancel, paint)).toBeNull()
  })
})
