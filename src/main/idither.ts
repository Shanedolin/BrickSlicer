/** One complete, unmixed, color-separated source plate for iDither DWD. */
import { setImmediate as nextTurn } from 'node:timers/promises'
import { strToU8, zipSync } from 'fflate'
import { fitAtScale } from '../shared/fit'
import { UPRIGHT } from '../shared/solid/orient'
import { packPlates, type Bed, type Piece } from '../shared/plates'
import { bambuProject, type ProjectMesh } from '../shared/threemf'
import type { PlateColor, PlateRequest, PrintModel, Progress } from '../shared/types'
import type { Rotations } from './geometryMessages'
import type { Oriented } from './plating'

// The writer also needs XML, a vertex index, UTF-8 and ZIP buffers. Bound the
// expanded geometry before allocating it, rather than risking a worker OOM.
const MAX_COORDINATES = 128 * 1024 * 1024 / Float32Array.BYTES_PER_ELEMENT
const MAX_PLACEMENTS = 10_000
const positive = (n: number): boolean => Number.isFinite(n) && n > 0
const escape = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const reason = (e: unknown): string => e instanceof Error ? e.message : String(e)

export async function makeIDither3mf(
  request: PlateRequest,
  bed: Bed,
  rotations: Rotations,
  oriented: Oriented,
  onProgress: (progress: Progress) => void,
  cancelled: () => boolean,
  paint?: (item: PlateColor['items'][number], slotFor: (rgb: string, name: string) => number) => Promise<readonly string[] | null>
): Promise<Uint8Array | null> {
  if (cancelled()) return null
  const invalid: (why: string) => never = (why) => { throw new Error(`Cannot export the iDither source plate: ${why}.`) }
  if (!request || !Array.isArray(request.colors) || !request.colors.length) invalid('select at least one color with parts')
  if (request.colors.length > 256) invalid('iDither accepts up to 256 base color objects per source plate')
  if (!positive(request.scale) || !Number.isFinite(request.spacing) || request.spacing < 0 ||
      !request.fit || !Number.isFinite(request.fit.grip) || !Number.isFinite(request.fit.wallGap)) {
    invalid('scale must be positive, spacing nonnegative, and fit values finite')
  }
  const areaValid = (a: Bed['keepOut'][number]): boolean => !!a &&
    Number.isFinite(a.x) && Number.isFinite(a.y) && positive(a.width) && positive(a.depth)
  if (!bed || ![bed.width, bed.depth, bed.height].every(positive) ||
      !Array.isArray(bed.keepOut) || !bed.keepOut.every(areaValid) || (bed.reach && !areaValid(bed.reach))) {
    invalid('choose a valid build bed and printable area')
  }

  const entries: (PlateColor['items'][number] & { id: string; color: number })[] = []
  const colorIds = new Set<number>()
  let count = 0
  for (const [c, color] of request.colors.entries()) {
    if (!Number.isSafeInteger(color.id) || colorIds.has(color.id)) invalid('every selected LEGO color must have a unique integer ID')
    colorIds.add(color.id)
    if (!/^[\da-f]{6}$/i.test(color.rgb)) invalid(`LEGO color ${color.id} needs its original six-digit RGB value`)
    if (!Array.isArray(color.items) || !color.items.length) invalid(`LEGO color ${color.id} has no selected parts`)
    for (const [i, item] of color.items.entries()) {
      if (typeof item.ldrawId !== 'string' || !item.ldrawId.trim() ||
          !Number.isSafeInteger(item.quantity) || item.quantity <= 0) {
        invalid(`color ${color.id}, part ${i + 1} needs a model and a positive whole quantity`)
      }
      count += item.quantity
      if (count > MAX_PLACEMENTS) invalid(`the request exceeds the ${MAX_PLACEMENTS.toLocaleString('en-US')}-piece packing safety limit; reduce quantities or export smaller selections`)
      entries.push({ id: `${c}:${i}`, color: c, ...item })
    }
  }
  if (!paint && entries.some(item => item.artworkId)) invalid('the printed design reader is unavailable')
  const ids = [...new Set(entries.map((item) => item.ldrawId))]
  // Normal auto-orientation rests smooth tiles on their printed face. Keep
  // decorated molds upright for DWD unless the user has chosen a rotation.
  const decorated = new Set(entries.filter(item => item.artworkId).map(item => item.ldrawId))
  const orientation = (id: string) => rotations[id] ?? (decorated.has(id) ? UPRIGHT : null)
  for (const id of ids) {
    const rotation = rotations[id]
    if (rotation && (rotation.length !== 9 || !rotation.every(Number.isFinite))) invalid(`the saved rotation for ${id} is invalid; reset its orientation`)
  }
  const fit = fitAtScale(request.fit, request.scale)
  if (![fit.grip, fit.wallGap].every(Number.isFinite)) invalid('the scale produces an invalid fit; increase the scale')
  const models = new Map<string, PrintModel>()
  const failed: string[] = []
  let sourceCoordinates = 0
  let done = 0
  const total = ids.length + request.colors.length + 1
  onProgress({ done, total })
  for (const id of ids) {
    await nextTurn()
    if (cancelled()) return null
    try {
      const model = await oriented(id, fit, orientation(id), request.scale)
      if (cancelled()) return null
      if (!model.positions.length || model.positions.length % 9 || model.positions.length > MAX_COORDINATES ||
          !model.size.every(positive) || model.size.length !== 3) throw new Error('empty, invalid or excessively large geometry')
      sourceCoordinates += model.positions.length
      if (sourceCoordinates > MAX_COORDINATES) invalid('the source geometry exceeds the 128 MiB memory budget; export fewer or simpler parts')
      for (const value of model.positions) if (!Number.isFinite(value)) throw new Error('geometry contains nonfinite coordinates')
      models.set(id, model)
    } catch (error) {
      failed.push(`${id}: ${reason(error)}`)
    }
    onProgress({ done: ++done, total })
  }
  const pieces: Piece[] = entries.flatMap((entry) => {
    const model = models.get(entry.ldrawId)
    return model ? [{ id: entry.id, width: model.size[0], depth: model.size[1], height: model.size[2], count: entry.quantity }] : []
  })
  await nextTurn()
  if (cancelled()) return null
  const packed = packPlates(pieces, bed, request.spacing)
  const oversized = entries.filter((entry) => packed.tooBig.includes(entry.id))
  if (packed.plates.length !== 1 || oversized.length || failed.length) {
    const details = [
      `${packed.plates.length} packed plate(s) required; exactly one is supported`,
      `oversized: ${oversized.length ? oversized.map((e) => `${e.quantity} × ${e.label} (${e.ldrawId})`).join(', ') : 'none'}`,
      `failed: ${failed.length ? failed.join('; ') : 'none'}`
    ]
    invalid(`${details.join('; ')}. Reduce quantities, choose a larger bed, adjust scale/spacing, or repair the listed parts; no parts were exported`)
  }
  if (packed.plates[0].length !== count) invalid('packing did not preserve every requested copy; no parts were exported')
  let expanded = 0
  const lengths = request.colors.map((_, c) => entries.filter((e) => e.color === c)
    .reduce((sum, e) => sum + models.get(e.ldrawId)!.positions.length * e.quantity, 0))
  for (const length of lengths) {
    expanded += length
    if (expanded > MAX_COORDINATES) invalid('the expanded plate exceeds the 128 MiB geometry memory budget; reduce quantities or export fewer/simpler parts')
  }
  const byId = new Map(entries.map((e) => [e.id, e]))
  const slots = request.colors.map((color) => ({ rgb: color.rgb.toUpperCase(), name: color.name }))
  const slotFor = (rgb: string, name: string): number => {
    if (!/^[\da-f]{6}$/i.test(rgb)) invalid('a printed design contains an invalid six-digit RGB value')
    const normalized = rgb.toUpperCase()
    const found = slots.findIndex((slot) => slot.rgb === normalized)
    return found < 0 ? slots.push({ rgb: normalized, name }) : found + 1
  }
  const paints = new Map<string, readonly string[]>()
  if (paint) {
    const known = new Map<string, readonly string[]>()
    for (const entry of entries) {
      if (!entry.artworkId) continue
      await nextTurn()
      if (cancelled()) return null
      const key = JSON.stringify([entry.ldrawId, entry.artworkId])
      let selectors = known.get(key)
      if (!selectors) {
        const result = await paint(entry, slotFor)
        if (cancelled()) return null
        if (result === null) invalid(`the printed design for ${entry.label} is unavailable; uncheck "Include printed designs" to export it plain`)
        if (result.length !== models.get(entry.ldrawId)!.positions.length / 9 || !result.every((s) => typeof s === 'string')) {
          invalid(`the printed design for ${entry.label} does not match its triangle geometry; uncheck "Include printed designs" to export it plain`)
        }
        selectors = result
        known.set(key, selectors)
      }
      paints.set(entry.id, selectors)
    }
  }
  const meshes: ProjectMesh[] = []
  for (const [c, color] of request.colors.entries()) {
    const positions = new Float32Array(lengths[c])
    const selectors = entries.some((e) => e.color === c && paints.has(e.id))
      ? Array<string>(lengths[c] / 9).fill('') : undefined
    let offset = 0
    for (const placement of packed.plates[0]) {
      const entry = byId.get(placement.id)!
      if (entry.color !== c) continue
      const source = models.get(entry.ldrawId)!.positions
      const sourcePaint = paints.get(entry.id)
      if (selectors && sourcePaint) {
        for (let t = 0; t < sourcePaint.length; t++) selectors[offset / 9 + t] = sourcePaint[t]
      }
      for (let k = 0; k < source.length; k += 3) {
        if (k % 98_304 === 0) {
          await nextTurn()
          if (cancelled()) return null
        }
        const x = source[k], y = source[k + 1]
        positions[offset++] = placement.x - bed.width / 2 + (placement.turned ? -y : x)
        positions[offset++] = placement.y - bed.depth / 2 + (placement.turned ? x : y)
        positions[offset++] = source[k + 2]
      }
    }
    meshes.push({ name: `${color.name} (LEGO ${color.id})`, extruder: c + 1, positions, paint: selectors })
    onProgress({ done: ++done, total })
  }
  await nextTurn()
  if (cancelled()) return null
  const perSlot = (value: string): string[] => slots.map(() => value)
  const files = bambuProject({
    application: 'BrickSlicer', version: '', meshes, bed,
    plates: [{ name: request.title, items: meshes.map((_, mesh) => ({ mesh, x: bed.width / 2, y: bed.depth / 2, turned: false })) }],
    settings: {
      from: 'project', name: 'project_settings',
      filament_colour: slots.map((slot) => `#${slot.rgb}`),
      filament_type: perSlot('PLA'), filament_diameter: perSlot('1.75'), filament_density: perSlot('1.24'),
      filament_flow_ratio: perSlot('1'), filament_settings_id: perSlot('Generic PLA'),
      filament_self_index: slots.map((_, i) => String(i + 1)),
      nozzle_temperature: perSlot('220'), nozzle_temperature_initial_layer: perSlot('220')
    }
  })
  const attribution = 'LDraw parts library contributors, https://www.ldraw.org/, CC BY 4.0, https://creativecommons.org/licenses/by/4.0/. BrickSlicer rebuilds library parts into printable solids, adjusts fit, scales, rotates and arranges copies. User-imported STL files retain their own rights.'
  files['3D/3dmodel.model'] = files['3D/3dmodel.model'].replace('<resources>', `<metadata name="Description">${escape(`iDither DWD source plate. ${attribution}`)}</metadata><resources>`)
  files['Metadata/brickslicer_source.json'] = JSON.stringify({
    application: 'BrickSlicer', purpose: 'iDither DWD source plate; not a slicer profile',
    attribution, title: request.title, scale: request.scale, fit: request.fit, spacing: request.spacing,
    filamentSlots: slots.map((slot, i) => ({ ...slot, extruder: i + 1 })),
    colors: request.colors.map((color, c) => ({
      legoColorId: color.id, name: color.name, rgb: color.rgb.toUpperCase(), extruder: c + 1,
      items: color.items.map((item) => ({ ...item, rotation: orientation(item.ldrawId) }))
    }))
  }, null, 2)
  await nextTurn()
  if (cancelled()) return null
  const bytes = zipSync(Object.fromEntries(Object.entries(files).map(([path, text]) => [path, strToU8(text)])))
  await nextTurn()
  if (cancelled()) return null
  onProgress({ done: ++done, total })
  return bytes
}
