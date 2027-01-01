import { describe, expect, it } from 'vitest'
import {
  colorDistance,
  filamentFor,
  parseBambuColors,
  parseSpoolColors,
  presetNames,
  rankFilaments,
  switchBrand
} from '../src/shared/filament'
import type { FilamentSettings } from '../src/shared/types'

const entry = (fila_type: string, en: string, ...fila_color: string[]) => ({
  fila_type,
  fila_color_name: { en },
  fila_color
})

const filaments = parseBambuColors(
  JSON.stringify({
    data: [
      entry('PLA Basic', 'Red', '#C12E1FFF'),
      entry('PLA Basic', 'Black', '#000000FF'),
      entry('PLA Matte', 'Dark Red', '#7D1F1FFF'),
      entry('PLA Translucent', 'Clear Red', '#D01010AA'),
      entry('PLA Basic', 'Two Tone', '#C12E1FFF', '#000000FF'),
      entry('PETG HF', 'Red', '#C91A09FF')
    ]
  })
)
const red = { id: 4, name: 'Red', rgb: 'C91A09', isTrans: false }

describe('filament matching', () => {
  it('keeps only single-color PLA', () => {
    expect(filaments.map((f) => f.key)).toEqual([
      'PLA Basic|Black',
      'PLA Basic|Red',
      'PLA Matte|Dark Red',
      'PLA Translucent|Clear Red'
    ])
  })

  it('matches the CIEDE2000 reference value', () => {
    // Pure white against pure black is 100 by definition
    expect(colorDistance('FFFFFF', '000000')).toBeCloseTo(100, 1)
    expect(colorDistance('C91A09', 'C91A09')).toBe(0)
  })

  it('ranks closest first and keeps clear colors to translucent', () => {
    expect(rankFilaments(red, filaments, []).map((f) => f.name)).toEqual(['Red', 'Dark Red', 'Black'])
    expect(rankFilaments({ ...red, isTrans: true }, filaments, []).map((f) => f.name)).toEqual([
      'Clear Red'
    ])
  })

  it('prefers a lighter true green over an olive for a green brick', () => {
    const greens = parseBambuColors(
      JSON.stringify([
        entry('PLA Matte', 'Army Green', '#6E8451FF'),
        entry('PLA Matte', 'Green', '#519F62FF')
      ])
    )
    const green = { id: 2, name: 'Green', rgb: '237841', isTrans: false }
    expect(rankFilaments(green, greens, [])[0].name).toBe('Green')
  })

  it('prefers owned filaments when one suits the color', () => {
    const owned = ['PLA Basic|Black']
    expect(rankFilaments(red, filaments, owned).map((f) => f.name)).toEqual(['Black'])
    expect(rankFilaments({ ...red, isTrans: true }, filaments, owned)[0].name).toBe('Clear Red')
  })
})

const spool = (manufacturer: string, material: string, name: string, extra = {}) => ({
  manufacturer,
  material,
  name,
  diameter: 1.75,
  color_hex: 'c91a09',
  ...extra
})

const others = parseSpoolColors(
  JSON.stringify([
    spool('eSun', 'PLA+', 'ALMOND YELLOW'),
    spool('eSun', 'PLA', 'Matte LIGHT BLUE'),
    spool('Sunlu', 'PLA+', '2.0 Red'),
    spool('Overture', 'PLA', 'Red', { finish: 'matte' }),
    spool('Overture', 'PLA', 'Red', { finish: 'matte' }),
    spool('Sunlu', 'PLA', 'Silk Gold'),
    spool('Sunlu', 'PLA', 'High Speed Black'),
    spool('eSun', 'PLA+', 'Rainbow', { color_hexes: ['ff0000', '00ff00'] }),
    spool('Overture', 'PLA', 'Green', { translucent: true }),
    spool('Overture', 'PLA', 'Blue', { diameter: 2.85 }),
    spool('Overture', 'PETG', 'Black'),
    spool('Other', 'PLA', 'Black')
  ])
)

describe('other brands', () => {
  it('keeps only plain PLA, PLA+ and matte', () => {
    expect(others.map((f) => f.key)).toEqual([
      'eSUN|PLA Matte|Light Blue',
      'eSUN|PLA+|Almond Yellow',
      'Overture|PLA Matte|Red',
      'SUNLU|PLA+|2.0 Red'
    ])
  })

  it('are only suggested once one is owned', () => {
    const all = [...filaments, ...others]
    expect(rankFilaments(red, all, []).every((f) => f.brand === 'Bambu')).toBe(true)
    expect(rankFilaments(red, all, ['SUNLU|PLA+|2.0 Red']).map((f) => f.brand)).toEqual(['SUNLU'])
  })

  it('can be switched to for a color, and back again', () => {
    const all = [...filaments, ...others]
    const used = (settings: FilamentSettings) => filamentFor(red, all, settings).filament.key
    const start: FilamentSettings = { picks: { 4: 'PLA Matte|Dark Red' }, owned: [] }
    expect(used(start)).toBe('PLA Matte|Dark Red')

    const bambu = filamentFor(red, all, start).filament
    const switched = switchBrand(start, red, 'SUNLU', bambu)
    expect(used(switched)).toBe('SUNLU|PLA+|2.0 Red')
    expect(filamentFor(red, all, switched).picked).toBe(false)

    const sunlu = filamentFor(red, all, switched).filament
    expect(used(switchBrand(switched, red, 'Bambu', sunlu))).toBe('PLA Matte|Dark Red')
  })

  it('print with the brand’s own preset where Bambu Studio has one', () => {
    expect(others.map((f) => presetNames(f)[0])).toEqual([
      'Generic PLA',
      'eSUN PLA+',
      'Overture Matte PLA',
      'SUNLU PLA+ 2.0'
    ])
    expect(presetNames(filaments[0])).toEqual(['Bambu PLA Basic'])
  })
})
