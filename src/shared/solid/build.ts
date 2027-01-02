import type { Manifold, ManifoldToplevel } from 'manifold-3d'
import { NOMINAL_FIT, PIN_DIAMETER, STUD_DIAMETER, TUBE_DIAMETER, type Fit } from '../fit'
import { applyMatrix, placeTriangles, type PartShell, type Placement } from '../ldraw/shell'
import {
  capHoles,
  isClosed,
  openEdges,
  orientConsistently,
  removeDuplicateFaces,
  signedVolume,
  stitchTJunctions,
  weld,
  type Indexed
} from './heal'

export const MM_PER_LDU = 0.4

/** Enough sides to print as a circle; LDraw's own 16 would measure 0.1 mm small across the flats. */
export const SEGMENTS = 64

/** How far a stud or tube is sunk into the surface it stands on, so the union is clean. */
const SINK = 0.02

/** Half the stud spacing in LDraw units. Walls that meet a neighbour lie on this grid. */
const HALF_PITCH = 10

/** Tubes and pins under a part, as opposed to studs that other parts push onto. */
const isUnderside = (name: string): boolean => /^stud(3|4|23)(?!\d)/.test(name)

const radiusOf = (diameter: number): number => diameter / 2 / MM_PER_LDU

/**
 * The radius of the face that grips, as LDraw draws it. Open tubes and square
 * holes have none: a stud goes into them, and the stud carries the fit.
 */
function grippingRadius(name: string): number | null {
  if (/^stud(4o|23(?!\d))/.test(name)) return null
  if (/^stud4(?!\d)/.test(name)) return radiusOf(TUBE_DIAMETER)
  if (/^stud3(?!\d)/.test(name)) return radiusOf(PIN_DIAMETER)
  return radiusOf(STUD_DIAMETER)
}

/**
 * A round boss along the primitive's axis: LDraw studs stand from y = 0 to y = -4.
 * A radius of 0 for the bore makes it solid.
 */
export function boss(outer: number, bore: number): number[] {
  const soup: number[] = []
  const ring = (radius: number, y: number, k: number): number[] => {
    const angle = (k / SEGMENTS) * Math.PI * 2
    return [radius * Math.cos(angle), y, radius * Math.sin(angle)]
  }
  const quad = (a: number[], b: number[], c: number[], d: number[]): void => {
    soup.push(...a, ...b, ...c, ...a, ...c, ...d)
  }
  const bottom = SINK
  const top = -4
  for (let k = 0; k < SEGMENTS; k++) {
    const n = k + 1
    quad(ring(outer, bottom, k), ring(outer, bottom, n), ring(outer, top, n), ring(outer, top, k))
    if (bore > 0) {
      quad(ring(bore, bottom, n), ring(bore, bottom, k), ring(bore, top, k), ring(bore, top, n))
      quad(ring(outer, top, k), ring(outer, top, n), ring(bore, top, n), ring(bore, top, k))
      quad(ring(bore, bottom, k), ring(bore, bottom, n), ring(outer, bottom, n), ring(outer, bottom, k))
    } else {
      soup.push(0, top, 0, ...ring(outer, top, k), ...ring(outer, top, n))
      soup.push(0, bottom, 0, ...ring(outer, bottom, n), ...ring(outer, bottom, k))
    }
  }
  return soup
}

/**
 * The common studs, tubes and pins, rebuilt as true circles. `grow` is what the
 * fit adds to their radius, in LDraw units.
 */
function standardBoss(name: string, grow: number): number[] | null {
  const stud = radiusOf(STUD_DIAMETER) + grow
  switch (name) {
    case 'stud.dat':
      return boss(stud, 0)
    case 'stud2.dat':
    case 'stud2a.dat':
      return boss(stud, 4)
    case 'stud3.dat':
    case 'stud3a.dat':
      return boss(radiusOf(PIN_DIAMETER) + grow, 0)
    case 'stud4.dat':
    case 'stud4a.dat':
      return boss(radiusOf(TUBE_DIAMETER) + grow, 6)
    default:
      return null
  }
}

/** An unusual stud or tube keeps its LDraw shape, with its gripping face moved to the fitted size. */
function resizeBoss(name: string, triangles: number[], grow: number): number[] {
  const radius = grippingRadius(name)
  if (radius === null) return triangles
  const out = [...triangles]
  for (let k = 0; k < out.length; k += 3) {
    if (Math.abs(Math.hypot(out[k], out[k + 2]) - radius) < 0.05) {
      out[k] *= (radius + grow) / radius
      out[k + 2] *= (radius + grow) / radius
    }
  }
  return out
}

export interface WallMove {
  axis: number
  value: number
  shift: number
}

/** Apply the same fit adjustment to the solid and its printed artwork. */
export function moveWalls(soup: number[], moved: WallMove[]): void {
  for (let k = 0; k < soup.length; k += 3) {
    for (const { axis, value, shift } of moved) {
      if (Math.abs(soup[k + axis] - value) < 0.01) soup[k + axis] += shift
    }
  }
}

/** Pull the flat outer walls inward and return the planes that moved. */
function insetWalls(soup: number[], gap: number): WallMove[] {
  const moved: WallMove[] = []
  if (gap <= 0) return moved
  for (const axis of [0, 2]) {
    let min = Infinity
    let max = -Infinity
    for (let k = axis; k < soup.length; k += 3) {
      min = Math.min(min, soup[k])
      max = Math.max(max, soup[k])
    }
    for (const [value, shift] of [
      [min, gap],
      [max, -gap]
    ]) {
      // Only faces on the stud grid meet a neighbour; a tire's sides don't
      if (Math.abs(value / HALF_PITCH - Math.round(value / HALF_PITCH)) > 0.001) continue
      // Round parts only touch the edge at a point, so they're left alone
      let isWall = false
      for (let t = 0; t < soup.length && !isWall; t += 9) {
        isWall = [0, 3, 6].every((corner) => Math.abs(soup[t + corner + axis] - value) < 0.01)
      }
      if (isWall) moved.push({ axis, value, shift })
    }
  }
  moveWalls(soup, moved)
  return moved
}

export interface Solid {
  /** LDraw planes shifted during fitting, also used to register printed artwork. */
  wallMoves: WallMove[]
  /** Triangle corners in LDraw units, 9 numbers per triangle */
  positions: Float32Array
  /** Cubic LDraw units */
  volume: number
  /** More than one means something is floating loose */
  pieces: number
  /** Whether studs point up, so the part should print the way it's built */
  hasTopStuds: boolean
  /** Which way each stud and tube points, in LDraw coordinates */
  axes: number[][]
}

/** A stud on top (as opposed to a tube underneath) whose axis points up, which is -Y in LDraw. */
function isTopStud({ name, matrix }: Placement): boolean {
  if (isUnderside(name)) return false
  const axis = [matrix[4], matrix[7], matrix[10]]
  return axis[1] / Math.hypot(...axis) > 0.9
}

export function createSolidBuilder(
  wasm: ManifoldToplevel,
  primitive: (name: string) => PartShell
) {
  const { Manifold, Mesh, triangulate } = wasm

  // Manifold's objects live in WebAssembly memory and have to be freed by hand
  let made: Manifold[] = []
  const keep = (solid: Manifold): Manifold => {
    made.push(solid)
    return solid
  }

  function toManifold(mesh: Indexed): Manifold {
    const gl = new Mesh({
      numProp: 3,
      vertProperties: Float32Array.from(mesh.vertices),
      triVerts: Uint32Array.from(mesh.triangles)
    })
    gl.merge()
    return keep(new Manifold(gl))
  }

  /** Closes a welded surface and hands it to Manifold, which rejects anything not watertight. */
  function close(mesh: Indexed): Manifold {
    stitchTJunctions(mesh)
    removeDuplicateFaces(mesh)
    if (!isClosed(mesh)) {
      capHoles(mesh, (loops) => triangulate(loops))
      stitchTJunctions(mesh)
    }
    if (!isClosed(mesh) || signedVolume(mesh) < 0) orientConsistently(mesh)
    return toManifold(mesh)
  }

  /** The points along a surface's open rim. */
  function rim(soup: number[]): number[][] {
    const mesh = weld(soup)
    stitchTJunctions(mesh)
    removeDuplicateFaces(mesh)
    const open = new Set(openEdges(mesh.triangles).flatMap(([a, b]) => [a, b]))
    return [...open].map((v) => mesh.vertices.slice(v * 3, v * 3 + 3))
  }

  const rims = new Map<string, number[][]>()

  /**
   * Some "stud" primitives are really walls of the part, such as the inside of a
   * round brick. They're the ones whose rim lines up with a hole in the body.
   */
  function isWall(stud: Placement, holes: Set<string>): boolean {
    let points = rims.get(stud.name)
    if (!points) {
      points = rim(primitive(stud.name).triangles)
      rims.set(stud.name, points)
    }
    const matched = points.filter((p) => holes.has(cell(applyMatrix(stud.matrix, p[0], p[1], p[2]))))
    return points.length > 0 && matched.length >= points.length / 2
  }

  const cell = (p: number[]): string => p.map((v) => Math.round(v * 20)).join()

  function studSolid(stud: Placement, grow: number): Manifold {
    // Anything that isn't a standard stud or tube is closed off underneath
    const local = standardBoss(stud.name, grow) ?? resizeBoss(stud.name, primitive(stud.name).triangles, grow)
    const soup: number[] = []
    placeTriangles(soup, local, stud.matrix, stud.reverse)
    return close(weld(soup))
  }

  /** A scale factor that makes touching surfaces overlap by a fraction of a micron. */
  function grow(piece: Manifold): Manifold {
    const { min, max } = piece.boundingBox()
    const center = [0, 1, 2].map((a) => (min[a] + max[a]) / 2) as [number, number, number]
    const factor = [0, 1, 2].map((a) => 1 + SINK / Math.max(max[a] - min[a], 1)) as [number, number, number]
    const moved = keep(piece.translate([-center[0], -center[1], -center[2]]))
    return keep(keep(moved.scale(factor)).translate(center))
  }

  /** Ribs, ridges and sleeves that only rest against each other are fused together. */
  function fuse(solid: Manifold): Manifold {
    const pieces = solid.decompose().map(keep)
    // A negative piece is a sealed hollow, which mustn't be filled in
    if (pieces.length < 2 || pieces.some((piece) => piece.volume() < 0)) return solid
    pieces.sort((a, b) => b.volume() - a.volume())
    return keep(Manifold.union([pieces[0], ...pieces.slice(1).map(grow)]))
  }

  function assemble(shell: PartShell, fit: Fit): Solid {
    const grow = fit.grip / 2 / MM_PER_LDU
    const holes = new Set(rim(shell.triangles).map(cell))
    const body = [...shell.triangles]
    const bosses: Placement[] = []
    for (const stud of shell.studs) {
      if (holes.size && isWall(stud, holes)) {
        // An underside shape that's part of the wall has to keep meeting it
        const triangles = primitive(stud.name).triangles
        const fitted = isUnderside(stud.name) ? triangles : resizeBoss(stud.name, triangles, grow)
        placeTriangles(body, fitted, stud.matrix, stud.reverse)
      } else {
        bosses.push(stud)
      }
    }

    const moved = insetWalls(body, fit.wallGap / MM_PER_LDU)
    const pieces = bosses.map((stud) => {
      // A stud standing on a side wall moves in with it
      const matrix = [...stud.matrix]
      for (const { axis, value, shift } of moved) {
        if (Math.abs(matrix[axis] - value) < 0.05) matrix[axis] += shift
      }
      return studSolid({ ...stud, matrix }, grow)
    })
    if (body.length) pieces.unshift(fuse(close(weld(body))))
    const solid = fuse(keep(Manifold.union(pieces)))
    if (solid.isEmpty() || solid.volume() <= 0) throw new Error('The result is empty')

    const mesh = solid.getMesh()
    const positions = new Float32Array(mesh.triVerts.length * 3)
    mesh.triVerts.forEach((vertex, corner) => {
      for (let k = 0; k < 3; k++) positions[corner * 3 + k] = mesh.vertProperties[vertex * mesh.numProp + k]
    })
    return {
      positions,
      wallMoves: moved,
      volume: solid.volume(),
      pieces: solid.decompose().map(keep).length,
      hasTopStuds: shell.studs.some(isTopStud),
      axes: shell.studs.map(({ matrix }) => {
        const axis = [matrix[4], matrix[7], matrix[10]]
        const length = Math.hypot(...axis) || 1
        return axis.map((v) => v / length)
      })
    }
  }

  /** One watertight solid for the part. Throws if it can't make one. */
  function build(shell: PartShell, fit: Fit = NOMINAL_FIT): Solid {
    try {
      return assemble(shell, fit)
    } finally {
      for (const solid of made) solid.delete()
      made = []
    }
  }

  return { build }
}
