import { ZONE, type PartMesh } from '../types'
import { findFile, partKey, type LdrawSource } from './source'

const MM_PER_LDU = 0.4

/** A file flattened into its own coordinates: 9 numbers per triangle, 6 per edge. */
interface Flat {
  triangles: number[]
  zones: number[]
  edges: number[]
}

function primitiveZone(reference: string): number {
  const name = reference.toLowerCase().split(/[\\/]/).pop()!
  if (/^stud[34](?!\d)/.test(name)) return ZONE.tube
  if (name.startsWith('stud')) return ZONE.stud
  return ZONE.other
}

/** Applies an LDraw type 1 line's transform: x y z then a 3x3 matrix by rows. */
function transform(out: number[], points: number[], m: number[]): void {
  const [x, y, z, a, b, c, d, e, f, g, h, i] = m
  for (let k = 0; k < points.length; k += 3) {
    const px = points[k]
    const py = points[k + 1]
    const pz = points[k + 2]
    out.push(a * px + b * py + c * pz + x, d * px + e * py + f * pz + y, g * px + h * py + i * pz + z)
  }
}

export function createMeshBuilder(source: LdrawSource) {
  const cache = new Map<string, Flat>()

  function flatten(key: string, depth = 0): Flat {
    const cached = cache.get(key)
    if (cached) return cached
    if (depth > 32) throw new Error(`${key} refers to itself`)

    const flat: Flat = { triangles: [], zones: [], edges: [] }
    for (const line of source.read(key).split('\n')) {
      const fields = line.trim().split(/\s+/)
      const type = fields[0]
      if (type === '1' && fields.length >= 15) {
        const reference = fields.slice(14).join(' ')
        const childKey = findFile(source, reference)
        if (!childKey) throw new Error(`The library is missing ${reference}, used by ${key}`)
        const child = flatten(childKey, depth + 1)
        const matrix = fields.slice(2, 14).map(Number)
        const zone = primitiveZone(reference)
        transform(flat.triangles, child.triangles, matrix)
        transform(flat.edges, child.edges, matrix)
        for (const childZone of child.zones) flat.zones.push(zone || childZone)
      } else if (type === '2' && fields.length >= 8) {
        flat.edges.push(...fields.slice(2, 8).map(Number))
      } else if (type === '3' && fields.length >= 11) {
        flat.triangles.push(...fields.slice(2, 11).map(Number))
        flat.zones.push(ZONE.other)
      } else if (type === '4' && fields.length >= 14) {
        const p = fields.slice(2, 14).map(Number)
        flat.triangles.push(...p.slice(0, 9), ...p.slice(0, 3), ...p.slice(6, 12))
        flat.zones.push(ZONE.other, ZONE.other)
      }
    }
    cache.set(key, flat)
    return flat
  }

  /**
   * The raw render mesh of a part, for display only: it isn't repaired or
   * fit-adjusted. LDraw's -Y up becomes Y up by turning half way around X,
   * which doesn't mirror.
   */
  function build(ldrawId: string): PartMesh {
    const flat = flatten(partKey(ldrawId))
    const min = [Infinity, Infinity, Infinity]
    const max = [-Infinity, -Infinity, -Infinity]
    flat.triangles.forEach((value, index) => {
      min[index % 3] = Math.min(min[index % 3], value)
      max[index % 3] = Math.max(max[index % 3], value)
    })

    const place = (points: number[]): Float32Array => {
      const out = new Float32Array(points.length)
      for (let k = 0; k < points.length; k += 3) {
        out[k] = (points[k] - (min[0] + max[0]) / 2) * MM_PER_LDU
        out[k + 1] = ((min[1] + max[1]) / 2 - points[k + 1]) * MM_PER_LDU
        out[k + 2] = ((min[2] + max[2]) / 2 - points[k + 2]) * MM_PER_LDU
      }
      return out
    }

    const zones = Uint8Array.from(flat.zones)
    const t = flat.triangles
    const onSide = (start: number, axis: 0 | 2): boolean =>
      [min[axis], max[axis]].some((edge) =>
        [0, 3, 6].every((corner) => Math.abs(t[start + corner + axis] - edge) < 0.05)
      )

    // Flat faces that aren't studs or tubes are walls when they stand upright
    zones.forEach((zone, triangle) => {
      if (zone !== ZONE.other) return
      const s = triangle * 9
      const u = [t[s + 3] - t[s], t[s + 4] - t[s + 1], t[s + 5] - t[s + 2]]
      const v = [t[s + 6] - t[s], t[s + 7] - t[s + 1], t[s + 8] - t[s + 2]]
      const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
      const length = Math.hypot(...normal)
      if (length === 0 || Math.abs(normal[1]) / length > 0.05) return
      zones[triangle] = onSide(s, 0) || onSide(s, 2) ? ZONE.outer : ZONE.inner
    })

    const span = (axis: number): number => (flat.triangles.length ? (max[axis] - min[axis]) * MM_PER_LDU : 0)

    return {
      positions: place(flat.triangles),
      zones,
      edges: place(flat.edges),
      size: [span(0), span(2), span(1)]
    }
  }

  return { build }
}
