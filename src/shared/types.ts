import type { Fit, FitProfile, FitState } from './fit'
import type { Bed, Placement } from './plates'
import type { PlateEstimate } from './sliceInfo'

export interface ColorInfo {
  id: number
  name: string
  /** Six hex digits, no leading # */
  rgb: string
  isTrans: boolean
}

export interface RowIssue {
  line: number
  text: string
  reason: string
}

export interface PartLine {
  key: string
  part: string
  name: string | null
  colorId: number
  /** Includes spares */
  quantity: number
  spares: number
  printed: boolean
  notPrintable: string | null
}

export interface Project {
  fileName: string
  filePath: string
  rowCount: number
  lines: PartLine[]
  /** Colors used by printable lines, most pieces first */
  colors: ColorInfo[]
  issues: RowIssue[]
}

export interface RecentProject {
  filePath: string
  fileName: string
  pieces: number
  openedAt: string
}

export type OpenResult = { ok: true; project: Project } | { ok: false; error: string }

export type MatchKind =
  | 'exact'
  | 'moved'
  | 'listed'
  | 'printed'
  | 'mold'
  | 'alternate'
  | 'chosen'
  | 'custom'

export interface Candidate {
  /** LDraw part number such as "3684c", or "stl:<file>" for the user's own model */
  ldrawId: string
  name: string
  kind: MatchKind
  unofficial: boolean
}

export interface Resolution {
  /** Rebrickable part number */
  part: string
  match: Candidate | null
  /** Every option, likeliest first */
  candidates: Candidate[]
  needsCheck: boolean
}

export interface ResolveResult {
  resolutions: Resolution[]
  /** Rebrickable picture for each part that has one */
  images: Record<string, string>
}

export interface DownloadProgress {
  file: string
  index: number
  count: number
  received: number
  /** 0 when the server doesn't say */
  total: number
}

export const ZONE = { other: 0, stud: 1, outer: 2, inner: 3, tube: 4 } as const

export interface PartMesh {
  /** Triangles in millimetres, Y up */
  positions: Float32Array
  /** One ZONE value per triangle */
  zones: Uint8Array
  /** Line segments along the part's edges */
  edges: Float32Array
  /** Width, depth and height in millimetres */
  size: [number, number, number]
}

export interface Filament {
  key: string
  /** One of BRANDS */
  brand: string
  name: string
  type: string
  /** Six hex digits, no leading # */
  hex: string
}

export interface FilamentSettings {
  /** Color id to filament key */
  picks: Record<string, string>
  owned: string[]
  /** The brand a color was switched to, by color id */
  brand?: Record<string, string>
  /** The pick to bring back when a color returns to a brand, by "<color id>|<brand>" */
  remembered?: Record<string, string>
}

export interface Progress {
  done: number
  total: number
}

export interface ExportRequest {
  title: string
  /** Percent */
  scale: number
  fit: FitProfile
  items: {
    part: string
    name: string
    colorName: string
    quantity: number
    ldrawId: string
    printed: boolean
    unofficial: boolean
    /** What stands in for the part, when it isn't the exact one */
    substitute: string | null
  }[]
  notPrintable: { part: string; name: string; quantity: number; reason: string }[]
}

export interface ExportResult {
  filePath: string
  files: number
  failed: number
}

/** Whether a part could be turned into a printable solid, and how much plastic it is */
export interface PrintCheck {
  ldrawId: string
  /** Cubic millimetres at 100%, or null if it couldn't be made */
  volume: number | null
  error: string | null
}

/** The solid that would be exported, sitting on the bed */
export interface PrintModel {
  /** Triangle corners in millimetres with Z up */
  positions: Float32Array
  size: [number, number, number]
}

export interface About {
  version: string
  /** The LDraw parts library's agreement, or empty if it couldn't be read */
  ldrawAgreement: string
  /** SpoolmanDB's license, likewise */
  filamentLicense: string
}

export type TurnAxis = 'x' | 'y' | 'z' | 'auto'

export interface PlateColor {
  /** Rebrickable source swatch, independent of the chosen spool. */
  rgb: string
  id: number
  name: string
  /** What to load for this color */
  filament: { brand: string; name: string; type: string; hex: string }
  items: { ldrawId: string; label: string; quantity: number; artworkId?: string }[]
}

export interface PlateSettings {
  /** Bambu Studio's machine preset name */
  printer: string
  bedType: string
  /** Millimetres between parts */
  spacing: number
}

export interface PlateRequest extends PlateSettings {
  title: string
  /** Percent */
  scale: number
  fit: Fit
  colors: PlateColor[]
}

export interface PlateSetup {
  printers: { name: string; label: string; bed: Bed }[]
  bedTypes: string[]
  settings: PlateSettings
  /** Whether projects can be made and opened */
  bambu: boolean
}

/** A part as seen from above, in millimetres centred on the part */
export interface PlateShape {
  width: number
  depth: number
  /** SVG paths */
  outline: string
  top: string
}

export interface PlatePlan {
  colors: {
    id: number
    plates: Placement[][]
    leftOut: { label: string; quantity: number; reason: string }[]
  }[]
  /** By LDraw number */
  shapes: Record<string, PlateShape>
}

export interface PlateExport {
  /** The folder, zip or 3MF that was written */
  filePath: string
  plates: number
  /** Each 3MF of an iDither export */
  files?: string[]
  /** Parts an iDither export left plain because their design can't be drawn */
  plain?: string[]
}

/** Bambu Studio's figures for each plate, by color id */
export type PlateEstimates = Record<number, PlateEstimate[]>

export interface AppApi {
  about(): Promise<About>
  pickFile(): Promise<OpenResult | null>
  openFile(filePath: string): Promise<OpenResult>
  openDropped(file: File): Promise<OpenResult>
  recentProjects(): Promise<RecentProject[]>
  resolveParts(parts: string[]): Promise<ResolveResult>
  onResolveProgress(listener: (progress: Progress) => void): () => void
  /** Saves (or with null, forgets) which LDraw part to use */
  choosePart(part: string, ldrawId: string | null): Promise<Resolution>
  partMesh(ldrawId: string): Promise<PartMesh>
  /** Asks for an STL file and uses it for this part; null if cancelled */
  importStl(part: string): Promise<Resolution | null>
  filaments(): Promise<{ filaments: Filament[]; settings: FilamentSettings }>
  saveFilaments(settings: FilamentSettings): Promise<void>
  libraryInfo(): Promise<{ updated: string | null }>
  /** Resolves false if it was cancelled */
  updateLibrary(): Promise<boolean>
  cancelUpdate(): Promise<void>
  onUpdateProgress(listener: (progress: DownloadProgress) => void): () => void
  checkParts(ldrawIds: string[]): Promise<PrintCheck[]>
  onCheckProgress(listener: (progress: Progress) => void): () => void
  /** The printable solid; with a turn, rotates it first and remembers that */
  printModel(ldrawId: string, fit: Fit, turn?: TurnAxis): Promise<PrintModel>
  /** Asks where to save; null if cancelled */
  exportStl(request: ExportRequest): Promise<ExportResult | null>
  cancelExport(): Promise<void>
  onExportProgress(listener: (progress: Progress) => void): () => void
  /** Saves pairs of 3003 bricks at seven fits; null if cancelled */
  saveTestCard(): Promise<string | null>
  hasBambuStudio(): Promise<boolean>
  openInBambuStudio(filePath: string): Promise<void>
  showInFolder(filePath: string): Promise<void>
  fitState(): Promise<FitState>
  saveFitState(state: FitState): Promise<void>
  plateSetup(): Promise<PlateSetup>
  savePlateSettings(settings: PlateSettings): Promise<void>
  planPlates(request: PlateRequest): Promise<PlatePlan>
  saveIDither(request: PlateRequest, printer: import('./iditherBeds').IDitherPrinter): Promise<PlateExport | null>
  dragIDither(filePath: string): void
  /** Asks for a folder and writes a Bambu project per color; null if cancelled */
  saveProjects(request: PlateRequest): Promise<PlateExport | null>
  /** Asks where to save a zip of one STL per plate; null if cancelled */
  savePlateStls(request: PlateRequest): Promise<PlateExport | null>
  /**
   * Makes the project for the request's one color and opens it, or with
   * `together`, one project holding all of its colors.
   */
  openPlates(request: PlateRequest, together?: boolean): Promise<void>
  cancelPlates(): Promise<void>
  onPlateProgress(listener: (progress: Progress) => void): () => void
  /** Slices everything in Bambu Studio, out of sight; null if cancelled */
  estimatePlates(request: PlateRequest): Promise<PlateEstimates | null>
  cancelEstimate(): Promise<void>
  onEstimateProgress(listener: (progress: Progress) => void): () => void
}
