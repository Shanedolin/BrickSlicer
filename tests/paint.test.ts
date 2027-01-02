import { describe, expect, it } from 'vitest'
import { paintFaces, type InkTriangle } from '../src/shared/ldraw/paint'

type Point = [number, number]
type Triangle = [Point, Point, Point]
type Leaf = { triangle: Triangle; slot: number }
const face = (points: number[], rgb = 'FF0000', name = 'Red'): InkTriangle => ({ xyz: points, rgb, name })
const triangle = [0, 0, 0, 20, 0, 0, 0, 20, 0]
const points = new Float32Array(triangle)
const red = face(triangle)
const half = face([0, 0, 0, 10, 0, 0, 0, 10, 0])
const total = (leaves: Leaf[], slot: number): number => leaves.filter(l => l.slot === slot).reduce((sum, { triangle: [a, b, c] }) =>
  sum + Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2, 0)

// Independent postfix reader. The matching iDither decoder is exercised by
// the integration scratch check; this keeps this repository's suite portable.
function leaves(encoded: string, root: Triangle = [[0, 0], [20, 0], [0, 20]]): Leaf[] {
  let at = encoded.length
  type Node = number | Node[]
  const read = (): Node => {
    const code = encoded[--at]
    if (code === '3') {
      const children: Node[] = []
      for (let i = 3; i >= 0; i--) children[i] = read()
      return children
    }
    if (code === '0') return 0
    if (code === '4') return 1
    if (code === '8') return 2
    if (code !== 'C') throw new Error('invalid tree')
    let slot = 3
    while (encoded[at - 1] === 'F') { at--; slot += 15 }
    return slot + parseInt(encoded[--at], 16)
  }
  const tree = read()
  expect(at).toBe(0)
  const result: Leaf[] = []
  const walk = (node: Node, t: Triangle): void => {
    if (typeof node === 'number') { result.push({ triangle: t, slot: node }); return }
    const mid = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
    const [a, b, c] = t, ab = mid(a, b), bc = mid(b, c), ca = mid(c, a)
    const children: Triangle[] = [[a, ab, ca], [ab, b, bc], [bc, c, ca], [ab, bc, ca]]
    children.forEach((child, i) => walk(node[i], child))
  }
  walk(tree, root)
  return result
}

describe('adaptive planar artwork paint', () => {
  it('leaves solid geometry unchanged and encodes uniform slots without subdivisions', () => {
    const before = points.slice()
    for (const [slot, code] of [[1, '4'], [2, '8'], [3, '0C'], [16, 'DC'], [17, 'EC'], [18, '0FC'], [255, 'CFFFFFFFFFFFFFFFFC']] as const) {
      const calls: string[] = []
      expect(paintFaces(points, [red], (rgb, name) => { calls.push(`${rgb}:${name}`); return slot }, 100)).toEqual([code])
      expect(calls).toEqual(['FF0000:Red'])
    }
    expect(points).toEqual(before)
  })

  it('uses native quarter winding, exact aligned regions, and inherited base leaves', () => {
    const result = paintFaces(points, [half], () => 2, 100)
    expect(result).toEqual(['80003'])
    const decoded = leaves(result[0])
    expect(total(decoded, 2)).toBe(50)
    expect(total(decoded, 0)).toBe(150)
    expect(decoded[0].triangle).toEqual([[0, 0], [10, 0], [0, 10]])
  })

  it('encodes all four quarter children in their native corner and center order', () => {
    const children = [
      [0, 0, 0, 10, 0, 0, 0, 10, 0],
      [10, 0, 0, 20, 0, 0, 10, 10, 0],
      [10, 10, 0, 0, 20, 0, 0, 10, 0],
      [10, 0, 0, 10, 10, 0, 0, 10, 0]
    ]
    const inks = children.map((xyz, i) => face(xyz, `00000${i + 1}`))
    const encoded = paintFaces(points, inks, rgb => parseInt(rgb, 16) + 1, 100)[0]
    expect(encoded).toBe('80C1C2C3')
    expect(leaves(encoded).map(leaf => leaf.slot)).toEqual([2, 3, 4, 5])
    for (const slot of [2, 3, 4, 5]) expect(total(leaves(encoded), slot)).toBe(50)
  })

  it('supports XY, YZ, XZ and reversed source/solid winding', () => {
    const maps = [(x: number, y: number) => [x, y, 0], (x: number, y: number) => [0, x, y], (x: number, y: number) => [x, 0, y]]
    for (const map of maps) {
      const solid = new Float32Array([[0, 0], [20, 0], [0, 20]].flatMap(([x, y]) => map(x, y)))
      const ink = face([[0, 0], [0, 10], [10, 0]].flatMap(([x, y]) => map(x, y)))
      expect(paintFaces(solid, [ink], () => 1, 100)).toEqual(['40003'])
      const reversed = new Float32Array([...solid.slice(0, 3), ...solid.slice(6, 9), ...solid.slice(3, 6)])
      expect(paintFaces(reversed, [ink], () => 1, 100)).toEqual(['40003'])
    }
  })

  it('requires near coplanarity, culls distant artwork and allocates only retained colors', () => {
    const translateZ = (ink: InkTriangle, z: number): InkTriangle => face(ink.xyz.map((v, i) => i % 3 === 2 ? z : v), ink.rgb, ink.name)
    const calls: string[] = []
    const distant = face(triangle.map((v, i) => i % 3 === 0 ? v + 100 : v), '00FF00')
    const result = paintFaces(new Float32Array([...triangle, ...triangle.map((v, i) => i % 3 === 2 ? v + 5 : v)]),
      [distant, translateZ(red, 0.02), translateZ(face(triangle, '0000FF'), 0.04)], rgb => { calls.push(rgb); return 1 }, 100)
    expect(result).toEqual(['4', ''])
    expect(calls).toEqual(['FF0000'])
    expect(() => paintFaces(points, [translateZ(red, 1)], () => 1, 100)).toThrow(/coplanar/)
  })

  it('lets later ink win and does not allocate hidden colors', () => {
    const calls: string[] = []
    expect(paintFaces(points, [red, face(triangle, '0000ff', 'Blue')], (rgb, name) => { calls.push(rgb + name); return 3 }, 100)).toEqual(['0C'])
    expect(calls).toEqual(['0000FFBlue'])
    const encoded = paintFaces(points, [red, face(half.xyz, '0000FF')], rgb => rgb === 'FF0000' ? 1 : 2, 100)[0]
    expect(encoded).toBe('84443')
    expect(total(leaves(encoded), 2)).toBe(50)
  })

  it('keeps narrow nonaligned details within 0.14 mm boundary cells at output scale', () => {
    const detail = face([3.9, 0.5, 0, 4.1, 0.5, 0, 4.1, 14, 0])
    for (const scale of [50, 100, 200]) {
      const encoded = paintFaces(points, [detail], () => 1, scale)[0]
      const painted = leaves(encoded).filter(leaf => leaf.slot === 1)
      expect(painted.length).toBeGreaterThan(0)
      for (const { triangle: t } of painted) {
        const inside = ([x, y]: Point): boolean => y >= 0.5 - 1e-9 && x <= 4.1 + 1e-9 && x >= 3.9 + (y - 0.5) * 0.2 / 13.5 - 1e-9
        if (t.every(inside)) continue // exact uniform interiors can stay coarse
        const edge = Math.max(...t.map((a, i) => Math.hypot(a[0] - t[(i + 1) % 3][0], a[1] - t[(i + 1) % 3][1])))
        expect(edge * 0.4 * scale / 100).toBeLessThanOrEqual(0.14 + 1e-9)
      }
      expect(total(painted, 1)).toBeGreaterThanOrEqual(1.35)
    }
  })

  it('handles many off-solid faces without adding slots or refining the solid', () => {
    const distant = Array.from({ length: 2000 }, (_, i) => face(triangle.map((v, k) => k % 3 === 0 ? v + 100 + i : v), '0000FF'))
    let calls = 0
    expect(paintFaces(points, [...distant, red], () => ++calls, 100)).toEqual(['4'])
    expect(calls).toBe(1)
  })

  it('rejects missing/unsupported artwork, invalid slots and invalid inputs explicitly', () => {
    expect(() => paintFaces(points, [], () => 1, 100)).toThrow(/missing/)
    expect(() => paintFaces(points, [face([0, 0, 0, 20, 0, 10, 0, 20, 10])], () => 1, 100)).toThrow(/supported planar/)
    expect(() => paintFaces(points, [face(triangle, '#FF0000')], () => 1, 100)).toThrow(/invalid/)
    for (const slot of [0, -1, 1.2, 256, NaN]) expect(() => paintFaces(points, [red], () => slot, 100)).toThrow(/1 and 255/)
    expect(() => paintFaces(new Float32Array([1]), [red], () => 1, 100)).toThrow(/positions/)
    expect(() => paintFaces(points, [red], () => 1, 0)).toThrow(/scale/)
  })
})
