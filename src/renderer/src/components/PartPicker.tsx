import { useState } from 'react'
import type { ColorInfo, Resolution } from '../../../shared/types'
import { errorText } from '../errorText'
import { Thumbnail } from './Thumbnail'

interface Props {
  part: string
  resolution: Resolution | undefined
  color: ColorInfo
  onChoose: (part: string, ldrawId: string | null) => Promise<void>
  onImport: (part: string) => Promise<void>
}

/** Choose which model stands for a part. The choice is remembered. */
export function PartPicker({ part, resolution, color, onChoose, onImport }: Props) {
  const [number, setNumber] = useState('')
  const [error, setError] = useState<string | null>(null)
  const match = resolution?.match

  const attempt = (action: Promise<void>): void => {
    setError(null)
    action.then(() => setNumber('')).catch((failure) => setError(errorText(failure)))
  }
  const choose = (ldrawId: string | null): void => attempt(onChoose(part, ldrawId))

  return (
    <div className="picker">
      {resolution && resolution.candidates.length > 0 && (
        <div className="candidates">
          {resolution.candidates.map((candidate) => (
            <button
              key={candidate.ldrawId}
              className={candidate.ldrawId === match?.ldrawId ? 'candidate current' : 'candidate'}
              onClick={() => choose(candidate.ldrawId)}
            >
              <Thumbnail ldrawId={candidate.ldrawId} color={color} />
              <strong>
                {candidate.kind === 'custom' ? 'Your STL' : candidate.ldrawId}
                {candidate.ldrawId === match?.ldrawId && ' ✓'}
              </strong>
              <span>{candidate.name}</span>
            </button>
          ))}
        </div>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (number.trim()) choose(number)
        }}
      >
        <input
          type="text"
          aria-label={`LDraw number for ${part}`}
          placeholder="Other LDraw number"
          value={number}
          onChange={(event) => setNumber(event.target.value)}
        />
        <button type="submit">Use it</button>
        <button type="button" onClick={() => attempt(onImport(part))}>
          Use my own STL…
        </button>
        {(match?.kind === 'chosen' || match?.kind === 'custom') && (
          <button type="button" onClick={() => choose(null)}>
            Back to automatic
          </button>
        )}
      </form>
      {error && <p className="warn">{error}</p>}
    </div>
  )
}
