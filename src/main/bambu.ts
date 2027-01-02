/**
 * Reads the installed Bambu Studio: its printers, presets and current choices.
 * Presets are read from the user's own install rather than shipped with the app.
 */
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, posix, win32 } from 'node:path'
import { presetNames } from '../shared/filament'
import type { Area, Bed } from '../shared/plates'
import { combineFilaments } from '../shared/threemf'
import type { Filament } from '../shared/types'

interface BambuLocations {
  executable: string
  profiles: string
  config: string
}

/** Keep app resources and user preferences on their own platform's paths. */
export function bambuLocations(
  platform: NodeJS.Platform = process.platform,
  home: string = homedir(),
  env: NodeJS.ProcessEnv = process.env
): BambuLocations | null {
  if (platform === 'darwin') {
    const bundles = ['/Applications/BambuStudio.app', posix.join(home, 'Applications/BambuStudio.app')]
    const bundle = bundles.find((path) => existsSync(posix.join(path, 'Contents/MacOS/BambuStudio'))) ?? bundles[0]
    return {
      executable: posix.join(bundle, 'Contents/MacOS/BambuStudio'),
      profiles: posix.join(bundle, 'Contents/Resources/profiles'),
      config: posix.join(home, 'Library/Application Support/BambuStudio/BambuStudio.conf')
    }
  }
  if (platform === 'win32') {
    const install = win32.join(env.ProgramFiles ?? 'C:\\Program Files', 'Bambu Studio')
    return {
      executable: win32.join(install, 'bambu-studio.exe'),
      profiles: win32.join(install, 'resources', 'profiles'),
      config: win32.join(env.APPDATA ?? win32.join(home, 'AppData', 'Roaming'), 'BambuStudio', 'BambuStudio.conf')
    }
  }
  return null
}

export function bambuStudio(): string | null {
  const path = bambuLocations()?.executable
  return path && existsSync(path) ? path : null
}

/** Bambu's own list of filament colors, read from the install so it isn't shipped with the app */
export const bambuColorsFile = (): string => {
  const profiles = bambuLocations()?.profiles
  return profiles ? join(profiles, 'BBL', 'filament', 'filaments_color_codes.json') : ''
}

const NOZZLE = ' 0.4 nozzle'

/** The order of Bambu Studio's BedType setting, which it saves as a number */
export const BED_TYPES = [
  'Cool Plate',
  'Engineering Plate',
  'High Temp Plate',
  'Textured PEI Plate',
  'Supertack Plate'
]

export interface Printer {
  name: string
  bed: Bed
  process: string
  filament: string
}

type Preset = Record<string, unknown>

export interface Bambu {
  version: string
  printers: Printer[]
  /** project_settings.config for one printer, one build plate and its filaments in slot order */
  settings(
    printer: Printer,
    filaments: Pick<Filament, 'brand' | 'type' | 'name' | 'hex'>[],
    bedType: string
  ): Promise<Preset>
}

/** Bambu writes polygons as ["0x0", "256x0", ...]. Returns the box around one. */
function box(points: unknown): Area | null {
  if (!Array.isArray(points)) return null
  const corners = points.join(',').split(',').map((point) => point.split('x').map(Number))
  const xs = corners.map((c) => c[0])
  const ys = corners.map((c) => c[1])
  const area = {
    x: Math.min(...xs),
    y: Math.min(...ys),
    width: Math.max(...xs) - Math.min(...xs),
    depth: Math.max(...ys) - Math.min(...ys)
  }
  return area.width > 0 && area.depth > 0 ? area : null
}

export function bedFrom(machine: Preset): Bed {
  const printable = box(machine.printable_area)!
  const keepOut = box(machine.bed_exclude_area)
  // Two-nozzle printers can't reach everywhere with both
  const reaches = ((machine.extruder_printable_area as string[] | undefined) ?? []).flatMap(
    (area) => box([area]) ?? []
  )
  const reach = reaches.length
    ? reaches.reduce((a, b) => {
        const x = Math.max(a.x, b.x)
        const y = Math.max(a.y, b.y)
        return {
          x,
          y,
          width: Math.min(a.x + a.width, b.x + b.width) - x,
          depth: Math.min(a.y + a.depth, b.y + b.depth) - y
        }
      })
    : undefined
  return {
    width: printable.width,
    depth: printable.depth,
    height: Number(machine.printable_height),
    keepOut: keepOut ? [keepOut] : [],
    reach
  }
}

/** Preset bookkeeping that doesn't belong in a project */
const PRESET_ONLY = ['type', 'name', 'from', 'inherits', 'include', 'instantiation', 'setting_id', 'filament_id', 'description']

export async function loadBambu(): Promise<Bambu | null> {
  const locations = bambuLocations()
  if (!locations || !existsSync(locations.executable)) return null
  const { profiles } = locations
  const read = async (path: string): Promise<Preset> => JSON.parse(await readFile(path, 'utf8'))

  let index: Preset
  try {
    index = await read(join(profiles, 'BBL.json'))
  } catch {
    return null
  }
  const paths = new Map<string, string>()
  for (const list of ['machine_list', 'process_list', 'filament_list']) {
    for (const entry of index[list] as { name: string; sub_path: string }[]) {
      paths.set(entry.name, entry.sub_path)
    }
  }

  const cache = new Map<string, Promise<Preset>>()
  /** A preset with everything it inherits and includes filled in. */
  function preset(name: string): Promise<Preset> {
    let found = cache.get(name)
    if (!found) {
      found = (async () => {
        const path = paths.get(name)
        if (!path) throw new Error(`Bambu Studio has no preset called "${name}".`)
        const own = await read(join(profiles, 'BBL', path))
        const merged = own.inherits ? { ...(await preset(own.inherits as string)) } : {}
        for (const template of (own.include as string[] | undefined) ?? []) {
          Object.assign(merged, await preset(template))
        }
        return Object.assign(merged, own)
      })()
      cache.set(name, found)
    }
    return found
  }

  const names = [...paths.keys()].filter((n) => n.startsWith('Bambu Lab ') && n.endsWith(NOZZLE))
  const printers = (
    await Promise.all(
      names.map(async (name): Promise<Printer | null> => {
        const machine = await preset(name)
        const quality = machine.default_print_profile as string
        const filament = [machine.default_filament_profile].flat()[0] as string
        if (!quality || !filament || !box(machine.printable_area)) return null
        return { name, bed: bedFrom(machine), process: quality, filament }
      })
    )
  ).flatMap((printer) => printer ?? [])

  /** The preset for, say, Overture matte on this printer; the printer's usual one if there is none. */
  async function filamentPreset(printer: Printer, wanted: string[]): Promise<string> {
    for (const line of wanted) {
      for (const name of paths.keys()) {
        if (!name.startsWith(`${line} @`)) continue
        const compatible = (await preset(name)).compatible_printers as string[] | undefined
        if (compatible?.includes(printer.name)) return name
      }
    }
    return printer.filament
  }

  const version = String(index.version)

  return {
    version,
    printers,
    async settings(printer, filaments, bedType) {
      const names = await Promise.all(
        filaments.map((filament) => filamentPreset(printer, presetNames(filament)))
      )
      const presets = await Promise.all(names.map(preset))
      const merged: Preset = {
        ...(await preset(printer.name)),
        ...(await preset(printer.process)),
        ...combineFilaments(presets)
      }
      for (const key of PRESET_ONLY) delete merged[key]
      // One entry for the process, one per filament, and one for the printer
      const blanks = Array<string>(filaments.length + 2).fill('')
      return {
        ...merged,
        version,
        from: 'project',
        name: 'project_settings',
        printer_settings_id: printer.name,
        print_settings_id: printer.process,
        filament_settings_id: names,
        // Which filament each nozzle variant's values belong to; Bambu rejects the file without it
        filament_self_index: presets.flatMap((values, i) =>
          [values.filament_extruder_variant ?? ''].flat().map(() => String(i + 1))
        ),
        filament_ids: presets.map((values) => values.filament_id ?? ''),
        filament_colour: filaments.map(({ hex }) => `#${hex.toUpperCase()}`),
        curr_bed_type: bedType,
        inherits_group: blanks,
        different_settings_to_system: blanks
      }
    }
  }
}

/** The printer and build plate currently selected in Bambu Studio. */
export async function bambuChoices(): Promise<{ printer?: string; bedType?: string }> {
  try {
    const config = bambuLocations()?.config
    if (!config) return {}
    const text = await readFile(config, 'utf8')
    // A checksum line follows the JSON
    const conf = JSON.parse(text.slice(0, text.lastIndexOf('}') + 1)) as {
      presets?: { machine?: string }
      app?: { curr_bed_type?: string }
    }
    return {
      // LEGO detail needs the 0.4 nozzle preset, whichever is selected
      printer: conf.presets?.machine?.replace(/ \d\.\d nozzle$/, NOZZLE),
      bedType: BED_TYPES[Number(conf.app?.curr_bed_type) - 1]
    }
  } catch {
    return {}
  }
}
