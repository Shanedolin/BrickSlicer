import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DirectionalLight,
  AmbientLight,
  DoubleSide,
  EdgesGeometry,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshStandardMaterial,
  Object3D
} from 'three'
import { ZONE, type ColorInfo, type PartMesh } from '../../../shared/types'

export const ZONE_STYLES = [
  { zone: ZONE.stud, label: 'Studs', color: '#e5484d' },
  { zone: ZONE.outer, label: 'Outer walls', color: '#8ea3c4' },
  { zone: ZONE.inner, label: 'Inner walls', color: '#f2b705' },
  { zone: ZONE.tube, label: 'Underside tubes', color: '#30a46c' }
]
const UNZONED = '#cfd6de'

const lightness = (color: Color): number => 0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b

/** Black is lifted to charcoal on screen, or it disappears into a dark background. */
function displayColor(rgb: string): Color {
  const color = new Color(`#${rgb}`)
  return lightness(color) < 0.02 ? color.lerp(new Color('#48505a'), 0.7) : color
}

/** Dark parts get light edges so their shape still shows. */
function edgeColor(rgb: string): Color {
  const color = new Color(`#${rgb}`)
  return lightness(color) < 0.04 ? new Color('#8b96a3') : color.multiplyScalar(0.45)
}

/** The surfaces and edge lines of a part, colored by fit zone or in one part color. */
export function partObject(mesh: PartMesh, color: ColorInfo, zones: boolean): Object3D {
  const byZone = new Map(ZONE_STYLES.map((style) => [style.zone as number, new Color(style.color)]))
  const plain = zones ? new Color(UNZONED) : displayColor(color.rgb)

  const colors = new Float32Array(mesh.positions.length)
  mesh.zones.forEach((zone, triangle) => {
    const c = (zones && byZone.get(zone)) || plain
    for (let corner = 0; corner < 3; corner++) c.toArray(colors, triangle * 9 + corner * 3)
  })

  const surface = new BufferGeometry()
  surface.setAttribute('position', new BufferAttribute(mesh.positions, 3))
  surface.setAttribute('color', new BufferAttribute(colors, 3))
  // An STL has no edge lines, so draw its sharp creases
  let lines = new BufferGeometry()
  if (mesh.edges.length) lines.setAttribute('position', new BufferAttribute(mesh.edges, 3))
  else lines = new EdgesGeometry(surface, 30)

  const object = new Object3D()
  object.add(
    new Mesh(
      surface,
      new MeshStandardMaterial({
        vertexColors: true,
        flatShading: true,
        roughness: 0.65,
        // Both sides, because winding isn't corrected until the part is repaired
        side: DoubleSide,
        transparent: color.isTrans && !zones,
        opacity: color.isTrans && !zones ? 0.5 : 1,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1
      })
    ),
    new LineSegments(
      lines,
      new LineBasicMaterial({ color: zones ? new Color('#39424c') : edgeColor(color.rgb) })
    )
  )
  return object
}

export function disposeObject(object: Object3D): void {
  object.traverse((child) => {
    if (child instanceof Mesh || child instanceof LineSegments) {
      child.geometry.dispose()
      ;(child.material as MeshStandardMaterial).dispose()
    }
  })
}

export function lights(): Object3D[] {
  const key = new DirectionalLight('#ffffff', 1.7)
  key.position.set(2, 5, 3)
  const fill = new DirectionalLight('#ffffff', 0.8)
  fill.position.set(-4, -3, 1)
  return [new AmbientLight('#ffffff', 1.1), key, fill]
}
