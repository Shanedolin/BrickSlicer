/** Printable solids inside the geometry worker: built once, then checked, previewed and exported. */
import { readFile, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { setImmediate as nextTurn } from 'node:timers/promises'
import { zipSync, strToU8 } from 'fflate'
import type { ManifoldToplevel } from 'manifold-3d'
import { exportReport, stlPath } from '../shared/export'
import { fitAtScale, NOMINAL_FIT, TEST_BRICKS, type Fit } from '../shared/fit'
import { CUSTOM } from '../shared/ldraw/resolve'
import { createShellBuilder } from '../shared/ldraw/shell'
import type { LdrawSource } from '../shared/ldraw/source'
import { createArtworkReader } from '../shared/ldraw/artwork'
import { paintFaces } from '../shared/ldraw/paint'
import { createSolidBuilder, MM_PER_LDU, moveWalls, type WallMove } from '../shared/solid/build'
import { autoRotation, onBed, rotate, UPRIGHT } from '../shared/solid/orient'
import { testCard, type TestBrick } from '../shared/solid/testBrick'
import { parseStl, writeStl } from '../shared/stl'
import type { ExportRequest, PlateColor, PlateRequest, PrintCheck, PrintModel, Progress } from '../shared/types'
import type { Rotations } from './geometryMessages'

/** Millimetres with Z up, not yet turned for printing */
interface Printable {
  wallMoves: WallMove[]
  positions: Float32Array
  volume: number
  hasTopStuds: boolean
  /** Stud and tube directions, Z up */
  axes: number[][]
  isOwn: boolean
}

let manifold: Promise<ManifoldToplevel> | null = null

export function loadManifold(): Promise<ManifoldToplevel> {
  manifold ??= import('manifold-3d').then(async ({ default: Module }) => {
    const wasm = await Module()
    wasm.setup()
    return wasm
  })
  return manifold
}

function volumeOf(p: Float32Array): number {
  let volume = 0
  for (let t = 0; t < p.length; t += 9) {
    volume +=
      p[t] * (p[t + 4] * p[t + 8] - p[t + 5] * p[t + 7]) -
      p[t + 1] * (p[t + 3] * p[t + 8] - p[t + 5] * p[t + 6]) +
      p[t + 2] * (p[t + 3] * p[t + 7] - p[t + 4] * p[t + 6])
  }
  return Math.abs(volume / 6)
}

const reason = (error: unknown): string => (error instanceof Error ? error.message : String(error))

export function createPrinting(source: LdrawSource, wasm: ManifoldToplevel, customDir: string) {
  const shells = createShellBuilder(source)
  const artwork = createArtworkReader(source)
  const solids = createSolidBuilder(wasm, shells.primitive)
  const cache = new Map<string, Printable | { error: string }>()
  let cancelled = false

  async function printable(ldrawId: string, fit: Fit): Promise<Printable> {
    const isOwn = ldrawId.startsWith(CUSTOM)
    // The user's own model ignores the fit
    const key = isOwn ? ldrawId : `${ldrawId}|${fit.grip.toFixed(3)}|${fit.wallGap.toFixed(3)}`
    let found = cache.get(key)
    if (!found) {
      try {
        if (isOwn) {
          const positions = parseStl(await readFile(join(customDir, basename(ldrawId.slice(CUSTOM.length)))))
          found = { wallMoves: [], positions, volume: volumeOf(positions), hasTopStuds: false, axes: [], isOwn: true }
        } else {
          const solid = solids.build(shells.part(ldrawId), fit)
          if (solid.pieces > 1) throw new Error(`it comes out in ${solid.pieces} loose pieces`)
          // LDraw units with -Y up, to millimetres with Z up, without mirroring
          const positions = new Float32Array(solid.positions.length)
          for (let k = 0; k < positions.length; k += 3) {
            positions[k] = solid.positions[k] * MM_PER_LDU
            positions[k + 1] = solid.positions[k + 2] * MM_PER_LDU
            positions[k + 2] = -solid.positions[k + 1] * MM_PER_LDU
          }
          found = {
            positions,
            wallMoves: solid.wallMoves,
            volume: solid.volume * MM_PER_LDU ** 3,
            hasTopStuds: solid.hasTopStuds,
            axes: solid.axes.map(([x, y, z]) => [x, z, -y]),
            isOwn: false
          }
        }
      } catch (error) {
        found = { error: reason(error) }
      }
      cache.set(key, found)
    }
    if ('error' in found) throw new Error(found.error)
    return found
  }

  const orientation = (model: Printable, chosen: number[] | null): number[] =>
    chosen ?? (model.isOwn ? UPRIGHT : autoRotation(model.positions, model.hasTopStuds, model.axes))

  async function oriented(ldrawId: string, fit: Fit, chosen: number[] | null, scale: number) {
    const model = await printable(ldrawId, fit)
    return onBed(rotate(model.positions, orientation(model, chosen), scale / 100))
  }

  return {
    oriented,
    // Triangle order and winding survive rotation, scaling, placement and copying.
    // Compute selectors once in the mold's frame, before any of those transforms.
    paintFor(request: PlateRequest) {
      const fit = fitAtScale(request.fit, request.scale)
      return async (item: PlateColor['items'][number], slotFor: (rgb: string, name: string) => number) => {
        if (!item.artworkId) return null
        const model = await printable(item.ldrawId, fit)
        if (model.isOwn) return null
        try {
          const ink = artwork(item.artworkId)
          for (const triangle of ink) moveWalls(triangle.xyz, model.wallMoves)
          const positions = new Float32Array(model.positions.length)
          for (let k = 0; k < positions.length; k += 3) {
            positions[k] = model.positions[k] / MM_PER_LDU
            positions[k + 1] = -model.positions[k + 2] / MM_PER_LDU
            positions[k + 2] = model.positions[k + 1] / MM_PER_LDU
          }
          return paintFaces(positions, ink, slotFor, request.scale)
        } catch (error) {
          throw new Error(`${item.label} (${item.artworkId}): ${reason(error)} Uncheck “Include printed designs” to export plain bricks.`)
        }
      }
    },
    async check(ldrawIds: string[], onProgress: (progress: Progress) => void): Promise<PrintCheck[]> {
      const results: PrintCheck[] = []
      for (const [index, ldrawId] of ldrawIds.entries()) {
        try {
          // The fit barely changes the weight, so the check uses LEGO's sizes
          results.push({ ldrawId, volume: (await printable(ldrawId, NOMINAL_FIT)).volume, error: null })
        } catch (error) {
          results.push({ ldrawId, volume: null, error: reason(error) })
        }
        onProgress({ done: index + 1, total: ldrawIds.length })
        await nextTurn() // lets other requests through
      }
      return results
    },

    async model(
      ldrawId: string,
      fit: Fit,
      chosen: number[] | null
    ): Promise<PrintModel & { rotation: number[] }> {
      const model = await printable(ldrawId, fit)
      const rotation = orientation(model, chosen)
      return { ...onBed(rotate(model.positions, rotation)), rotation }
    },

    /** Two of each fit test brick, made from the same solid that gets exported */
    async saveTestCard(filePath: string): Promise<void> {
      const bricks: TestBrick[] = []
      for (const { label, fit } of TEST_BRICKS) {
        bricks.push({ label, positions: (await printable('3003', fit)).positions })
      }
      await writeFile(filePath, writeStl(testCard(wasm, bricks)))
    },

    cancel(): void {
      cancelled = true
    },

    /** Writes the zip; resolves null if cancelled, in which case nothing is written. */
    async export(
      request: ExportRequest,
      rotations: Rotations,
      filePath: string,
      onProgress: (progress: Progress) => void
    ): Promise<{ files: number; failed: number } | null> {
      cancelled = false
      const files: Record<string, Uint8Array> = {}
      const stls = new Map<string, Uint8Array>()
      const failures = new Map<string, string>()
      const fit = fitAtScale(request.fit, request.scale)

      for (const [index, item] of request.items.entries()) {
        await nextTurn()
        if (cancelled) return null
        try {
          let stl = stls.get(item.ldrawId)
          if (!stl) {
            stl = writeStl(
              (await oriented(item.ldrawId, fit, rotations[item.ldrawId] ?? null, request.scale)).positions
            )
            stls.set(item.ldrawId, stl)
          }
          files[stlPath(item)] = stl
        } catch (error) {
          failures.set(item.ldrawId, reason(error))
        }
        onProgress({ done: index + 1, total: request.items.length })
      }

      const written = Object.keys(files).length
      files['report.txt'] = strToU8(exportReport(request, failures))
      await writeFile(filePath, zipSync(files))
      return { files: written, failed: request.items.length - written }
    }
  }
}
