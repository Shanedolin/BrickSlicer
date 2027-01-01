/**
 * Turns a triangle soup into a closed, consistently wound surface: weld, stitch
 * T-junctions, drop internal faces and cap holes.
 */

export interface Indexed {
  vertices: number[]
  triangles: number[]
}

/** Given polygon loops (outer counter-clockwise, holes clockwise), returns vertex index triples. */
export type Triangulate = (loops: [number, number][][]) => number[][]

const TOLERANCE = 0.01

/** Joins triangles that use exactly the same point, without moving anything. */
export function share(soup: ArrayLike<number>): Indexed {
  const index = new Map<string, number>()
  const vertices: number[] = []
  const triangles: number[] = []
  for (let k = 0; k < soup.length; k += 3) {
    const key = `${soup[k]} ${soup[k + 1]} ${soup[k + 2]}`
    let found = index.get(key)
    if (found === undefined) {
      found = vertices.length / 3
      vertices.push(soup[k], soup[k + 1], soup[k + 2])
      index.set(key, found)
    }
    triangles.push(found)
  }
  return { vertices, triangles }
}

export function weld(soup: number[]): Indexed {
  const vertices: number[] = []
  const cells = new Map<string, number[]>()
  const cell = (v: number): number => Math.floor(v / (TOLERANCE * 4))

  function index(x: number, y: number, z: number): number {
    const cx = cell(x)
    const cy = cell(y)
    const cz = cell(z)
    for (let i = cx - 1; i <= cx + 1; i++) {
      for (let j = cy - 1; j <= cy + 1; j++) {
        for (let k = cz - 1; k <= cz + 1; k++) {
          for (const v of cells.get(`${i},${j},${k}`) ?? []) {
            if (
              Math.abs(vertices[v * 3] - x) < TOLERANCE &&
              Math.abs(vertices[v * 3 + 1] - y) < TOLERANCE &&
              Math.abs(vertices[v * 3 + 2] - z) < TOLERANCE
            )
              return v
          }
        }
      }
    }
    const added = vertices.length / 3
    vertices.push(x, y, z)
    const key = `${cx},${cy},${cz}`
    const list = cells.get(key)
    if (list) list.push(added)
    else cells.set(key, [added])
    return added
  }

  const triangles: number[] = []
  for (let t = 0; t < soup.length; t += 9) {
    const a = index(soup[t], soup[t + 1], soup[t + 2])
    const b = index(soup[t + 3], soup[t + 4], soup[t + 5])
    const c = index(soup[t + 6], soup[t + 7], soup[t + 8])
    if (a !== b && b !== c && a !== c) triangles.push(a, b, c)
  }
  return { vertices, triangles }
}

/** Directed edges that have no partner running the other way. */
export function openEdges(triangles: number[]): [number, number, number][] {
  const count = new Map<string, number>()
  for (let t = 0; t < triangles.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const key = `${triangles[t + e]},${triangles[t + ((e + 1) % 3)]}`
      count.set(key, (count.get(key) ?? 0) + 1)
    }
  }
  const open: [number, number, number][] = []
  const used = new Map<string, number>()
  for (let t = 0; t < triangles.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = triangles[t + e]
      const b = triangles[t + ((e + 1) % 3)]
      const key = `${a},${b}`
      const seen = used.get(key) ?? 0
      used.set(key, seen + 1)
      if (seen >= (count.get(`${b},${a}`) ?? 0)) open.push([a, b, t])
    }
  }
  return open
}

/** Splits any edge that has another surface's vertex sitting partway along it. */
export function stitchTJunctions({ vertices, triangles }: Indexed): void {
  const at = (v: number, axis: number): number => vertices[v * 3 + axis]

  for (let pass = 0; pass < 200; pass++) {
    const open = openEdges(triangles)
    const loose = [...new Set(open.flatMap(([a, b]) => [a, b]))]
    const split = new Set<number>()

    for (const [a, b, t] of open) {
      if (split.has(t)) continue
      const d = [0, 1, 2].map((axis) => at(b, axis) - at(a, axis))
      const lengthSq = d[0] * d[0] + d[1] * d[1] + d[2] * d[2]
      if (lengthSq === 0) continue

      const middle = loose.find((v) => {
        if (v === a || v === b) return false
        const p = [0, 1, 2].map((axis) => at(v, axis) - at(a, axis))
        const along = (p[0] * d[0] + p[1] * d[1] + p[2] * d[2]) / lengthSq
        if (along <= 0.0005 || along >= 0.9995) return false
        return Math.hypot(p[0] - along * d[0], p[1] - along * d[1], p[2] - along * d[2]) < TOLERANCE
      })
      if (middle === undefined) continue

      const corners = [triangles[t], triangles[t + 1], triangles[t + 2]]
      const c = corners.find((v) => v !== a && v !== b)!
      triangles[t] = a
      triangles[t + 1] = middle
      triangles[t + 2] = c
      triangles.push(middle, b, c)
      split.add(t)
    }
    if (split.size === 0) return
  }
}

/** Two faces back to back cancel out; identical faces collapse to one. */
export function removeDuplicateFaces(mesh: Indexed): void {
  const faces = new Map<string, { net: number; corners: number[] }>()
  for (let t = 0; t < mesh.triangles.length; t += 3) {
    let corners = mesh.triangles.slice(t, t + 3)
    if (corners[0] === corners[1] || corners[1] === corners[2] || corners[0] === corners[2]) continue
    const low = corners.indexOf(Math.min(...corners))
    corners = [corners[low], corners[(low + 1) % 3], corners[(low + 2) % 3]]
    const forward = corners[1] < corners[2]
    if (!forward) corners = [corners[0], corners[2], corners[1]]
    const key = corners.join()
    const face = faces.get(key) ?? { net: 0, corners }
    face.net += forward ? 1 : -1
    faces.set(key, face)
  }
  mesh.triangles = []
  for (const { net, corners } of faces.values()) {
    if (net === 0) continue
    if (net > 0) mesh.triangles.push(...corners)
    else mesh.triangles.push(corners[0], corners[2], corners[1])
  }
}

/** Fills the remaining holes, treating loops that share a plane as one face with holes. */
export function capHoles(mesh: Indexed, triangulate: Triangulate): void {
  // The cap runs each open edge backwards
  const next = new Map<number, number[]>()
  for (const [a, b] of openEdges(mesh.triangles)) {
    const list = next.get(b)
    if (list) list.push(a)
    else next.set(b, [a])
  }

  const loops: number[][] = []
  for (const start of next.keys()) {
    while (next.get(start)?.length) {
      const loop = [start]
      let v = next.get(start)!.pop()!
      while (v !== start) {
        // A loop that doubles back on itself is split off where it closes
        const seen = loop.indexOf(v)
        if (seen >= 0) loops.push(loop.splice(seen))
        loop.push(v)
        const step = next.get(v)?.pop()
        if (step === undefined) break
        v = step
      }
      if (v === start && loop.length >= 3) loops.push(loop)
    }
  }

  const point = (v: number): number[] => mesh.vertices.slice(v * 3, v * 3 + 3)
  const dot = (a: number[], b: number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  const cross = (a: number[], b: number[]): number[] => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0]
  ]
  const unit = (a: number[]): number[] => {
    const length = Math.hypot(...a) || 1
    return a.map((v) => v / length)
  }

  const described = loops
    .filter((loop) => loop.length >= 3)
    .map((loop) => {
      // Newell's method: the loop's area vector
      const area = [0, 0, 0]
      loop.forEach((v, i) => {
        const c = cross(point(v), point(loop[(i + 1) % loop.length]))
        area[0] += c[0]
        area[1] += c[1]
        area[2] += c[2]
      })
      const normal = unit(area)
      const origin = point(loop[0])
      const flat = loop.every((v) => Math.abs(dot(normal, point(v).map((x, k) => x - origin[k]))) < 0.05)
      return { loop, normal, origin, flat, size: Math.hypot(...area) }
    })
    .sort((a, b) => b.size - a.size)

  const done = new Set<number>()
  described.forEach((outer, i) => {
    if (done.has(i)) return
    done.add(i)

    if (!outer.flat) {
      // Fan from the middle for a hole that isn't flat
      const middle = mesh.vertices.length / 3
      for (let axis = 0; axis < 3; axis++) {
        mesh.vertices.push(outer.loop.reduce((sum, v) => sum + point(v)[axis], 0) / outer.loop.length)
      }
      outer.loop.forEach((v, k) =>
        mesh.triangles.push(v, outer.loop[(k + 1) % outer.loop.length], middle)
      )
      return
    }

    const group = [outer.loop]
    described.forEach((other, j) => {
      if (done.has(j) || !other.flat) return
      const offset = dot(outer.normal, other.origin.map((x, k) => x - outer.origin[k]))
      if (Math.abs(dot(outer.normal, other.normal)) > 0.999 && Math.abs(offset) < 0.05) {
        group.push(other.loop)
        done.add(j)
      }
    })

    const helper = Math.abs(outer.normal[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]
    const u = unit(cross(helper, outer.normal))
    const w = cross(outer.normal, u)
    const flatLoops = group.map((loop) =>
      loop.map((v) => [dot(u, point(v)), dot(w, point(v))] as [number, number])
    )
    const all = group.flat()
    for (const [a, b, c] of triangulate(flatLoops)) mesh.triangles.push(all[a], all[b], all[c])
  })
}

export function signedVolume({ vertices, triangles }: Indexed, only?: number[]): number {
  let volume = 0
  const faces = only ?? Array.from({ length: triangles.length / 3 }, (_, i) => i)
  for (const face of faces) {
    const [a, b, c] = [0, 1, 2].map((k) => triangles[face * 3 + k] * 3)
    volume +=
      vertices[a] * (vertices[b + 1] * vertices[c + 2] - vertices[b + 2] * vertices[c + 1]) -
      vertices[a + 1] * (vertices[b] * vertices[c + 2] - vertices[b + 2] * vertices[c]) +
      vertices[a + 2] * (vertices[b] * vertices[c + 1] - vertices[b + 1] * vertices[c])
  }
  return volume / 6
}

export const isClosed = (mesh: Indexed): boolean => openEdges(mesh.triangles).length === 0

/**
 * Makes neighbouring triangles agree on which way is out, for files that aren't
 * BFC certified. Each connected piece is then turned to have positive volume.
 */
export function orientConsistently(mesh: Indexed): void {
  const { triangles } = mesh
  const edges = new Map<string, number[]>()
  const key = (a: number, b: number): string => (a < b ? `${a},${b}` : `${b},${a}`)
  for (let t = 0; t < triangles.length / 3; t++) {
    for (let e = 0; e < 3; e++) {
      const k = key(triangles[t * 3 + e], triangles[t * 3 + ((e + 1) % 3)])
      const list = edges.get(k)
      if (list) list.push(t)
      else edges.set(k, [t])
    }
  }

  const visited = new Uint8Array(triangles.length / 3)
  const flip = (t: number): void => {
    const second = triangles[t * 3 + 1]
    triangles[t * 3 + 1] = triangles[t * 3 + 2]
    triangles[t * 3 + 2] = second
  }
  const runs = (t: number, a: number, b: number): boolean =>
    [0, 1, 2].some((e) => triangles[t * 3 + e] === a && triangles[t * 3 + ((e + 1) % 3)] === b)

  for (let seed = 0; seed < visited.length; seed++) {
    if (visited[seed]) continue
    visited[seed] = 1
    const piece = [seed]
    for (let i = 0; i < piece.length; i++) {
      const t = piece[i]
      for (let e = 0; e < 3; e++) {
        const a = triangles[t * 3 + e]
        const b = triangles[t * 3 + ((e + 1) % 3)]
        const shared = edges.get(key(a, b))!
        if (shared.length !== 2) continue
        const other = shared[0] === t ? shared[1] : shared[0]
        if (visited[other]) continue
        visited[other] = 1
        if (runs(other, a, b)) flip(other)
        piece.push(other)
      }
    }
    if (signedVolume(mesh, piece) < 0) piece.forEach(flip)
  }
}
