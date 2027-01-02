import type { ParsedCsv } from './parseCsv'
import type { ColorInfo, PartLine, Project } from './types'

export interface Catalog {
  color(id: number): ColorInfo | undefined
  partName(part: string): string | undefined
}

export interface Selection {
  mode: 'all' | 'some'
  /** Line keys left out when mode is "some" */
  excluded: ReadonlySet<string>
  includeSpares: boolean
}

export const NO_COLOR = 9999
export const SELECT_ALL: Selection = { mode: 'all', excluded: new Set(), includeSpares: true }

const SHEET_NAME = /^(sticker|plastic) sheet/i
const PRINTED_ID = /(pr|pat|pb)\d+/i

function notPrintableReason(colorId: number, name: string | null): string | null {
  if (name && SHEET_NAME.test(name)) return 'A printed sheet, not a brick'
  if (colorId === NO_COLOR) return 'No color in the list (usually a sticker)'
  return null
}

export function buildProject(
  parsed: ParsedCsv,
  catalog: Catalog,
  filePath: string,
  fileName: string
): Project {
  const lines = new Map<string, PartLine>()

  for (const row of parsed.rows) {
    const key = `${row.part}|${row.colorId}`
    let line = lines.get(key)
    if (!line) {
      const name = catalog.partName(row.part) ?? null
      line = {
        key,
        part: row.part,
        name,
        colorId: row.colorId,
        quantity: 0,
        spares: 0,
        printed: PRINTED_ID.test(row.part),
        notPrintable: notPrintableReason(row.colorId, name)
      }
      lines.set(key, line)
    }
    line.quantity += row.quantity
    if (row.isSpare) line.spares += row.quantity
  }

  const sorted = [...lines.values()].sort((a, b) =>
    a.part.localeCompare(b.part, 'en', { numeric: true })
  )

  const piecesByColor = new Map<number, number>()
  for (const line of sorted) {
    if (line.notPrintable) continue
    piecesByColor.set(line.colorId, (piecesByColor.get(line.colorId) ?? 0) + line.quantity)
  }

  const colors = [...piecesByColor]
    .sort(([, a], [, b]) => b - a)
    .map(
      ([id]) =>
        catalog.color(id) ?? { id, name: `Unknown color ${id}`, rgb: '808080', isTrans: false }
    )

  return {
    fileName,
    filePath,
    rowCount: parsed.rowCount,
    lines: sorted,
    colors,
    issues: parsed.issues
  }
}

export function printCount(line: PartLine, selection: Selection): number {
  if (line.notPrintable) return 0
  if (selection.mode === 'some' && selection.excluded.has(line.key)) return 0
  return selection.includeSpares ? line.quantity : line.quantity - line.spares
}

export function summarize(lines: PartLine[], selection: Selection) {
  const parts = new Set<string>()
  const colors = new Set<number>()
  let pieces = 0
  let notPrintable = 0

  for (const line of lines) {
    if (line.notPrintable) notPrintable += line.quantity
    const count = printCount(line, selection)
    if (count === 0) continue
    pieces += count
    parts.add(line.part)
    colors.add(line.colorId)
  }

  return { pieces, uniqueParts: parts.size, colors: colors.size, notPrintable }
}

/** Includes or leaves out the given lines, switching to "Only some". */
export function setIncluded(selection: Selection, keys: string[], include: boolean): Selection {
  const excluded = new Set(selection.mode === 'some' ? selection.excluded : [])
  for (const key of keys) {
    if (include) excluded.delete(key)
    else excluded.add(key)
  }
  return { ...selection, mode: 'some', excluded }
}
