import type { Fit } from '../shared/fit'
import type { Bed } from '../shared/plates'
import type {
  ExportRequest,
  PartMesh,
  PlatePlan,
  PlateRequest,
  PrintCheck,
  PrintModel,
  Progress,
  Resolution
} from '../shared/types'

export interface WorkerPaths {
  libraryDir: string
  dataDir: string
  /** Where the user's own STL files are kept */
  customDir: string
}

export type Rotations = Record<string, number[]>

/** One Bambu project to write (more if it has too many plates) */
export interface ProjectGroup {
  /** File name, without .3mf */
  name: string
  /** project_settings.config, with every filament in slot order */
  settings: Record<string, unknown>
  /** The filament slot of each color that goes in, by color id */
  slots: Record<number, number>
}

export type GeometryJob =
  | {
      type: 'resolve'
      parts: string[]
      choices: Record<string, string>
    }
  | { type: 'mesh'; ldrawId: string }
  | { type: 'check'; ldrawIds: string[] }
  | { type: 'printModel'; ldrawId: string; fit: Fit; rotation: number[] | null }
  | { type: 'export'; request: ExportRequest; rotations: Rotations; filePath: string }
  | { type: 'cancelExport' }
  | { type: 'testCard'; filePath: string }
  | { type: 'plan'; request: PlateRequest; bed: Bed; rotations: Rotations }
  | {
      type: 'projects'
      request: PlateRequest
      bed: Bed
      groups: ProjectGroup[]
      version: string
      rotations: Rotations
      folder: string
    }
  | { type: 'idither'; request: PlateRequest; bed: Bed; rotations: Rotations; filePath: string }
  | { type: 'plateStls'; request: PlateRequest; bed: Bed; rotations: Rotations; filePath: string }
  | { type: 'cancelPlates' }

export type GeometryRequest = GeometryJob & { id: number }

export type GeometryReply =
  | { id: number; progress: Progress }
  | {
      id: number
      result:
        | Resolution[]
        | PartMesh
        | PrintCheck[]
        | (PrintModel & { rotation: number[] })
        /** Export: null when cancelled */
        | { files: number; failed: number }
        | PlatePlan
        /** Plate files: null when cancelled */
        | { files: string[]; plates: number }
        | null
    }
  | { id: number; error: string }
