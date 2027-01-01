import { useEffect, useRef } from 'react'
import type { Filament, FilamentSettings } from '../../../shared/types'

interface Props {
  filaments: Filament[]
  settings: FilamentSettings
  onSave: (settings: FilamentSettings) => void
  onClose: () => void
}

export function FilamentDialog({ filaments, settings, onSave, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => dialog.current?.showModal(), [])

  const toggle = (key: string): void => {
    const owned = settings.owned.includes(key)
      ? settings.owned.filter((other) => other !== key)
      : [...settings.owned, key]
    onSave({ ...settings, owned })
  }

  return (
    <dialog ref={dialog} onClose={onClose}>
      <header>
        <h2>Filaments you own</h2>
        <button onClick={() => dialog.current?.close()}>Done</button>
      </header>
      {[...new Set(filaments.map((f) => f.type))].map((type) => (
        <fieldset key={type}>
          <legend>{type}</legend>
          {filaments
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
