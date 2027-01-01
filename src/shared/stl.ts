import type { PartMesh } from './types'

const UNREADABLE = "That file isn't a readable STL."

/** Reads a binary or ASCII STL into triangle corners, 9 numbers per triangle. */
export function parseStl(bytes: Uint8Array): Float32Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const count = bytes.length >= 84 ? view.getUint32(80, true) : -1
  let positions: number[] = []

  // Checked first, because a binary file's header may also start with "solid"
  if (count >= 0 && bytes.length === 84 + count * 50) {
    for (let triangle = 0; triangle < count; triangle++) {
      const start = 84 + triangle * 50 + 12
      for (let value = 0; value < 9; value++) positions.push(view.getFloat32(start + value * 4, true))
    }
  } else {
    const text = new TextDecoder().decode(bytes)
    if (!text.trimStart().startsWith('solid')) throw new Error(UNREADABLE)
    positions = [...text.matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)].flatMap((m) => [
      Number(m[1]),
      Number(m[2]),
      Number(m[3])
    ])
  }

  if (positions.length === 0 || positions.length % 9 || !positions.every(Number.isFinite)) {
    throw new Error(UNREADABLE)
  }
  return Float32Array.from(positions)
}

/** Writes a binary STL from triangle corners, 9 numbers per triangle. */
export function writeStl(positions: ArrayLike<number>): Uint8Array {
  const count = positions.length / 9
  const bytes = new Uint8Array(84 + count * 50)
  const view = new DataView(bytes.buffer)
  view.setUint32(80, count, true)
  for (let t = 0; t < count; t++) {
    const p = (k: number): number => positions[t * 9 + k]
    const u = [p(3) - p(0), p(4) - p(1), p(5) - p(2)]
    const v = [p(6) - p(0), p(7) - p(1), p(8) - p(2)]
    const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const length = Math.hypot(...normal) || 1
    const start = 84 + t * 50
    normal.forEach((value, i) => view.setFloat32(start + i * 4, value / length, true))
    for (let k = 0; k < 9; k++) view.setFloat32(start + 12 + k * 4, p(k), true)
  }
  return bytes
}

/**
 * Slicer STLs are millimetres with Z up. The viewer uses Y up, so this turns a
 * quarter around X (no mirroring) and centres the part.
 */
export function stlMesh(bytes: Uint8Array): PartMesh {
  const raw = parseStl(bytes)
  const positions = new Float32Array(raw.length)
  for (let k = 0; k < raw.length; k += 3) {
    positions[k] = raw[k]
    positions[k + 1] = raw[k + 2]
    positions[k + 2] = -raw[k + 1]
  }

  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  positions.forEach((value, index) => {
    min[index % 3] = Math.min(min[index % 3], value)
    max[index % 3] = Math.max(max[index % 3], value)
  })
  positions.forEach((value, index) => {
    positions[index] = value - (min[index % 3] + max[index % 3]) / 2
  })

  return {
    positions,
    zones: new Uint8Array(raw.length / 9),
    edges: new Float32Array(0),
    size: [max[0] - min[0], max[2] - min[2], max[1] - min[1]]
  }
}
