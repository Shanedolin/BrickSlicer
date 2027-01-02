import { readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { parentPort, workerData } from 'node:worker_threads'
import { createMeshBuilder } from '../shared/ldraw/mesh'
import { createResolver, CUSTOM } from '../shared/ldraw/resolve'
import { stlMesh } from '../shared/stl'
import type { Progress } from '../shared/types'
import { loadRelations } from './catalog'
import type { GeometryReply, GeometryRequest, WorkerPaths } from './geometryMessages'
import { openLibrary } from './library'
import { createPlating } from './plating'
import { createPrinting, loadManifold } from './printing'

const { libraryDir, dataDir, customDir } = workerData as WorkerPaths
const port = parentPort!

async function load() {
  const [source, relations] = await Promise.all([
    openLibrary(libraryDir),
    loadRelations(join(dataDir, 'part_relationships.csv'))
  ])
  return { source, resolver: createResolver(source, relations), meshes: createMeshBuilder(source) }
}

let loaded: ReturnType<typeof load> | null = null
let printing: Promise<ReturnType<typeof createPrinting>> | null = null
let plating: Promise<ReturnType<typeof createPlating>> | null = null

function library() {
  loaded ??= load().catch((error) => {
    loaded = null
    throw error
  })
  return loaded
}

function printer() {
  printing ??= Promise.all([library(), loadManifold()])
    .then(([{ source }, wasm]) => createPrinting(source, wasm, customDir))
    .catch((error) => {
      printing = null
      throw error
    })
  return printing
}

function plates() {
  plating ??= Promise.all([printer(), loadManifold()])
    .then(([printing, wasm]) => createPlating(printing, wasm))
    .catch((error) => {
      plating = null
      throw error
    })
  return plating
}

const reply = (message: GeometryReply, transfer: ArrayBuffer[] = []): void =>
  port.postMessage(message, transfer)

port.on('message', async (request: GeometryRequest) => {
  const { id } = request
  const onProgress = (progress: Progress): void => reply({ id, progress })
  try {
    switch (request.type) {
      case 'resolve': {
        const { resolver } = await library()
        const total = request.parts.length
        const result = request.parts.map((part, index) => {
          const resolution = resolver.resolve(part, request.choices[part])
          onProgress({ done: index + 1, total })
          return resolution
        })
        return reply({ id, result })
      }
      case 'mesh': {
        const { ldrawId } = request
        const mesh = ldrawId.startsWith(CUSTOM)
          ? stlMesh(await readFile(join(customDir, basename(ldrawId.slice(CUSTOM.length)))))
          : (await library()).meshes.build(ldrawId)
        return reply({ id, result: mesh }, [
          mesh.positions.buffer as ArrayBuffer,
          mesh.zones.buffer as ArrayBuffer,
          mesh.edges.buffer as ArrayBuffer
        ])
      }
      case 'check':
        return reply({ id, result: await (await printer()).check(request.ldrawIds, onProgress) })
      case 'printModel': {
        const model = await (await printer()).model(request.ldrawId, request.fit, request.rotation)
        return reply({ id, result: model }, [model.positions.buffer as ArrayBuffer])
      }
      case 'export': {
        const { request: what, rotations, filePath } = request
        return reply({ id, result: await (await printer()).export(what, rotations, filePath, onProgress) })
      }
      case 'cancelExport':
        ;(await printing)?.cancel()
        return reply({ id, result: null })
      case 'testCard':
        await (await printer()).saveTestCard(request.filePath)
        return reply({ id, result: null })
      case 'plan': {
        const { request: what, bed, rotations } = request
        return reply({ id, result: await (await plates()).plan(what, bed, rotations) })
      }
      case 'projects': {
        const { request: what, bed, groups, version, rotations, folder } = request
        const made = await (await plates()).projects(what, bed, groups, version, rotations, folder, onProgress)
        return reply({ id, result: made })
      }
      case 'idither': {
        const { request: what, bed, rotations, filePath } = request
        const made = await (await plates()).idither(what, bed, rotations, filePath, onProgress)
        return reply({ id, result: made })
      }
      case 'plateStls': {
        const { request: what, bed, rotations, filePath } = request
        return reply({ id, result: await (await plates()).stls(what, bed, rotations, filePath, onProgress) })
      }
      case 'cancelPlates':
        ;(await plating)?.cancel()
        return reply({ id, result: null })
    }
  } catch (error) {
    reply({ id, error: error instanceof Error ? error.message : String(error) })
  }
})
