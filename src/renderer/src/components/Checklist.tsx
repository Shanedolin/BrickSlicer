import { printCount, type Selection } from '../../../shared/project'
import { filamentFor } from '../../../shared/filament'
import type { ColorInfo, Filament, FilamentSettings, PartLine } from '../../../shared/types'
import { filamentLabel } from './FilamentSelect'

interface Props {
  title: string
  colors: ColorInfo[]
  lines: PartLine[]
  selection: Selection
  filaments: Filament[]
  settings: FilamentSettings
}

/** Only visible on paper. */
export function Checklist({ title, colors, lines, selection, filaments, settings }: Props) {
  return (
    <section className="checklist">
      <h1>{title}</h1>
      {colors.map((color) => {
        const printing = lines.filter(
          (line) => line.colorId === color.id && printCount(line, selection) > 0
        )
        if (printing.length === 0) return null
        const { filament } = filamentFor(color, filaments, settings)
        return (
          <div key={color.id}>
            <h2>
              {color.name}
              {filament && ` (${filamentLabel(filament)})`}
            </h2>
            <ul>
              {printing.map((line) => (
                <li key={line.key}>
                  ☐ {printCount(line, selection)} × {line.part} {line.name}
                </li>
              ))}
            </ul>
          </div>
        )
      })}
    </section>
  )
}
