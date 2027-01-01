import { colorDistance, rankFilaments } from '../../../shared/filament'
import type { ColorInfo, Filament, FilamentSettings } from '../../../shared/types'

/** Above this CIEDE2000 difference a suggestion is visibly the wrong color. */
const WEAK_MATCH = 10
interface Props {
  color: ColorInfo
  filaments: Filament[]
  settings: FilamentSettings
  onSave: (settings: FilamentSettings) => void
}

export const filamentLabel = (filament: Filament): string => `${filament.type} · ${filament.name}`

/** The pick for a color, or the closest suggestion until one is confirmed. */
export function filamentFor(color: ColorInfo, filaments: Filament[], settings: FilamentSettings) {
  const picked = filaments.find((f) => f.key === settings.picks[color.id])
  const ranked = rankFilaments(color, filaments, settings.owned)
  return { picked: Boolean(picked), filament: picked ?? ranked[0], closest: ranked.slice(0, 3) }
}

/** The LEGO color and the Bambu filament side by side, with the choice of filament. */
export function FilamentSelect({ color, filaments, settings, onSave }: Props) {
  const { picked, filament, closest } = filamentFor(color, filaments, settings)

  const pick = (key: string): void =>
    onSave({ ...settings, picks: { ...settings.picks, [color.id]: key } })
  const option = (f: Filament) => (
    <option key={f.key} value={f.key}>
      {filamentLabel(f)}
    </option>
  )

  return (
    <div className="compare">
      <figure title={`Color ${color.id} in your CSV`}>
        <span
          className={color.isTrans ? 'sample lego trans' : 'sample lego'}
          style={{ backgroundColor: `#${color.rgb}` }}
        />
        <figcaption>
          Brick <span className="muted">#{color.rgb}</span>
        </figcaption>
      </figure>
      {filament && (
        <>
          <figure>
            <span className="sample bambu" style={{ backgroundColor: `#${filament.hex}` }} />
            <figcaption>
              Bambu <span className="muted">#{filament.hex}</span>
            </figcaption>
          </figure>
          <span className="filament">
            <select
              aria-label={`Filament for ${color.name}`}
              value={filament.key}
              onChange={(event) => pick(event.target.value)}
            >
              <optgroup label="Closest">{closest.map(option)}</optgroup>
              <optgroup label="All PLA">
                {filaments.filter((f) => !closest.includes(f)).map(option)}
              </optgroup>
            </select>
            {picked ? (
              <span className="muted">✓ your pick</span>
            ) : (
              <>
                <button onClick={() => pick(filament.key)}>Confirm</button>
                {colorDistance(color.rgb, filament.hex) > WEAK_MATCH && (
                  <span className="warn" title="Nothing in Bambu's PLA list is near this color">
                    Not a close match
                  </span>
                )}
              </>
            )}
          </span>
        </>
      )}
    </div>
  )
}
