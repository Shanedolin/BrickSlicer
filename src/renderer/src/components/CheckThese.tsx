import { useState } from 'react'
import type { ColorInfo, PartLine, Resolution } from '../../../shared/types'
import { PartPicker } from './PartPicker'

export interface CheckItem {
  line: PartLine
  color: ColorInfo
  resolution: Resolution
}

interface Props {
  items: CheckItem[]
  images: Record<string, string>
  onChoose: (part: string, ldrawId: string | null) => Promise<void>
  onImport: (part: string) => Promise<void>
}

/** Doubtful matches, and every choice made so far so it can be changed. */
export function CheckThese({ items, images, onChoose, onImport }: Props) {
  const [changing, setChanging] = useState<string | null>(null)
  const waiting = items.filter((item) => item.resolution.needsCheck)
  const decided = items.filter((item) => !item.resolution.needsCheck)

  const picture = (part: string) =>
    images[part] && <img src={images[part]} alt={`Rebrickable picture of ${part}`} />

  return (
    <section className={waiting.length ? 'panel check-these' : 'panel check-these done'}>
      <h2>{waiting.length ? `Check these (${waiting.length})` : 'Your model choices'}</h2>

      {waiting.map(({ line, color, resolution }) => (
        <div className="check-row" key={line.part}>
          <figure>
            {picture(line.part)}
            <figcaption>
              <strong>{line.part}</strong> {line.name}
            </figcaption>
          </figure>
          <PartPicker
            part={line.part}
            resolution={resolution}
            color={color}
            onChoose={onChoose}
            onImport={onImport}
          />
        </div>
      ))}

      {decided.map(({ line, color, resolution }) => (
        <div className="check-row decided" key={line.part}>
          <span>
            ✓ <strong>{line.part}</strong> {line.name}
            <span className="muted">
              {resolution.match?.kind === 'custom'
                ? ' uses your STL'
                : ` uses LDraw ${resolution.match?.ldrawId}`}
            </span>
          </span>
          <button onClick={() => setChanging(changing === line.part ? null : line.part)}>
            {changing === line.part ? 'Close' : 'Change'}
          </button>
          {changing === line.part && (
            <div className="check-row">
              <figure>{picture(line.part)}</figure>
              <PartPicker
                part={line.part}
                resolution={resolution}
                color={color}
                onChoose={(part, id) => onChoose(part, id).then(() => setChanging(null))}
                onImport={onImport}
              />
            </div>
          )}
        </div>
      ))}
    </section>
  )
}
