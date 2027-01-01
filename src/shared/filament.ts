import type { ColorInfo, Filament, FilamentSettings } from './types'

const TYPES = ['PLA Basic', 'PLA Matte', 'PLA Translucent']

export const BRANDS = ['Bambu', 'Overture', 'SUNLU', 'eSUN']

interface BambuColor {
  fila_type: string
  fila_color_name: Record<string, string>
  fila_color: string[]
}

const byKey = (filaments: Map<string, Filament>): Filament[] =>
  [...filaments.values()].sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true }))

/** Reads Bambu Studio's filaments_color_codes.json, keeping solid single-color PLA. */
export function parseBambuColors(json: string): Filament[] {
  const raw = JSON.parse(json) as { data?: BambuColor[] } | BambuColor[]
  const entries = Array.isArray(raw) ? raw : (raw.data ?? [])
  const filaments = new Map<string, Filament>()
  for (const entry of entries) {
    if (!TYPES.includes(entry.fila_type) || entry.fila_color.length !== 1) continue
    const name = entry.fila_color_name.en
    const key = `${entry.fila_type}|${name}`
    const hex = entry.fila_color[0].slice(1, 7)
    filaments.set(key, { key, brand: 'Bambu', name, type: entry.fila_type, hex })
  }
  return byKey(filaments)
}

/** The parts of a SpoolmanDB entry that are kept */
export interface SpoolEntry {
  manufacturer: string
  material: string
  name: string
  diameter: number
  color_hex?: string | null
  color_hexes?: string[] | null
  finish?: string | null
  pattern?: string | null
  translucent?: boolean | null
  glow?: boolean | null
}

const SPOOL_BRANDS: Record<string, string> = { Overture: 'Overture', Sunlu: 'SUNLU', eSun: 'eSUN' }

/** Effects, blends and special formulas that aren't plain PLA, PLA+ or matte */
const NOT_PLAIN =
  /silk|marble|wood|carbon|rainbow|sparkl|shimmer|glow|transparent|translucent|clear|luminous|metal|magic|galaxy|chameleon|lightweight|high speed|\+hs\b|\brock\b/i

const titleCase = (name: string): string =>
  name.replace(/\b(?!RGB\b)([A-Z])([A-Z]+)\b/g, (_, first: string, rest: string) => first + rest.toLowerCase())

/** Overture, SUNLU and eSUN colors: plain PLA, PLA+ and matte only. */
export function parseSpoolColors(json: string): Filament[] {
  const filaments = new Map<string, Filament>()
  for (const entry of JSON.parse(json) as SpoolEntry[]) {
    const brand = SPOOL_BRANDS[entry.manufacturer]
    const { material, color_hex: hex } = entry
    if (!brand || (material !== 'PLA' && material !== 'PLA+') || entry.diameter !== 1.75) continue
    if (!hex || entry.color_hexes || entry.pattern || entry.translucent || entry.glow) continue
    if (NOT_PLAIN.test(entry.name)) continue
    const matte = entry.finish === 'matte' || /\bmatte\b/i.test(entry.name)
    const type = matte ? 'PLA Matte' : material
    const name = titleCase(entry.name.replace(/\bmatte\b/i, '').trim())
    const key = `${brand}|${type}|${name}`
    if (!filaments.has(key)) filaments.set(key, { key, brand, name, type, hex: hex.toUpperCase() })
  }
  return byKey(filaments)
}

/** Bambu Studio's print presets for other brands; anything else prints as generic PLA */
const PRESETS: Record<string, Record<string, string>> = {
  Overture: { PLA: 'Overture PLA', 'PLA Matte': 'Overture Matte PLA' },
  SUNLU: { 'PLA+': 'SUNLU PLA+', 'PLA Matte': 'SUNLU PLA Matte' },
  eSUN: { 'PLA+': 'eSUN PLA+' }
}

/** Preset names to look for in Bambu Studio for a filament, best first. */
export function presetNames({ brand, type, name }: Pick<Filament, 'brand' | 'type' | 'name'>): string[] {
  if (brand === 'Bambu') return [`Bambu ${type}`]
  const own = brand === 'SUNLU' && name.startsWith('2.0 ') ? 'SUNLU PLA+ 2.0' : PRESETS[brand]?.[type]
  return own ? [own, 'Generic PLA'] : ['Generic PLA']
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

/**
 * CIEDE2000: how different two colors look. 0 is identical. A `lightnessWeight`
 * above 1 makes lighter or darker count for less than a different hue.
 */
export function colorDistance(first: string, second: string, lightnessWeight = 1): number {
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
  const sl =
    (L2 - L1) / (lightnessWeight * (1 + (0.015 * (L - 50) ** 2) / Math.sqrt(20 + (L - 50) ** 2)))
  const sc = (C2 - C1) / (1 + 0.045 * C)
  const sh = dH / (1 + 0.015 * C * T)
  const rt = -2 * pow7(C) * Math.sin(60 * Math.exp(-(((h - 275) / 25) ** 2)) * rad)
  return Math.sqrt(sl ** 2 + sc ** 2 + sh ** 2 + rt * sc * sh)
}

/**
 * How far a filament is from a brick color, for suggestions. Plain CIEDE2000
 * would pick an olive over a lighter green for a green brick.
 */
export const matchDistance = (brick: string, filament: string): number =>
  colorDistance(brick, filament, 1.3)

/** Ranking a few hundred colors is repeated on every redraw, so answers are kept */
const ranked = new WeakMap<Filament[], Map<string, Filament[]>>()

/**
 * Filaments for a LEGO color, closest first. Clear colors only get translucent
 * filament. Owned filaments are preferred when any of them suit the color, and
 * until then only Bambu's are suggested. Give a brand to rank just its own.
 */
export function rankFilaments(
  color: ColorInfo,
  filaments: Filament[],
  owned: string[],
  brand?: string
): Filament[] {
  let known = ranked.get(filaments)
  if (!known) ranked.set(filaments, (known = new Map()))
  const key = `${color.rgb}|${color.isTrans}|${brand}|${owned.join()}`
  let result = known.get(key)
  if (!result) {
    const suitable = filaments.filter(
      (f) => (f.type === 'PLA Translucent') === color.isTrans && (!brand || f.brand === brand)
    )
    const mine = suitable.filter((f) => owned.includes(f.key))
    const bambu = suitable.filter((f) => f.brand === 'Bambu')
    result = (mine.length ? mine : bambu.length ? bambu : suitable)
      .map((filament) => ({ filament, distance: matchDistance(color.rgb, filament.hex) }))
      .sort((a, b) => a.distance - b.distance)
      .map(({ filament }) => filament)
    known.set(key, result)
  }
  return result
}

/** The pick for a color, or the closest suggestion until one is confirmed. */
export function filamentFor(color: ColorInfo, filaments: Filament[], settings: FilamentSettings) {
  const picked = filaments.find((f) => f.key === settings.picks[color.id])
  const brand = settings.brand?.[color.id]
  const suggested =
    (brand && rankFilaments(color, filaments, settings.owned, brand)[0]) ||
    rankFilaments(color, filaments, settings.owned)[0]
  return { picked: Boolean(picked), filament: picked ?? suggested }
}

/**
 * Switches a color to another brand. The pick being left is remembered, so
 * switching back brings it back.
 */
export function switchBrand(
  settings: FilamentSettings,
  color: ColorInfo,
  brand: string,
  current: Filament
): FilamentSettings {
  const picks = { ...settings.picks }
  const remembered = { ...settings.remembered }
  if (picks[color.id]) remembered[`${color.id}|${current.brand}`] = picks[color.id]
  const back = remembered[`${color.id}|${brand}`]
  if (back) picks[color.id] = back
  else delete picks[color.id]
  return { ...settings, picks, remembered, brand: { ...settings.brand, [color.id]: brand } }
}
