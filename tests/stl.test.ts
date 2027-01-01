import { describe, expect, it } from 'vitest'
import { parseStl, stlMesh } from '../src/shared/stl'

// One triangle: 10 wide on X, 20 deep on Y, 30 tall on Z
const CORNERS = [0, 0, 0, 10, 0, 0, 0, 20, 30]

function binaryStl(header = ''): Uint8Array {
  const bytes = new Uint8Array(84 + 50)
  bytes.set(new TextEncoder().encode(header))
  const view = new DataView(bytes.buffer)
  view.setUint32(80, 1, true)
  CORNERS.forEach((value, index) => view.setFloat32(96 + index * 4, value, true))
  return bytes
}

const asciiStl = new TextEncoder().encode(
  'solid part\n facet normal 0 0 1\n  outer loop\n   vertex 0 0 0\n   vertex 10 0 0\n   vertex 0 2.0e1 30\n  endloop\n endfacet\nendsolid part'
)

describe('STL reading', () => {
  it('reads binary and ASCII files, even a binary one that starts with "solid"', () => {
    for (const bytes of [binaryStl(), binaryStl('solid fake'), asciiStl]) {
      expect([...parseStl(bytes)]).toEqual(CORNERS)
    }
  })

  it('refuses anything else', () => {
    for (const bytes of [new TextEncoder().encode('hello'), new Uint8Array(200), binaryStl().slice(0, 100)]) {
      expect(() => parseStl(bytes)).toThrow(/readable STL/)
    }
  })

  it('stands a Z-up model upright in the viewer without mirroring it', () => {
    const mesh = stlMesh(asciiStl)
    expect(mesh.size).toEqual([10, 20, 30])
    // The third corner is highest (Y up) and farthest back (-Z)
    expect([...mesh.positions.slice(6)]).toEqual([-5, 15, -10])
    expect(mesh.zones).toHaveLength(1)
  })
})
