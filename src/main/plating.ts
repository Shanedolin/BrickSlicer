/** Build plates inside the geometry worker: what goes where, and the files made from that. */
import { randomUUID } from 'node:crypto'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setImmediate as nextTurn } from 'node:timers/promises'
import { strToU8, zipSync } from 'fflate'
import type { ManifoldToplevel } from 'manifold-3d'
import { safeName } from '../shared/export'
import { fitAtScale, NOMINAL_FIT, type Fit } from '../shared/fit'
import { MAX_PLATES, packPlates, type Bed, type Piece } from '../shared/plates'
import { share } from '../shared/solid/heal'
import { writeStl } from '../shared/stl'
import { bambuProject, type ProjectMesh, type ProjectPlate } from '../shared/threemf'
import type { PlateColor, PlatePlan, PlateRequest, PlateShape, Progress } from '../shared/types'
import { makeIDither3mf } from './idither'
import type { createPrinting } from './printing'
import type { ProjectGroup, Rotations } from './geometryMessages'

/** The solid that will print: centred, resting on the bed, turned and scaled */
export type Oriented = (
  ldrawId: string,
  fit: Fit,
  chosen: number[] | null,
  scale: number
) => Promise<{ positions: Float32Array; size: [number, number, number] }>

type ColorPlan = PlatePlan['colors'][number]

/** SVG path for the outlines, keeping only the detail that shows at plate size */
function path(section: ReturnType<InstanceType<ManifoldToplevel['Manifold']>['project']>): string {
  const simple = section.simplify(0.15)
  const d = simple
    .toPolygons()
    .map((loop) => `M${loop.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z`)
    .join('')
  simple.delete()
  section.delete()
  return d
}

/** How a part looks from above: its outline, and what's at its very top (the studs). */
function outline(wasm: ManifoldToplevel, positions: Float32Array): { outline: string; top: string } | null {
  const { vertices, triangles } = share(positions)
  let height = 0
  for (let k = 2; k < vertices.length; k += 3) height = Math.max(height, vertices[k])
  try {
    const mesh = new wasm.Mesh({
      numProp: 3,
      vertProperties: Float32Array.from(vertices),
      triVerts: Uint32Array.from(triangles)
    })
    const solid = new wasm.Manifold(mesh)
    const result = { outline: path(solid.project()), top: path(solid.slice(height * 0.97)) }
    solid.delete()
    return result.outline ? result : null
  } catch {
    return null // the user's own STL may not be a closed solid
  }
}

const rectangle = (width: number, depth: number): string =>
  `M${-width / 2} ${-depth / 2}h${width}v${depth}h${-width}Z`

const reason = (error: unknown): string => (error instanceof Error ? error.message : String(error))

export function createPlating({ oriented, paintFor }: ReturnType<typeof createPrinting>, wasm: ManifoldToplevel) {
  // Counted rather than flagged, so a job starting can't undo another's cancel
  let cancels = 0
  // Working out how a part sits and looks is the slow bit, so it's done once
  const known = new Map<string, PlateShape & { height: number }>()

  async function shapeOf(ldrawId: string, chosen: number[] | null, scale: number) {
    const key = `${ldrawId}|${scale}|${chosen?.join() ?? ''}`
    let shape = known.get(key)
    if (!shape) {
      const { positions, size } = await oriented(ldrawId, NOMINAL_FIT, chosen, scale)
      const [width, depth, height] = size
      const drawn = outline(wasm, positions) ?? { outline: rectangle(width, depth), top: '' }
      shape = { width, depth, height, ...drawn }
      known.set(key, shape)
      await nextTurn() // lets other requests through
    }
    return shape
  }

  /** Where every copy goes. Uses LEGO's sizes, which the fit changes by a hair at most. */
  async function plan(request: PlateRequest, bed: Bed, rotations: Rotations): Promise<PlatePlan> {
    const shapes: Record<string, PlateShape> = {}
    const heights = new Map<string, number>()
    const failures = new Map<string, string>()
    const ids = [...new Set(request.colors.flatMap((color) => color.items.map((item) => item.ldrawId)))]

    for (const ldrawId of ids) {
      try {
        const { height, ...shape } = await shapeOf(ldrawId, rotations[ldrawId] ?? null, request.scale)
        shapes[ldrawId] = shape
        heights.set(ldrawId, height)
      } catch (error) {
        failures.set(ldrawId, reason(error))
      }
    }

    const colors = request.colors.map((color): ColorPlan => {
      const counts = new Map<string, number>()
      const labels = new Map<string, string>()
      for (const { ldrawId, label, quantity } of color.items) {
        counts.set(ldrawId, (counts.get(ldrawId) ?? 0) + quantity)
        labels.set(ldrawId, label)
      }
      const pieces: Piece[] = [...counts].flatMap(([id, count]) => {
        const shape = shapes[id]
        return shape ? [{ id, count, width: shape.width, depth: shape.depth, height: heights.get(id)! }] : []
      })
      const packed = packPlates(pieces, bed, request.spacing)
      const leftOut = [...counts].flatMap(([id, quantity]) => {
        const why = failures.get(id) ?? (packed.tooBig.includes(id) ? "It's too big for this printer" : null)
        return why ? [{ label: labels.get(id)!, quantity, reason: why }] : []
      })
      return { id: color.id, plates: packed.plates, leftOut }
    })

    return { colors, shapes }
  }

  /** The oriented meshes a color needs, at the fit that will really print. */
  async function meshes(
    request: PlateRequest,
    color: PlateColor,
    planned: ColorPlan,
    rotations: Rotations
  ): Promise<{ ids: string[]; meshes: ProjectMesh[] }> {
    const fit = fitAtScale(request.fit, request.scale)
    const ids = [...new Set(planned.plates.flat().map((placement) => placement.id))]
    const built: ProjectMesh[] = []
    for (const ldrawId of ids) {
      const { positions } = await oriented(ldrawId, fit, rotations[ldrawId] ?? null, request.scale)
      built.push({ name: color.items.find((item) => item.ldrawId === ldrawId)!.label, positions })
      await nextTurn()
    }
    return { ids, meshes: built }
  }

  /** A project per group, split when there are more plates than Bambu Studio allows. */
  async function projects(
    request: PlateRequest,
    bed: Bed,
    groups: ProjectGroup[],
    version: string,
    rotations: Rotations,
    folder: string,
    onProgress: (progress: Progress) => void
  ): Promise<{ files: string[]; plates: number } | null> {
    const started = cancels
    const planned = await plan(request, bed, rotations)
    const files: string[] = []
    const list: string[] = []
    let total = 0
    let colorsDone = 0

    for (const group of groups) {
      const colors = request.colors.filter((color) => color.id in group.slots)
      const built: ProjectMesh[] = []
      const all: (ProjectPlate & { color: PlateColor })[] = []
      for (const color of colors) {
        if (cancels !== started) return null
        const mine = planned.colors.find((other) => other.id === color.id)!
        const made = await meshes(request, color, mine, rotations)
        // A part in two colors is two objects, one for each filament
        const first = built.length
        built.push(...made.meshes.map((mesh) => ({ ...mesh, extruder: group.slots[color.id] })))
        all.push(
          ...mine.plates.map((items, p) => ({
            color,
            name: `${color.name} ${p + 1}`,
            items: items.map(({ id, x, y, turned }) => ({
              mesh: first + made.ids.indexOf(id),
              x,
              y,
              turned
            }))
          }))
        )
        onProgress({ done: ++colorsDone, total: request.colors.length })
      }

      const parts = Math.ceil(all.length / MAX_PLATES)
      for (let part = 0; part < parts; part++) {
        const plates = all.slice(part * MAX_PLATES, (part + 1) * MAX_PLATES)
        // Only the meshes on these plates go in this file
        const used = [...new Set(plates.flatMap((plate) => plate.items.map((item) => item.mesh)))]
        const content = bambuProject({
          version,
          meshes: used.map((m) => built[m]),
          plates: plates.map(({ name, items }) => ({
            name,
            items: items.map((item) => ({ ...item, mesh: used.indexOf(item.mesh) }))
          })),
          bed,
          settings: group.settings
        })
        const fileName = parts > 1 ? `${group.name} (${part + 1} of ${parts}).3mf` : `${group.name}.3mf`
        const zipped = zipSync(
          Object.fromEntries(Object.entries(content).map(([path, text]) => [path, strToU8(text)]))
        )
        await writeFile(join(folder, fileName), zipped)
        files.push(join(folder, fileName))
        total += plates.length

        const inFile = colors.filter((color) => plates.some((plate) => plate.color === color))
        if (colors.length > 1) list.push(`${fileName}: ${plates.length} plate(s)`)
        for (const color of inFile) {
          const own = plates.filter((plate) => plate.color === color)
          const load = `load ${color.filament.brand} ${color.filament.type} ${color.filament.name}`
          const count = `${own.length} plate(s), ${own.reduce((sum, p) => sum + p.items.length, 0)} pieces`
          list.push(
            colors.length > 1
              ? `  ${color.name}: ${load} (filament ${group.slots[color.id]}), ${count}`
              : `${fileName}: ${load}, ${count}`
          )
        }
      }
      for (const color of colors) {
        for (const { label, quantity, reason: why } of planned.colors.find((c) => c.id === color.id)!.leftOut) {
          list.push(`  NOT INCLUDED: ${quantity} x ${label} (${color.name}): ${why}`)
        }
      }
    }

    await writeFile(
      join(folder, 'print list.txt'),
      [`${request.title}: ${total} plates at ${request.scale}% scale`, '', ...list, ''].join('\r\n')
    )
    return { files, plates: total }
  }

  /** A zip with one STL per plate, for other slicers. */
  async function stls(
    request: PlateRequest,
    bed: Bed,
    rotations: Rotations,
    filePath: string,
    onProgress: (progress: Progress) => void
  ): Promise<{ files: string[]; plates: number } | null> {
    const started = cancels
    const planned = await plan(request, bed, rotations)
    const files: Record<string, Uint8Array> = {}

    for (const [index, color] of request.colors.entries()) {
      if (cancels !== started) return null
      const mine = planned.colors[index]
      const { ids, meshes: built } = await meshes(request, color, mine, rotations)
      for (const [p, items] of mine.plates.entries()) {
        const soup: number[] = []
        for (const { id, x, y, turned } of items) {
          const { positions } = built[ids.indexOf(id)]
          for (let k = 0; k < positions.length; k += 3) {
            const px = positions[k]
            const py = positions[k + 1]
            soup.push(x + (turned ? -py : px), y + (turned ? px : py), positions[k + 2])
          }
        }
        files[`${safeName(color.name)}/plate ${p + 1}.stl`] = writeStl(soup)
        await nextTurn()
      }
      onProgress({ done: index + 1, total: request.colors.length })
    }

    await writeFile(filePath, zipSync(files))
    return { files: [filePath], plates: Object.keys(files).length }
  }

  return {
    plan,
    projects,
    stls,
    async idither(request: PlateRequest, bed: Bed, rotations: Rotations, filePath: string, onProgress: (progress: Progress) => void) {
      const started = cancels
      const plain = new Set<string>()
      const made = await makeIDither3mf(
        request, bed, rotations, oriented, onProgress, () => cancels !== started, paintFor(request),
        (label) => plain.add(label)
      )
      if (!made || cancels !== started) return null
      // iDither takes one plate at a time, so several go in a folder named like the chosen file
      const many = made.length > 1
      const folder = filePath.replace(/\.3mf$/i, '')
      if (many) await mkdir(folder, { recursive: true })
      const files = many ? made.map((_, i) => join(folder, `Plate ${i + 1} of ${made.length}.3mf`)) : [filePath]
      const temps = files.map((file) => `${file}.${randomUUID()}.tmp`)
      try {
        for (const [i, bytes] of made.entries()) {
          await writeFile(temps[i], bytes, { flag: 'wx' })
          if (cancels !== started) return null
        }
        for (const [i, temp] of temps.entries()) await rename(temp, files[i])
        return { files, plates: files.length, plain: [...plain] }
      } finally {
        await Promise.all(temps.map((temp) => rm(temp, { force: true })))
      }
    },
    cancel(): void {
      cancels++
    }
  }
}
