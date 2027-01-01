/**
 * The 3003 fit test: two of each brick, one pair for every fit being tried,
 * each marked on its front. The bricks are the very solids that get exported,
 * so what's chosen here carries over to every part.
 */
import type { Manifold, ManifoldToplevel } from 'manifold-3d'
import { share } from './heal'

export interface TestBrick {
  /** Made of C, L, T, 1, 2 and 3 */
  label: string
  /** Triangle corners in millimetres, Z up */
  positions: ArrayLike<number>
}

const SPACING = 19
/** The two of a pair sit this far either side of the middle */
const ROW = 10.5

// Characters are drawn from bars, like a calculator display, in millimetres
const WIDTH = 3
const HEIGHT = 5
const BAR = 0.8
const DEPTH = 0.5
const GAP = 1.2

/** [left, bottom, right, top] */
const bars = {
  top: [0, HEIGHT - BAR, WIDTH, HEIGHT],
  middle: [0, (HEIGHT - BAR) / 2, WIDTH, (HEIGHT + BAR) / 2],
  bottom: [0, 0, WIDTH, BAR],
  upperLeft: [0, HEIGHT / 2, BAR, HEIGHT],
  lowerLeft: [0, 0, BAR, HEIGHT / 2],
  upperRight: [WIDTH - BAR, HEIGHT / 2, WIDTH, HEIGHT],
  lowerRight: [WIDTH - BAR, 0, WIDTH, HEIGHT / 2],
  stem: [(WIDTH - BAR) / 2, 0, (WIDTH + BAR) / 2, HEIGHT]
}

const characters: Record<string, (keyof typeof bars)[]> = {
  C: ['top', 'upperLeft', 'lowerLeft', 'bottom'],
  L: ['upperLeft', 'lowerLeft', 'bottom'],
  T: ['top', 'stem'],
  1: ['upperRight', 'lowerRight'],
  2: ['top', 'upperRight', 'middle', 'lowerLeft', 'bottom'],
  3: ['top', 'upperRight', 'middle', 'lowerRight', 'bottom']
}

/** Every brick on the bed: columns in the order given, pairs front and back. */
export function testCard(wasm: ManifoldToplevel, bricks: TestBrick[]): Float32Array {
  const made: Manifold[] = []
  const keep = (solid: Manifold): Manifold => {
    made.push(solid)
    return solid
  }
  try {
    const marked = bricks.map(({ label, positions }) => {
      const { vertices, triangles } = share(positions)
      const brick = keep(
        new wasm.Manifold(
          new wasm.Mesh({
            numProp: 3,
            vertProperties: Float32Array.from(vertices),
            triVerts: Uint32Array.from(triangles)
          })
        )
      )
      const { min, max } = brick.boundingBox()
      const width = label.length * (WIDTH + GAP) - GAP
      const left = (min[0] + max[0] - width) / 2
      // Middle of the wall, which is the brick's height less its studs
      const bottom = min[2] + (9.6 - HEIGHT) / 2
      const cuts = [...label].flatMap((character, i) =>
        characters[character].map((name) => {
          const [x0, z0, x1, z1] = bars[name]
          const bar = keep(wasm.Manifold.cube([x1 - x0, 2 * DEPTH, z1 - z0]))
          return keep(bar.translate([left + i * (WIDTH + GAP) + x0, min[1] - DEPTH, bottom + z0]))
        })
      )
      const cut = keep(brick.subtract(keep(wasm.Manifold.union(cuts))))
      return keep(cut.translate([-(min[0] + max[0]) / 2, -(min[1] + max[1]) / 2, -min[2]]))
    })

    const placed = marked.flatMap((brick, i) => {
      const x = (i - (marked.length - 1) / 2) * SPACING
      return [-ROW, ROW].map((y) => keep(brick.translate([x, y, 0])))
    })
    const mesh = keep(wasm.Manifold.union(placed)).getMesh()
    const positions = new Float32Array(mesh.triVerts.length * 3)
    mesh.triVerts.forEach((vertex, corner) => {
      for (let k = 0; k < 3; k++) positions[corner * 3 + k] = mesh.vertProperties[vertex * mesh.numProp + k]
    })
    return positions
  } finally {
    for (const solid of made) solid.delete()
  }
}
