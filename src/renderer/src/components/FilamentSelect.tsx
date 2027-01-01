import { useMemo } from 'react'
import {
  BRANDS,
  filamentFor,
  matchDistance,
  rankFilaments,
  switchBrand
} from '../../../shared/filament'
import type { ColorInfo, Filament, FilamentSettings } from '../../../shared/types'

/** Above this difference a suggestion is visibly the wrong color. */
const WEAK_MATCH = 10

interface Props {
  color: ColorInfo
  filaments: Filament[]
  settings: FilamentSettings
  onSave: (settings: FilamentSettings) => void
}

export const filamentLabel = (filament: Filament): string =>
  `${filament.brand} ${filament.type} · ${filament.name}`

const option = (f: Filament) => (
  <option key={f.key} value={f.key}>
    {f.type} · {f.name}
  </option>
)

/** The LEGO color and the filament side by side, with the brand and filament to use. */
export function FilamentSelect({ color, filaments, settings, onSave }: Props) {
  const { picked, filament } = filamentFor(color, filaments, settings)
  const brand = filament?.brand

  // Only brands with something for this color; clear ones mostly have nothing
  const suits = (f: Filament): boolean => (f.type === 'PLA Translucent') === color.isTrans
  const brands = BRANDS.filter((name) => filaments.some((f) => f.brand === name && suits(f)))

  const closest = rankFilaments(color, filaments, settings.owned, brand).slice(0, 3)
  const shortlist = closest.map((f) => f.key).join()
  // A long list in every tray, so it's only rebuilt when it changes
  const options = useMemo(() => {
    const rest = filaments.filter((f) => f.brand === brand && suits(f) && !closest.includes(f))
    return (
      <>
        <optgroup label="Closest">{closest.map(option)}</optgroup>
        {[...new Set(rest.map((f) => f.type))].map((type) => (
          <optgroup key={type} label={type}>
            {rest.filter((f) => f.type === type).map(option)}
          </optgroup>
        ))}
      </>
    )
  }, [filaments, brand, color.isTrans, shortlist])

  const pick = (key: string): void =>
    onSave({ ...settings, picks: { ...settings.picks, [color.id]: key } })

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
              {filament.brand} <span className="muted">#{filament.hex}</span>
            </figcaption>
          </figure>
          <span className="filament">
            {brands.length > 1 && (
              <span className="segmented brands" role="group" aria-label={`Brand for ${color.name}`}>
                {brands.map((name) => (
                  <button
                    key={name}
                    className={name === brand ? 'active' : ''}
                    aria-pressed={name === brand}
                    onClick={() => {
                      if (name !== brand) onSave(switchBrand(settings, color, name, filament))
                    }}
                  >
                    {name}
                  </button>
                ))}
              </span>
            )}
            <select
              aria-label={`Filament for ${color.name}`}
              value={filament.key}
              onChange={(event) => pick(event.target.value)}
            >
              {options}
            </select>
            {picked ? (
              <span className="muted">✓ your pick</span>
            ) : (
              <>
                <button onClick={() => pick(filament.key)}>Confirm</button>
                {matchDistance(color.rgb, filament.hex) > WEAK_MATCH && (
                  <span className="warn" title={`${brand} has nothing close to this color`}>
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
