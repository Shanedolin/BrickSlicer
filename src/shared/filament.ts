import type { ColorInfo, Filament } from './types'

const TYPES = ['PLA Basic', 'PLA Matte', 'PLA Translucent']

interface BambuColor {
  fila_type: string
  fila_color_name: Record<string, string>
  fila_color: string[]
}

/** Reads Bambu Studio's filaments_color_codes.json, keeping solid single-color PLA. */
export function parseBambuColors(json: string): Filament[] {
  const raw = JSON.parse(json) as { data?: BambuColor[] } | BambuColor[]
  const entries = Array.isArray(raw) ? raw : (raw.data ?? [])
  const filaments = new Map<string, Filament>()
  for (const entry of entries) {
    if (!TYPES.includes(entry.fila_type) || entry.fila_color.length !== 1) continue
    const name = entry.fila_color_name.en
    const key = `${entry.fila_type}|${name}`
    filaments.set(key, { key, name, type: entry.fila_type, hex: entry.fila_color[0].slice(1, 7) })
  }
  return [...filaments.values()].sort((a, b) => a.key.localeCompare(b.key))
}

function toLab(hex: string): [number, number, number] {
  const [r, g, b] = [0, 2, 4].map((start) => {
    const c = parseInt(hex.slice(start, start + 2), 16) / 255
    return c > 0.04045 ? ((c + 0.055) / 1.055) ** 2.4 : c / 12.92
  })
  const f = (t: number): number => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047)
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b)
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883)
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
}

/** CIEDE2000: how different two colors look. 0 is identical. */
export function colorDistance(first: string, second: string): number {
  const [L1, a1, b1] = toLab(first)
  const [L2, a2, b2] = toLab(second)
  const rad = Math.PI / 180
  const pow7 = (c: number): number => Math.sqrt(c ** 7 / (c ** 7 + 25 ** 7))
  const G = 0.5 * (1 - pow7((Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2))
  const A1 = (1 + G) * a1
  const A2 = (1 + G) * a2
  const C1 = Math.hypot(A1, b1)
  const C2 = Math.hypot(A2, b2)
  const hue = (b: number, a: number): number => (Math.atan2(b, a) / rad + 360) % 360
  const h1 = hue(b1, A1)
  const h2 = hue(b2, A2)
  const gray = C1 * C2 === 0
  const dh = gray ? 0 : ((h2 - h1 + 540) % 360) - 180
  const dH = 2 * Math.sqrt(C1 * C2) * Math.sin((dh / 2) * rad)
  const L = (L1 + L2) / 2
  const C = (C1 + C2) / 2
  let h = h1 + h2
  if (!gray) h = Math.abs(h1 - h2) <= 180 ? h / 2 : h < 360 ? (h + 360) / 2 : (h - 360) / 2
  const T =
    1 -
    0.17 * Math.cos((h - 30) * rad) +
    0.24 * Math.cos(2 * h * rad) +
    0.32 * Math.cos((3 * h + 6) * rad) -
    0.2 * Math.cos((4 * h - 63) * rad)
  const sl = (L2 - L1) / (1 + (0.015 * (L - 50) ** 2) / Math.sqrt(20 + (L - 50) ** 2))
  const sc = (C2 - C1) / (1 + 0.045 * C)
  const sh = dH / (1 + 0.015 * C * T)
  const rt = -2 * pow7(C) * Math.sin(60 * Math.exp(-(((h - 275) / 25) ** 2)) * rad)
  return Math.sqrt(sl ** 2 + sc ** 2 + sh ** 2 + rt * sc * sh)
}

/**
 * Filaments for a LEGO color, closest first. Clear colors only get translucent
 * filament. Owned filaments are preferred when any of them suit the color.
 */
export function rankFilaments(color: ColorInfo, filaments: Filament[], owned: string[]): Filament[] {
  const suitable = filaments.filter((f) => (f.type === 'PLA Translucent') === color.isTrans)
  const mine = suitable.filter((f) => owned.includes(f.key))
  return (mine.length ? mine : suitable)
    .map((filament) => ({ filament, distance: colorDistance(color.rgb, filament.hex) }))
    .sort((a, b) => a.distance - b.distance)
    .map(({ filament }) => filament)
}
