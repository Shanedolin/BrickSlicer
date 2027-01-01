import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parsePartsCsv } from '../src/shared/parseCsv'
import {
  buildProject,
  SELECT_ALL,
  setIncluded,
  summarize,
  type Catalog
} from '../src/shared/project'

const names: Record<string, string> = {
  '3003': 'Brick 2 x 2',
  '114637': 'Plastic Sheet with Lenticular Image'
}
const catalog: Catalog = {
  color: (id) => (id === 71 ? { id, name: 'Light Bluish Gray', rgb: 'A0A5A9', isTrans: false } : undefined),
  partName: (part) => names[part]
}

function build(...rows: string[]) {
  const csv = ['Part,Color,Quantity,Is Spare', ...rows].join('\n')
  return buildProject(parsePartsCsv(csv), catalog, 'C:\\test.csv', 'test.csv')
}

describe('buildProject', () => {
  it('merges repeat and spare rows of the same part and color', () => {
    const project = build('3003,71,2,False', '3003,71,1,True', '3003,5000,1,False')
    expect(project.lines).toHaveLength(2)
    expect(project.lines[0]).toMatchObject({ quantity: 3, spares: 1, name: 'Brick 2 x 2' })
    expect(project.colors.map((color) => color.name)).toEqual([
      'Light Bluish Gray',
      'Unknown color 5000'
    ])
  })

  it('keeps unprintable rows with a reason and flags printed parts', () => {
    const project = build('114637,47,1,False', '10117702,9999,1,False', '3005pr0061,71,1,False')
    const byPart = Object.fromEntries(project.lines.map((line) => [line.part, line]))
    expect(byPart['114637'].notPrintable).toMatch(/sheet/)
    expect(byPart['10117702'].notPrintable).toMatch(/No color/)
    expect(byPart['3005pr0061']).toMatchObject({ printed: true, notPrintable: null })
    expect(project.colors).toHaveLength(1)
  })
})

describe('selection', () => {
  const project = build('3003,71,2,False', '3003,71,1,True', '3004,0,5,False', '1,9999,4,False')

  it('counts spares only when they are included', () => {
    expect(summarize(project.lines, SELECT_ALL)).toEqual({
      pieces: 8,
      uniqueParts: 2,
      colors: 2,
      notPrintable: 4
    })
    expect(summarize(project.lines, { ...SELECT_ALL, includeSpares: false }).pieces).toBe(7)
  })

  it('leaves out excluded lines and starts fresh after "All pieces"', () => {
    const some = setIncluded(SELECT_ALL, ['3004|0'], false)
    expect(summarize(project.lines, some).pieces).toBe(3)

    const backToAll = { ...some, mode: 'all' as const }
    expect(summarize(project.lines, backToAll).pieces).toBe(8)
    expect(setIncluded(backToAll, ['3003|71'], false).excluded).toEqual(new Set(['3003|71']))
  })
})

describe('CSV files in the project folder', () => {
  const root = join(__dirname, '..')
  const files = readdirSync(root).filter((file) => file.endsWith('.csv'))

  it.each(files)('accounts for every line of %s', (file) => {
    const text = readFileSync(join(root, file), 'utf8')
    const parsed = parsePartsCsv(text)
    const dataLines = text.split(/\r?\n/).filter((line) => line.trim() !== '').length - 1
    expect(parsed.rows.length + parsed.issues.length).toBe(dataLines)
  })

  it('reads all 421 pieces of the Game Boy set', () => {
    const file = 'rebrickable_parts_72046-1-game-boy.csv'
    const parsed = parsePartsCsv(readFileSync(join(root, file), 'utf8'))
    expect(parsed.rowCount).toBe(166)
    expect(parsed.issues).toEqual([])
    expect(parsed.rows.reduce((sum, row) => sum + row.quantity, 0)).toBe(421)
  })
})
