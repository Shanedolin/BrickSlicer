/** Print orientation. Everything here is millimetres with Z up, as a slicer sees it. */

/** A 3x3 rotation by rows */
export type Rotation = number[]

export const UPRIGHT: Rotation = [1, 0, 0, 0, 1, 0, 0, 0, 1]

const quarter = {
  x: [1, 0, 0, 0, 0, -1, 0, 1, 0],
  y: [0, 0, 1, 0, 1, 0, -1, 0, 0],
  z: [0, -1, 0, 1, 0, 0, 0, 0, 1]
}

export type Axis = keyof typeof quarter

const multiply = (a: Rotation, b: Rotation): Rotation =>
  a.map((_, i) => {
    const row = Math.floor(i / 3)
    const col = i % 3
    return a[row * 3] * b[col] + a[row * 3 + 1] * b[3 + col] + a[row * 3 + 2] * b[6 + col]
  })

/** A quarter turn on top of the current orientation. */
export const turn = (rotation: Rotation, axis: Axis): Rotation => multiply(quarter[axis], rotation)

/** The six ways a part can sit flat: upright first, then upside down, then on each side. */
export const RESTING: Rotation[] = [
  UPRIGHT,
  turn(turn(UPRIGHT, 'x'), 'x'),
  turn(UPRIGHT, 'x'),
  turn(turn(turn(UPRIGHT, 'x'), 'x'), 'x'),
  turn(UPRIGHT, 'y'),
  turn(turn(turn(UPRIGHT, 'y'), 'y'), 'y')
]

export function rotate(positions: ArrayLike<number>, m: Rotation, scale = 1): Float32Array {
  const out = new Float32Array(positions.length)
  for (let k = 0; k < positions.length; k += 3) {
    const x = positions[k]
    const y = positions[k + 1]
    const z = positions[k + 2]
    out[k] = (m[0] * x + m[1] * y + m[2] * z) * scale
    out[k + 1] = (m[3] * x + m[4] * y + m[5] * z) * scale
    out[k + 2] = (m[6] * x + m[7] * y + m[8] * z) * scale
  }
  return out
}

function bounds(positions: ArrayLike<number>): { min: number[]; max: number[] } {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < positions.length; i++) {
    min[i % 3] = Math.min(min[i % 3], positions[i])
    max[i % 3] = Math.max(max[i % 3], positions[i])
  }
  return { min, max }
}

/** Centres the part and rests it on the bed (z = 0). */
export function onBed(positions: Float32Array): { positions: Float32Array; size: [number, number, number] } {
  const { min, max } = bounds(positions)
  const shift = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, min[2]]
  return {
    positions: positions.map((value, i) => value - shift[i % 3]),
    size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]]
  }
}

/** Area that would print over thin air, and area touching the bed. */
function footing(positions: Float32Array): { overhang: number; bed: number } {
  const floor = bounds(positions).min[2]
  let overhang = 0
  let bed = 0
  for (let t = 0; t < positions.length; t += 9) {
    const u = [0, 1, 2].map((a) => positions[t + 3 + a] - positions[t + a])
    const v = [0, 1, 2].map((a) => positions[t + 6 + a] - positions[t + a])
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const length = Math.hypot(...n)
    // Only faces tipped more than 45 degrees downward need holding up
    if (length === 0 || n[2] / length > -0.7) continue
    const touching = [2, 5, 8].every((z) => positions[t + z] < floor + 0.05)
    if (touching) bed += length / 2
    else overhang += length / 2
  }
  return { overhang, bed }
}

/** Square millimetres of bed contact below which a part would rock on an edge. */
const FOOTING = 2

/**
 * Studs print best pointing up, so parts with them on top stay as built.
 * Otherwise any studs and tubes are kept upright or upside down so they print
 * round, and the part lies with the least hanging in the air and the most on the
 * bed, which puts tiles face down. `axes` are the stud and tube directions.
 */
export function autoRotation(
  positions: ArrayLike<number>,
  hasTopStuds: boolean,
  axes: number[][] = []
): Rotation {
  if (hasTopStuds) return UPRIGHT

  const vertical = RESTING.map(
    (m) => axes.filter(([x, y, z]) => Math.abs(m[6] * x + m[7] * y + m[8] * z) > 0.9).length
  )
  const most = Math.max(...vertical)

  let best = UPRIGHT
  let bestScore = Infinity
  RESTING.forEach((rotation, i) => {
    if (vertical[i] < most) return
    const turned = rotate(positions, rotation)
    const { overhang, bed } = footing(turned)
    const { min, max } = bounds(turned)
    // With no real footing anywhere (a round belt, say), lie as low as possible
    const score = bed < FOOTING ? 1e9 + (max[2] - min[2]) : overhang - bed
    // A later choice has to be clearly better, so ties stay upright
    if (score < bestScore - 1) {
      best = rotation
      bestScore = score
    }
  })
  return best
}
