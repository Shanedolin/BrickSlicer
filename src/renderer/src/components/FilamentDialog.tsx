import { useEffect, useRef, useState } from 'react'
import { BRANDS } from '../../../shared/filament'
import type { Filament, FilamentSettings } from '../../../shared/types'

interface Props {
  filaments: Filament[]
  settings: FilamentSettings
  onSave: (settings: FilamentSettings) => void
  onClose: () => void
}

export function FilamentDialog({ filaments, settings, onSave, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [brand, setBrand] = useState(BRANDS[0])
  useEffect(() => dialog.current?.showModal(), [])

  const toggle = (key: string): void => {
    const owned = settings.owned.includes(key)
      ? settings.owned.filter((other) => other !== key)
      : [...settings.owned, key]
    onSave({ ...settings, owned })
  }

  const shown = filaments.filter((f) => f.brand === brand)
  const ticked = (name: string): number =>
    filaments.filter((f) => f.brand === name && settings.owned.includes(f.key)).length

  return (
    <dialog ref={dialog} onClose={onClose}>
      <header>
        <h2>Filaments you own</h2>
        <button onClick={() => dialog.current?.close()}>Done</button>
      </header>
      <div className="segmented">
        {BRANDS.map((name) => (
          <button key={name} className={name === brand ? 'active' : ''} onClick={() => setBrand(name)}>
            {name}
            {ticked(name) > 0 && ` (${ticked(name)})`}
          </button>
        ))}
      </div>
      {[...new Set(shown.map((f) => f.type))].map((type) => (
        <fieldset key={type}>
          <legend>{type}</legend>
          {shown
            .filter((f) => f.type === type)
            .map((f) => (
              <label key={f.key}>
                <input
                  type="checkbox"
                  checked={settings.owned.includes(f.key)}
                  onChange={() => toggle(f.key)}
                />
                <span className="swatch" style={{ backgroundColor: `#${f.hex}` }} />
                {f.name}
              </label>
            ))}
        </fieldset>
      ))}
    </dialog>
  )
}
