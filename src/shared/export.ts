import { sizes } from './fit'
import type { ExportRequest } from './types'

/** Removes characters Windows won't allow in a file or folder name. */
export const safeName = (name: string): string =>
  name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '')

/** "<color>/<part> <name> (qty 4).stl" */
export function stlPath(item: ExportRequest['items'][number]): string {
  const name = safeName(`${item.part} ${item.name}`).slice(0, 80).trim()
  return `${safeName(item.colorName)}/${name} (qty ${item.quantity}).stl`
}

export function exportReport(request: ExportRequest, failures: Map<string, string>): string {
  const printed = request.items.filter((item) => !failures.has(item.ldrawId))
  const pieces = printed.reduce((sum, item) => sum + item.quantity, 0)
  const section = (title: string, lines: string[]): string[] =>
    lines.length ? ['', title, ...[...new Set(lines)].map((line) => `  ${line}`)] : []

  const { fit } = request
  const { stud, tube } = sizes(fit)
  const measured = `studs ${stud} mm, tubes ${tube} mm, side gap ${fit.wallGap} mm`

  return [
    `${request.title}: ${pieces} pieces in ${printed.length} STL files, print scale ${request.scale}%`,
    '',
    ...(fit.calibrated
      ? [`Fit used: ${fit.name} (${measured}).`]
      : [`NOT CALIBRATED: ${measured}.`, 'Print the 3003 fit test before committing to a whole set.']),
    'Print each file in the quantity shown in its name.',
    ...section(
      "COULDN'T BE MADE (not in this zip)",
      request.items
        .filter((item) => failures.has(item.ldrawId))
        .map((item) => `${item.quantity} x ${item.part} ${item.name}: ${failures.get(item.ldrawId)}`)
    ),
    ...section(
      'NOT PRINTABLE',
      request.notPrintable.map((line) => `${line.quantity} x ${line.part} ${line.name}: ${line.reason}`)
    ),
    ...section(
      'PRINTED DESIGNS (these print plain)',
      request.items.filter((item) => item.printed).map((item) => `${item.part} ${item.name}`)
    ),
    ...section(
      'SUBSTITUTED MODELS',
      request.items
        .filter((item) => item.substitute)
        .map((item) => `${item.part} uses ${item.substitute}`)
    ),
    ...section(
      'UNOFFICIAL (not yet reviewed by LDraw)',
      request.items.filter((item) => item.unofficial).map((item) => `${item.part} ${item.name}`)
    ),
    ''
  ].join('\r\n')
}
