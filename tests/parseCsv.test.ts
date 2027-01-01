import { describe, expect, it } from 'vitest'
import { CsvFormatError, parsePartsCsv } from '../src/shared/parseCsv'

describe('parsePartsCsv', () => {
  it('reads an Excel-style file with a BOM, CRLF endings and blank lines', () => {
    const parsed = parsePartsCsv(
      '\uFEFFPart,Color,Quantity,Is Spare\r\n3003,71,2,False\r\n\r\n3069b,0,1,True\r\n'
    )
    expect(parsed.rows).toEqual([
      { line: 2, part: '3003', colorId: 71, quantity: 2, isSpare: false },
      { line: 4, part: '3069b', colorId: 0, quantity: 1, isSpare: true }
    ])
    expect(parsed.issues).toEqual([])
    expect(parsed.rowCount).toBe(2)
  })

  it('reports each bad row instead of dropping it', () => {
    const parsed = parsePartsCsv(
      [
        'Part,Color,Quantity,Is Spare',
        ',71,1,False',
        '3003,red,1,False',
        '3003,71,0,False',
        '3003,71,1,maybe',
        '3003,71',
        '3003,71,1,False'
      ].join('\n')
    )
    expect(parsed.issues.map((issue) => issue.line)).toEqual([2, 3, 4, 5, 6])
    expect(parsed.rows).toHaveLength(1)
    expect(parsed.rowCount).toBe(6)
  })

  it('rejects a file that is not a parts list', () => {
    expect(() => parsePartsCsv('Name,Price\nbrick,1')).toThrow(CsvFormatError)
    expect(() => parsePartsCsv('')).toThrow(CsvFormatError)
  })

  it('rejects a broken quote rather than losing the rows after it', () => {
    expect(() =>
      parsePartsCsv('Part,Color,Quantity,Is Spare\n"3003,71,1,False\n3004,71,1,False')
    ).toThrow(/broken quote/)
  })
})
