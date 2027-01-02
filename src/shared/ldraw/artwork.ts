/** Reads opaque vector ink separately from the part's inherited base material. */
import type { InkTriangle } from './paint'
import { applyMatrix, compose } from './shell'
import { findFile, partKey, type LdrawSource } from './source'

interface Ink {
  rgb: string
  name: string
  unsupported: boolean
}

const IDENTITY = [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]
const EPSILON = 1e-6

function determinant([, , , a, b, c, d, e, f, g, h, i]: number[]): number {
  return a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g)
}

/** Every corner must share one coordinate after all placements have been applied. */
function axisAligned(points: number[]): boolean {
  return [0, 1, 2].some((axis) => {
    for (let corner = 3; corner < points.length; corner += 3) {
      if (Math.abs(points[corner + axis] - points[axis]) > EPSILON) return false
    }
    return true
  })
}

export function createArtworkReader(source: LdrawSource): (ldrawId: string) => InkTriangle[] {
  let palette: Map<string, Ink> | undefined
  const text = new Map<string, string>()
  const read = (key: string): string => {
    if (!source.has(key)) throw new Error(`Artwork is missing library file ${key}.`)
    let found = text.get(key)
    if (found === undefined) {
      found = source.read(key).replace(/^\uFEFF/, '')
      text.set(key, found)
    }
    return found
  }

  function colors(): Map<string, Ink> {
    if (palette) return palette
    const found = new Map<string, Ink>()
    for (const line of read('ldconfig.ldr').split(/\r?\n/)) {
      const definition = /^\s*0\s+!COLOUR\s+(.+?)\s+CODE\s+(\d+)\s+VALUE\s+#([\da-f]{6})\b(.*)$/i.exec(line)
      if (!definition) continue
      const [, name, code, rgb, material] = definition
      const alpha = /\bALPHA\s+(\d+)/i.exec(material)
      found.set(String(Number(code)), {
        rgb: rgb.toUpperCase(),
        name: name.replace(/_/g, ' '),
        unsupported: (alpha !== null && Number(alpha[1]) !== 255) ||
          /\b(CHROME|PEARLESCENT|RUBBER|MATTE_METALLIC|METAL|MATERIAL|LUMINANCE)\b/i.test(material)
      })
    }
    palette = found
    return found
  }

  function color(code: string, inherited: Ink | null, key: string): Ink | null {
    if (code === '16') return inherited
    if (code === '24') return null
    const ink = colors().get(code)
    if (!ink) throw new Error(`Artwork uses unknown or unsupported LDraw color ${code} in ${key}.`)
    if (ink.unsupported) throw new Error(`Artwork uses unsupported non-solid color ${ink.name} in ${key}.`)
    return ink
  }

  return (ldrawId) => {
    const ink: InkTriangle[] = []
    const active = new Set<string>()

    function visit(key: string, matrix: number[], inherited: Ink | null, reverse: boolean): void {
      if (active.has(key) || active.size > 32) throw new Error(`Artwork has a recursive reference in ${key}.`)
      active.add(key)
      let clockwise = false
      let invertNext = false
      for (const line of read(key).split(/\r?\n/)) {
        const fields = line.trim().split(/\s+/)
        const type = fields[0]
        if (!line.trim()) continue
        if (type === '0') {
          const directive = fields[1]?.toUpperCase()
          if (directive === '!TEXMAP' || directive === '!:') {
            throw new Error(`Artwork uses unsupported TEXMAP textures in ${key}.`)
          }
          if (directive === '!COLOUR') throw new Error(`Artwork uses unsupported local color definitions in ${key}.`)
          if (directive === 'BFC') {
            if (fields.includes('INVERTNEXT')) invertNext = true
            else if (fields.includes('CW')) clockwise = true
            else if (fields.includes('CCW') || fields.includes('CERTIFY')) clockwise = false
          }
          continue
        }
        // Ordinary and conditional edges are not ink surfaces.
        if (type === '2' || type === '5') continue
        if (type !== '1' && type !== '3' && type !== '4') {
          throw new Error(`Artwork uses unsupported LDraw line type ${type} in ${key}.`)
        }
        const count = type === '3' ? 11 : type === '4' ? 14 : 15
        if (fields.length < count) throw new Error(`Artwork has an incomplete type ${type} line in ${key}.`)
        if (fields[1] === '24') continue
        const material = color(fields[1], inherited, key)
        if (type === '1') {
          const reference = fields.slice(14).join(' ')
          const childKey = findFile(source, reference)
          if (!childKey) throw new Error(`Artwork is missing ${reference}, used by ${key}.`)
          const placement = fields.slice(2, 14).map(Number)
          if (!placement.every(Number.isFinite)) {
            throw new Error(`Artwork has an invalid placement in ${key}.`)
          }
          visit(childKey, compose(matrix, placement), material,
            reverse !== (invertNext !== (determinant(placement) < 0)))
          invertNext = false
          continue
        }
        if (!material) continue
        const points = fields.slice(2, count).map(Number)
        if (!points.every(Number.isFinite)) throw new Error(`Artwork has invalid coordinates in ${key}.`)
        const placed: number[] = []
        for (let k = 0; k < points.length; k += 3) {
          placed.push(...applyMatrix(matrix, points[k], points[k + 1], points[k + 2]))
        }
        if (!axisAligned(placed)) throw new Error(`Artwork has a non-axis-aligned colored face in ${key}.`)
        const triangle = (a: number, b: number, c: number): void => {
          const corners = reverse !== clockwise ? [a, c, b] : [a, b, c]
          const xyz = corners.flatMap((corner) => placed.slice(corner * 3, corner * 3 + 3))
          const u = xyz.slice(3, 6).map((value, axis) => value - xyz[axis])
          const v = xyz.slice(6, 9).map((value, axis) => value - xyz[axis])
          const area = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0])
          if (area < EPSILON) throw new Error(`Artwork has a degenerate colored face in ${key}.`)
          ink.push({ xyz, rgb: material.rgb, name: material.name })
        }
        triangle(0, 1, 2)
        if (type === '4') triangle(0, 2, 3)
      }
      active.delete(key)
    }

    visit(partKey(ldrawId), IDENTITY, null, false)
    return ink
  }
}
