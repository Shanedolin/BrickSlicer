import { findFile, partKey, type LdrawSource } from './source'

/** A stud or underside tube: which primitive, and where (x y z then a 3x3 matrix by rows). */
export interface Placement {
  name: string
  matrix: number[]
  /** Its triangles must be turned around to face outward once placed */
  reverse: boolean
}

/** A part split for printing: its body surface, with studs and tubes listed separately. */
export interface PartShell {
  /** 9 numbers per triangle in LDraw units, wound outward where the files are BFC certified */
  triangles: number[]
  studs: Placement[]
}

const baseName = (reference: string): string => reference.toLowerCase().split(/[\\/]/).pop()!.trim()

export const isStudPrimitive = (reference: string): boolean => {
  const name = baseName(reference)
  return name.startsWith('stud') && !name.startsWith('stud-logo')
}

function determinant([, , , a, b, c, d, e, f, g, h, i]: number[]): number {
  return a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g)
}

export function applyMatrix(m: number[], x: number, y: number, z: number): [number, number, number] {
  return [
    m[3] * x + m[4] * y + m[5] * z + m[0],
    m[6] * x + m[7] * y + m[8] * z + m[1],
    m[9] * x + m[10] * y + m[11] * z + m[2]
  ]
}

/** The transform that applies `inner` and then `outer`. */
export function compose(outer: number[], inner: number[]): number[] {
  const out = [...applyMatrix(outer, inner[0], inner[1], inner[2])] as number[]
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      let sum = 0
      for (let k = 0; k < 3; k++) sum += outer[3 + row * 3 + k] * inner[3 + k * 3 + col]
      out.push(sum)
    }
  }
  return out
}

function pushTriangle(out: number[], p: number[], a: number, b: number, c: number, reverse: boolean): void {
  for (const corner of reverse ? [a, c, b] : [a, b, c]) {
    out.push(p[corner * 3], p[corner * 3 + 1], p[corner * 3 + 2])
  }
}

/** Appends triangles moved by a placement, keeping them facing outward. */
export function placeTriangles(out: number[], triangles: number[], matrix: number[], reverse: boolean): void {
  for (let t = 0; t < triangles.length; t += 9) {
    const points: number[] = []
    for (let k = t; k < t + 9; k += 3) {
      points.push(...applyMatrix(matrix, triangles[k], triangles[k + 1], triangles[k + 2]))
    }
    pushTriangle(out, points, 0, 1, 2, reverse)
  }
}

export function createShellBuilder(source: LdrawSource) {
  const cache = new Map<string, PartShell>()

  function flatten(key: string, depth = 0): PartShell {
    const cached = cache.get(key)
    if (cached) return cached
    if (depth > 32) throw new Error(`${key} refers to itself`)

    const shell: PartShell = { triangles: [], studs: [] }
    // A stud built from smaller studs stays whole; only studs on a part are split off
    const splitStuds = !isStudPrimitive(key)
    let clockwise = false
    let invertNext = false

    for (const line of source.read(key).split('\n')) {
      const fields = line.trim().split(/\s+/)
      const type = fields[0]

      if (type === '0' && fields[1] === 'BFC') {
        const words = fields.slice(2)
        if (words.includes('INVERTNEXT')) invertNext = true
        else if (words.includes('CW')) clockwise = true
        else if (words.includes('CCW') || words.includes('CERTIFY')) clockwise = false
      } else if (type === '1' && fields.length >= 15) {
        const reference = fields.slice(14).join(' ')
        const childKey = findFile(source, reference)
        if (!childKey) throw new Error(`The library is missing ${reference}, used by ${key}`)
        const matrix = fields.slice(2, 14).map(Number)
        // Mirroring a child turns it inside out, so it's turned back
        const reverse = invertNext !== determinant(matrix) < 0
        invertNext = false

        if (splitStuds && isStudPrimitive(reference)) {
          shell.studs.push({ name: baseName(reference), matrix, reverse })
          continue
        }
        const child = flatten(childKey, depth + 1)
        placeTriangles(shell.triangles, child.triangles, matrix, reverse)
        for (const stud of child.studs) {
          shell.studs.push({
            name: stud.name,
            matrix: compose(matrix, stud.matrix),
            reverse: stud.reverse !== reverse
          })
        }
      } else if (type === '3' && fields.length >= 11) {
        pushTriangle(shell.triangles, fields.slice(2, 11).map(Number), 0, 1, 2, clockwise)
      } else if (type === '4' && fields.length >= 14) {
        const points = fields.slice(2, 14).map(Number)
        pushTriangle(shell.triangles, points, 0, 1, 2, clockwise)
        pushTriangle(shell.triangles, points, 0, 2, 3, clockwise)
      }
    }

    cache.set(key, shell)
    return shell
  }

  return {
    part: (ldrawId: string): PartShell => flatten(partKey(ldrawId)),
    /** A primitive such as "stud2.dat" by itself, in its own coordinates. */
    primitive: (name: string): PartShell => flatten(findFile(source, name)!)
  }
}
