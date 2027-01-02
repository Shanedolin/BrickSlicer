/** Writes a Bambu Studio project: the models, which plate each copy is on, and the settings. */
import { plateOrigin, type Bed } from './plates'

export interface ProjectMesh {
  name: string
  /** Triangle corners in millimetres, Z up, centred on x and y and resting on z = 0 */
  positions: ArrayLike<number>
  /** Filament slot, counting from 1 */
  extruder?: number
  /** Bambu/Orca triangle paint selectors, one per source triangle; empty means unpainted */
  paint?: readonly string[]
}

export interface ProjectPlate {
  name: string
  items: { mesh: number; x: number; y: number; turned: boolean }[]
}

export interface Project3mf {
  /** Bambu Studio version the file claims to come from */
  version: string
  /** The actual authoring application, when this isn't a Bambu Studio export */
  application?: string
  meshes: ProjectMesh[]
  plates: ProjectPlate[]
  bed: Bed
  /** project_settings.config */
  settings: Record<string, unknown>
}

const escape = (text: string): string =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

const number = (value: number): string => String(Math.round(value * 1e5) / 1e5)

const XML = '<?xml version="1.0" encoding="UTF-8"?>\n'

/** Lists in a filament preset that describe the preset, not the filament */
const NOT_PER_FILAMENT = [
  'compatible_printers',
  'compatible_prints',
  'compatible_printers_condition',
  'compatible_prints_condition'
]

/**
 * Joins filament presets for a project's settings, where each list holds the
 * first filament's values, then the second's, and so on.
 */
export function combineFilaments(presets: Record<string, unknown>[]): Record<string, unknown> {
  const combined: Record<string, unknown> = {}
  for (const key of new Set(presets.flatMap(Object.keys))) {
    const first = presets.find((preset) => preset[key] !== undefined)![key]
    combined[key] =
      Array.isArray(first) && !NOT_PER_FILAMENT.includes(key)
        ? // Every filament needs its place in the list, even one that doesn't say
          presets.flatMap((preset) => (preset[key] ?? first) as unknown[])
        : first
  }
  return combined
}

/** Shares corners between triangles, so the slicer sees a closed surface. */
function meshXml(positions: ArrayLike<number>, paint?: readonly string[]): { xml: string; height: number } {
  if (paint && paint.length !== positions.length / 9) throw new Error('Triangle paint count does not match the mesh.')
  let height = 0
  for (let k = 2; k < positions.length; k += 3) height = Math.max(height, positions[k])

  const index = new Map<string, number>()
  const vertices: string[] = []
  const corners: number[] = []
  for (let k = 0; k < positions.length; k += 3) {
    const x = number(positions[k])
    const y = number(positions[k + 1])
    const z = number(positions[k + 2] - height / 2)
    const key = `${x} ${y} ${z}`
    let found = index.get(key)
    if (found === undefined) {
      found = vertices.push(`<vertex x="${x}" y="${y}" z="${z}"/>`) - 1
      index.set(key, found)
    }
    corners.push(found)
  }

  const triangles: string[] = []
  for (let t = 0; t < corners.length; t += 3) {
    const [a, b, c] = [corners[t], corners[t + 1], corners[t + 2]]
    if (a !== b && b !== c && a !== c) {
      const selector = paint?.[t / 3]
      triangles.push(`<triangle v1="${a}" v2="${b}" v3="${c}"${selector ? ` paint_color="${escape(selector)}"` : ''}/>`)
    }
  }
  return {
    xml: `<mesh><vertices>${vertices.join('')}</vertices><triangles>${triangles.join('')}</triangles></mesh>`,
    height
  }
}

/** The files inside the .3mf, ready to zip. */
export function bambuProject({ version, application, meshes, plates, bed, settings }: Project3mf): Record<string, string> {
  const built = meshes.map((mesh) => meshXml(mesh.positions, mesh.paint))
  const copies = meshes.map(() => 0)
  const items: string[] = []
  let identity = 0

  const plateXml = plates.map((plate, p) => {
    const [originX, originY] = plateOrigin(p, plates.length, bed)
    const instances = plate.items.map(({ mesh, x, y, turned }) => {
      const turn = turned ? '0 1 0 -1 0 0 0 0 1' : '1 0 0 0 1 0 0 0 1'
      const at = [originX + x, originY + y, built[mesh].height / 2].map(number).join(' ')
      items.push(`<item objectid="${mesh + 1}" transform="${turn} ${at}" printable="1"/>`)
      return (
        '<model_instance>' +
        `<metadata key="object_id" value="${mesh + 1}"/>` +
        `<metadata key="instance_id" value="${copies[mesh]++}"/>` +
        `<metadata key="identify_id" value="${++identity}"/>` +
        '</model_instance>'
      )
    })
    return (
      '<plate>' +
      `<metadata key="plater_id" value="${p + 1}"/>` +
      `<metadata key="plater_name" value="${escape(plate.name)}"/>` +
      '<metadata key="locked" value="false"/>' +
      `${instances.join('\n')}</plate>`
    )
  })

  const objects = built.map(
    ({ xml }, i) => `<object id="${i + 1}" type="model">${xml}</object>`
  )
  const names = meshes.map(
    (mesh, i) =>
      `<object id="${i + 1}"><metadata key="name" value="${escape(mesh.name)}"/>` +
      `<metadata key="extruder" value="${mesh.extruder ?? 1}"/></object>`
  )

  return {
    '[Content_Types].xml':
      `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>' +
      '</Types>',
    '_rels/.rels':
      `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      '<Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>' +
      '</Relationships>',
    '3D/3dmodel.model':
      `${XML}<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:BambuStudio="http://schemas.bambulab.com/package/2021">` +
      `<metadata name="Application">${escape(application ?? `BambuStudio-${version}`)}</metadata>` +
      '<metadata name="BambuStudio:3mfVersion">1</metadata>' +
      `<resources>${objects.join('\n')}</resources><build>${items.join('\n')}</build></model>`,
    'Metadata/model_settings.config': `${XML}<config>${names.join('\n')}${plateXml.join('\n')}</config>`,
    'Metadata/project_settings.config': JSON.stringify(settings, null, 1)
  }
}
