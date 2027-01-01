import type { PartMesh } from '../../../shared/types'

const meshes = new Map<string, Promise<PartMesh>>()

export function loadMesh(ldrawId: string): Promise<PartMesh> {
  let mesh = meshes.get(ldrawId)
  if (!mesh) {
    mesh = window.api.partMesh(ldrawId)
    mesh.catch(() => meshes.delete(ldrawId))
    meshes.set(ldrawId, mesh)
  }
  return mesh
}

export const clearMeshes = (): void => meshes.clear()
