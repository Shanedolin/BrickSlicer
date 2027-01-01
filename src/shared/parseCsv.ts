import Papa from 'papaparse'
import type { RowIssue } from './types'

export interface CsvRow {
  line: number
  part: string
  colorId: number
  quantity: number
  isSpare: boolean
}

export interface ParsedCsv {
  rows: CsvRow[]
  issues: RowIssue[]
  rowCount: number
}

export class CsvFormatError extends Error {}

/** Every non-blank data line ends up in either `rows` or `issues`. */
export function parsePartsCsv(text: string): ParsedCsv {
  const result = Papa.parse<string[]>(text.replace(/^\uFEFF/, ''), { delimiter: ',' })

  // A stray quote makes the parser swallow the rows after it, so refuse the whole file.
  const broken = result.errors.find((error) => error.type === 'Quotes')
  if (broken) {
    throw new CsvFormatError(`This file has a broken quote mark near line ${(broken.row ?? 0) + 1}.`)
  }

  const [header = [], ...body] = result.data
  const columns = header.map((cell) => cell.trim().toLowerCase())
  const at = {
    part: columns.indexOf('part'),
    color: columns.indexOf('color'),
    quantity: columns.indexOf('quantity'),
    spare: columns.indexOf('is spare')
  }
  if (at.part < 0 || at.color < 0 || at.quantity < 0) {
    throw new CsvFormatError(
      "This doesn't look like a Rebrickable parts list. The first line needs Part, Color and Quantity columns."
    )
  }

  const parsed: ParsedCsv = { rows: [], issues: [], rowCount: 0 }

  body.forEach((cells, index) => {
    if (cells.every((cell) => cell.trim() === '')) return
    parsed.rowCount++

    const line = index + 2
    const field = (column: number): string => (cells[column] ?? '').trim()
    const part = field(at.part)
    const color = field(at.color)
    const quantity = field(at.quantity)
    const spare = field(at.spare).toLowerCase()

    let reason: string | null = null
    if (!part) reason = 'No part number'
    else if (!/^-?\d+$/.test(color)) reason = `Color "${color}" is not a number`
    else if (!/^\d+$/.test(quantity) || Number(quantity) < 1) {
      reason = `Quantity "${quantity}" is not a whole number above 0`
    } else if (!['', 'true', 'false', 't', 'f'].includes(spare)) {
      reason = `Is Spare "${spare}" is not True or False`
    }

    if (reason) {
      parsed.issues.push({ line, text: cells.join(','), reason })
    } else {
      parsed.rows.push({
        line,
        part,
        colorId: Number(color),
        quantity: Number(quantity),
        isSpare: spare.startsWith('t')
      })
    }
  })

  return parsed
}
