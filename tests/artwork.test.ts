import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { openLibrary } from '../src/main/library'
import { createArtworkReader } from '../src/shared/ldraw/artwork'
import type { InkTriangle } from '../src/shared/ldraw/paint'
import { memorySource } from '../src/shared/ldraw/source'

const palette = [
  '0 !COLOUR Black CODE 0 VALUE #1b2a34 EDGE #808080',
  '0 !COLOUR Bright_Red CODE 4 VALUE #b40000 EDGE #333333',
  '0 !COLOUR Trans_Clear CODE 47 VALUE #FCFCFC EDGE #333333 ALPHA 128',
  '0 !COLOUR Chrome_Silver CODE 383 VALUE #E0E0E0 EDGE #333333 CHROME'
].join('\n')

const triangle = '3 4 0 0 0 1 0 0 0 0 1'
const reader = (body: string, files: Record<string, string> = {}) => createArtworkReader(memorySource({
  'ldconfig.ldr': palette,
  'parts/test.dat': body,
  ...files
}))

describe('planar vector artwork', () => {
  it('separates explicit ink from base material and ignores line/edge colors', () => {
    const read = reader([
      triangle,
      triangle.replace('3 4', '3 16'),
      triangle.replace('3 4', '3 24'),
      '2 999 0 0 0 1 1 1',
      '5 999 0 0 0 1 1 1 2 2 2 3 3 3'
    ].join('\n'))
    expect(read('test')).toEqual([{ xyz: [0, 0, 0, 1, 0, 0, 0, 0, 1], rgb: 'B40000', name: 'Bright Red' }])
  })

  it('splits a quad and resolves current color through nested placements', () => {
    const read = reader('1 0 10 20 30 2 0 0 0 2 0 0 0 2 s\\child.dat', {
      'parts/s/child.dat': '1 16 3 4 5 1 0 0 0 1 0 0 0 1 shape.dat',
      'p/shape.dat': '4 16 0 0 0 1 0 0 1 0 1 0 0 1'
    })
    expect(read('test')).toEqual([
      { xyz: [16, 28, 40, 18, 28, 40, 18, 28, 42], rgb: '1B2A34', name: 'Black' },
      { xyz: [16, 28, 40, 18, 28, 42, 16, 28, 42], rgb: '1B2A34', name: 'Black' }
    ])
  })

  it('lets an explicit nested color override an inherited ink color', () => {
    const read = reader('1 0 0 0 0 1 0 0 0 1 0 0 0 1 child.dat', {
      'parts/child.dat': `${triangle}\n${triangle.replace('3 4', '3 16')}`
    })
    expect(read('test').map(({ rgb }) => rgb)).toEqual(['B40000', '1B2A34'])
  })

  it('does not confuse separately placed copies with recursive references', () => {
    const read = reader([
      '1 16 0 0 0 1 0 0 0 1 0 0 0 1 child.dat',
      '1 16 5 0 0 1 0 0 0 1 0 0 0 1 child.dat'
    ].join('\n'), { 'parts/child.dat': triangle })
    expect(read('test').map(({ xyz }) => xyz[0])).toEqual([0, 5])
    const first = read('test')
    first[0].xyz[0] = 100
    expect(read('test')[0].xyz[0]).toBe(0)
  })

  it('supports rotations that leave the placed ink axis aligned', () => {
    const read = reader('1 16 0 0 -10 1 0 0 0 0 -1 0 1 0 child.dat', {
      'parts/child.dat': triangle
    })
    expect(read('test')[0].xyz).toEqual([0, 0, -10, 1, 0, -10, 0, -1, -10])
  })

  it('keeps BFC winding under reflection, CW and INVERTNEXT', () => {
    const read = reader('0 BFC INVERTNEXT\n1 16 0 0 0 -1 0 0 0 1 0 0 0 1 child.dat', {
      'parts/child.dat': `0 BFC CERTIFY CW\n${triangle}`
    })
    expect(read('test')[0].xyz).toEqual([0, 0, 0, 0, 0, 1, -1, 0, 0])
  })

  it('allows a flattened placement when its colored faces still have area', () => {
    const read = reader('1 16 0 0 0 1 0 0 0 0 0 0 0 1 child.dat', {
      'parts/child.dat': triangle
    })
    expect(read('test')).toHaveLength(1)
  })

  it('rejects texture directives in referenced files, including their fallback geometry', () => {
    const read = reader('1 16 0 0 0 1 0 0 0 1 0 0 0 1 child.dat', {
      'parts/child.dat': `0 !TEXMAP START PLANAR 0 0 0 1 0 0 0 1 0 image.png\n0 !TEXMAP FALLBACK\n${triangle}`
    })
    expect(() => read('test')).toThrow(/unsupported TEXMAP/)
  })

  it.each(['999', '0x2FF0000', '47', '383'])('rejects unsupported ink color %s', (color) => {
    expect(() => reader(triangle.replace('3 4', `3 ${color}`))('test')).toThrow(/color/)
  })

  it('rejects local palette overrides rather than silently taking a different RGB', () => {
    expect(() => reader(`0 !COLOUR Other CODE 4 VALUE #000000 EDGE #333333\n${triangle}`)('test'))
      .toThrow(/local color/)
  })

  it('rejects diagonal ink planes after the full placement transform', () => {
    const read = reader('1 16 0 0 0 1 0 0 0 1 0.5 0 0 1 child.dat', {
      'parts/child.dat': triangle
    })
    expect(() => read('test')).toThrow(/non-axis-aligned/)
  })

  it('rejects a nonplanar quad instead of treating its two halves as separate planes', () => {
    expect(() => reader('4 4 0 0 0 1 0 0 1 0 1 0 1 1')('test')).toThrow(/non-axis-aligned/)
  })

  it('rejects missing references, recursion and malformed ink', () => {
    expect(() => reader('1 16 0 0 0 1 0 0 0 1 0 0 0 1 absent.dat')('test')).toThrow(/missing/)
    expect(() => reader('1 16 0 0 0 1 0 0 0 1 0 0 0 1 test.dat')('test')).toThrow(/recursive/)
    expect(() => reader('3 4 0 0 0')('test')).toThrow(/incomplete/)
    expect(() => reader('3 4 0 0 0 1 0 0 nope 0 1')('test')).toThrow(/invalid coordinates/)
    expect(() => reader('3 4 0 0 0 1 0 0 2 0 0')('test')).toThrow(/degenerate/)
  })

  it('does not require a palette for an unpainted base, but requires it for explicit ink', () => {
    const read = createArtworkReader(memorySource({ 'parts/test.dat': triangle.replace('3 4', '3 16') }))
    expect(read('test')).toEqual([])
    expect(() => createArtworkReader(memorySource({ 'parts/test.dat': triangle }))('test')).toThrow(/ldconfig/)
  })
})

const libraryDir = join(__dirname, '..', 'resources', 'library')
const haveLibrary = ['complete.zip', 'ldrawunf.zip'].every((file) => existsSync(join(libraryDir, file)))

describe.skipIf(!haveLibrary)('artwork in the installed LDraw library', () => {
  let read: (id: string) => InkTriangle[]
  beforeAll(async () => {
    const source = await openLibrary(libraryDir)
    expect(source.has('ldconfig.ldr')).toBe(true)
    read = createArtworkReader(source)
  })

  it('reads the two-color side decoration on brick 3004p01', () => {
    const ink = read('3004p01')
    expect(ink.length).toBeGreaterThan(0)
    expect([...new Set(ink.map(({ rgb }) => rgb))].sort()).toEqual(['1B2A34', 'FAC80A'])
    expect(ink.every(({ xyz }) => [2, 5, 8].every((axis) => Math.abs(xyz[axis] + 10) < 1e-6))).toBe(true)
  })

  it('reads the two-color planar tile decoration on 3068bp01', () => {
    const ink = read('3068bp01')
    expect(ink.length).toBeGreaterThan(0)
    expect([...new Set(ink.map(({ rgb }) => rgb))].sort()).toEqual(['1B2A34', 'FAC80A'])
    expect(ink.every(({ xyz }) => [1, 4, 7].every((axis) => Math.abs(xyz[axis]) < 1e-6))).toBe(true)
  })
})
