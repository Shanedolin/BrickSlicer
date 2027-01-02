/** A flat printed face in the same LDraw coordinate frame as the fitted solid. */
export type InkTriangle = { xyz: number[]; rgb: string; name: string }

type Point = [number, number]
type Triangle = [Point, Point, Point]
type Ink = { triangle: Triangle; axis: number; plane: number; rgb: string; name: string; bounds: number[] }
type Tree = Ink | null | { children: Tree[] }

const PLANE_TOLERANCE = 0.03 // LDU; wall-gap compensation belongs to the caller
const BORDER_MM = 0.14
const MAX_DEPTH = 14
const MAX_NODES = 2_000_000
const EPS = 1e-10

const cross = (a: Point, b: Point, c: Point): number =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
const area = (points: Point[]): number => {
  let sum = 0
  for (let i = 1; i + 1 < points.length; i++) sum += cross(points[0], points[i], points[i + 1])
  return Math.abs(sum) / 2
}
const bounds = (points: Point[]): number[] => [
  Math.min(...points.map(p => p[0])), Math.min(...points.map(p => p[1])),
  Math.max(...points.map(p => p[0])), Math.max(...points.map(p => p[1]))
]
const overlaps = (a: number[], b: number[]): boolean =>
  a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1]
const midpoint = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
const contains = (t: Triangle, p: Point): boolean => {
  const sign = cross(t[0], t[1], t[2]) < 0 ? -1 : 1
  return t.every((a, i) => sign * cross(a, t[(i + 1) % 3], p) >= -EPS)
}

/** Exact convex clipping avoids subdividing distant or merely touching ink. */
function intersection(subject: Triangle, clip: Triangle): Point[] {
  let polygon: Point[] = subject
  const sign = cross(clip[0], clip[1], clip[2]) < 0 ? -1 : 1
  for (let edge = 0; edge < 3 && polygon.length; edge++) {
    const a = clip[edge], b = clip[(edge + 1) % 3], result: Point[] = []
    let previous = polygon[polygon.length - 1]
    let previousDistance = sign * cross(a, b, previous)
    for (const point of polygon) {
      const distance = sign * cross(a, b, point)
      if ((distance >= 0) !== (previousDistance >= 0)) {
        const fraction = previousDistance / (previousDistance - distance)
        result.push([
          previous[0] + fraction * (point[0] - previous[0]),
          previous[1] + fraction * (point[1] - previous[1])
        ])
      }
      if (distance >= 0) result.push(point)
      previous = point
      previousDistance = distance
    }
    polygon = result
  }
  return polygon
}

function planar(xyz: ArrayLike<number>): { axis: number; plane: number; triangle: Triangle } | null {
  for (let axis = 0; axis < 3; axis++) {
    const values = [xyz[axis], xyz[axis + 3], xyz[axis + 6]]
    if (Math.max(...values) - Math.min(...values) > PLANE_TOLERANCE) continue
    const axes = [0, 1, 2].filter(a => a !== axis)
    const triangle = [0, 3, 6].map(i => [xyz[i + axes[0]], xyz[i + axes[1]]]) as Triangle
    if (area(triangle) <= EPS) continue
    return { axis, plane: (values[0] + values[1] + values[2]) / 3, triangle }
  }
  return null
}

/**
 * Paints an existing solid without changing its topology. Artwork later in the
 * list owns overlapping regions. Boundary leaves have at most 0.14 mm edges at
 * the requested output scale; the interior of a flat color stays one leaf.
 * Empty strings mean wholly inherited base color, while nested base leaves are
 * state 0. Children follow Orca's native quarter-triangle winding/order.
 */
export function paintFaces(
  positions: Float32Array,
  artwork: InkTriangle[],
  slotFor: (rgb: string, name: string) => number,
  scale: number
): string[] {
  if (!positions.length || positions.length % 9 || !positions.every(Number.isFinite)) {
    throw new Error('Printed artwork requires valid solid triangle positions.')
  }
  if (!Number.isFinite(scale) || scale <= 0) throw new Error('Printed artwork requires a positive output scale.')
  if (!artwork.length) throw new Error('Printed artwork is missing; cannot export this printed part without its design.')
  const inks: Ink[] = []
  for (const ink of artwork) {
    if (!/^[0-9a-f]{6}$/i.test(ink.rgb) || ink.xyz.length !== 9 || !ink.xyz.every(Number.isFinite)) {
      throw new Error('Printed artwork contains invalid triangle coordinates or RGB colors.')
    }
    const plane = planar(ink.xyz)
    if (plane) inks.push({ ...plane, rgb: ink.rgb.toUpperCase(), name: ink.name, bounds: bounds(plane.triangle) })
  }
  if (!inks.length) throw new Error('Printed artwork has no supported planar XY, YZ or XZ faces.')
  const byAxis = [0, 1, 2].map(axis => inks.filter(ink => ink.axis === axis))
  const edgeLdu = BORDER_MM / (0.4 * scale / 100)
  let nodes = 0, painted = false

  const build = (t: Triangle, candidates: Ink[], depth: number): Tree => {
    if (++nodes > MAX_NODES) throw new Error('Printed artwork exceeds the bounded paint-tree capacity.')
    const box = bounds(t)
    const hits = candidates.filter(ink => overlaps(box, ink.bounds) && area(intersection(t, ink.triangle)) > EPS)
    if (!hits.length) return null
    // A later covering triangle hides every earlier piece. Any later pieces
    // of that same color also leave the whole cell uniform.
    for (let i = hits.length - 1; i >= 0; i--) {
      if (t.every(p => contains(hits[i].triangle, p))) {
        if (hits.slice(i + 1).every(ink => ink.rgb === hits[i].rgb)) return hits[i]
        break
      }
    }
    const edge = Math.max(...t.map((a, i) => Math.hypot(a[0] - t[(i + 1) % 3][0], a[1] - t[(i + 1) % 3][1])))
    if (edge <= edgeLdu) {
      const center: Point = [(t[0][0] + t[1][0] + t[2][0]) / 3, (t[0][1] + t[1][1] + t[2][1]) / 3]
      // Preserve sub-cell details instead of silently dropping narrow ink.
      return hits.findLast(ink => contains(ink.triangle, center)) ?? hits[hits.length - 1]
    }
    if (depth >= MAX_DEPTH) throw new Error('Printed artwork needs more paint-tree depth at this output scale.')
    const [a, b, c] = t, ab = midpoint(a, b), bc = midpoint(b, c), ca = midpoint(c, a)
    const children = ([[a, ab, ca], [ab, b, bc], [bc, c, ca], [ab, bc, ca]] as Triangle[])
      .map(child => build(child, hits, depth + 1))
    // Do not collapse boundary approximations into a larger painted leaf:
    // four touched subcells do not prove the parent is wholly covered.
    return children.every(child => child === null) ? null : { children }
  }

  // Build/prune before allocating slots: hidden, off-solid or unsupported ink
  // must not introduce unused entries into the exported filament table.
  const trees: Tree[] = []
  for (let i = 0; i < positions.length; i += 9) {
    const plane = planar(positions.subarray(i, i + 9))
    const candidates = plane ? byAxis[plane.axis].filter(ink => Math.abs(ink.plane - plane.plane) <= PLANE_TOLERANCE) : []
    trees.push(plane && candidates.length ? build(plane.triangle, candidates, 0) : null)
  }
  const slots = new Map<string, number>()
  const encode = (tree: Tree): string => {
    if (!tree) return '0'
    if ('children' in tree) return tree.children.map(encode).join('') + '3'
    painted = true
    let slot = slots.get(tree.rgb)
    if (slot === undefined) {
      slot = slotFor(tree.rgb, tree.name)
      if (!Number.isInteger(slot) || slot < 1 || slot > 255) throw new Error('Printed artwork filament slots must be between 1 and 255.')
      slots.set(tree.rgb, slot)
    }
    if (slot === 1) return '4'
    if (slot === 2) return '8'
    return ((slot - 3) % 15).toString(16).toUpperCase() + 'F'.repeat(Math.floor((slot - 3) / 15)) + 'C'
  }
  const result = trees.map(tree => tree === null ? '' : encode(tree))
  if (!painted) throw new Error('Printed artwork does not overlap a coplanar surface of the fitted solid.')
  return result
}
