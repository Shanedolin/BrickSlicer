import { describe, expect, it } from 'vitest'
import { colorDistance, parseBambuColors, rankFilaments } from '../src/shared/filament'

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

  it('prefers owned filaments when one suits the color', () => {
    const owned = ['PLA Basic|Black']
    expect(rankFilaments(red, filaments, owned).map((f) => f.name)).toEqual(['Black'])
    expect(rankFilaments({ ...red, isTrans: true }, filaments, owned)[0].name).toBe('Clear Red')
  })
})
